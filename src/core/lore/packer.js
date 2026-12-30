/**
 * Hard lore budget packer.
 *
 * The architectural rule of Smart Lore Retrieval: the budget is checked for **every**
 * ordinary entry. Only explicit `ignoreBudget` author exemptions bypass the limit.
 * `constant` entries no longer bypass the limit — they share
 * a dedicated guaranteed slice (`constantReservePercent`) and the remaining budget is
 * distributed by relevance.
 *
 * This module is pure and isomorphic: callers pass items with a cost and an optional
 * relevance score, and get back what fits, what was dropped and why.
 */

export const MIN_LORE_BUDGET_TOKENS = 64;

/**
 * Auto budget ladder from LORE_RETRIEVAL.md §2.7. A flat 4% is too thin on small
 * contexts (615 tokens at 16 384, which cannot hold even a fraction of the 41 constant
 * entries of DeltaRune), so the share of the context grows as the context shrinks.
 * The curve is monotonic: the bigger the context, the larger the absolute budget and the
 * smaller its share.
 */
export const LORE_BUDGET_LADDER = Object.freeze([
  Object.freeze({ maxContextTokens: 8192, percent: 15 }),
  Object.freeze({ maxContextTokens: 16384, percent: 12 }),
  Object.freeze({ maxContextTokens: 32768, percent: 8 }),
  Object.freeze({ maxContextTokens: 65536, percent: 6 }),
]);

/** Share used above the largest ladder step. */
export const FALLBACK_LORE_BUDGET_PERCENT = 4;

function toInt(value, fallback = 0) {
  const parsed = Math.trunc(Number(value));
  return Number.isFinite(parsed) ? parsed : fallback;
}

/**
 * Percent for `loreBudgetPercent: 0` (auto mode). Never returns 0: a zero budget would
 * silently disable lore injection, which is never what a user asks for.
 */
export function resolveAutoLoreBudgetPercent(maxContextTokens = 0) {
  const contextTokens = Math.max(0, toInt(maxContextTokens));
  for (const step of LORE_BUDGET_LADDER) {
    if (contextTokens <= step.maxContextTokens) return step.percent;
  }
  return FALLBACK_LORE_BUDGET_PERCENT;
}

/**
 * Resolves the hard token budget for lore injection.
 *
 * `loreBudgetPercent = 0` means auto: the percent comes from the context-size ladder and
 * an explicit `1..100` always wins, so manual control is never lost.
 * `loreBudgetCapTokens = 0` means "percentage budget only"; any positive value is a
 * second ceiling on top of the percentage.
 */
export function resolveLoreBudget({
  maxContextTokens = 0,
  loreBudgetPercent = 0,
  loreBudgetCapTokens = 0,
} = {}) {
  const contextTokens = Math.max(0, toInt(maxContextTokens));
  const requested = toInt(loreBudgetPercent, 0);
  const autoBudget = requested <= 0;
  const percent = autoBudget
    ? resolveAutoLoreBudgetPercent(contextTokens)
    : Math.min(100, requested);
  const percentBudget = Math.max(
    MIN_LORE_BUDGET_TOKENS,
    Math.floor((contextTokens * percent) / 100),
  );
  const cap = Math.max(0, toInt(loreBudgetCapTokens));
  const budgetTokens = cap > 0 ? Math.min(percentBudget, cap) : percentBudget;
  return {
    budgetTokens,
    percentBudget,
    capTokens: cap,
    capApplied: cap > 0 && cap < percentBudget,
    contextTokens,
    budgetPercent: percent,
    autoBudget,
  };
}

function byOrderThenRank(a, b) {
  if (a.order !== b.order) return a.order - b.order;
  return a.index - b.index;
}

function byScoreThenOrder(a, b) {
  if (b.score !== a.score) return b.score - a.score;
  if (a.order !== b.order) return a.order - b.order;
  return a.index - b.index;
}

/**
 * Packs scored lore items into a hard budget.
 *
 * Items: `{ key, tokens, isConstant, order, score }`.
 * Returns `{ included, skipped, usedTokens, ... }` where `skipped` rows carry the
 * reason, so the Live Debugger can explain what was dropped and why.
 *
 * `legacyConstantUnlimited: true` restores the pre-retrieval behaviour where constant
 * entries bypass the limit entirely (they still consume budget for everyone else).
 */
export function packLoreBudget({
  items = [],
  budgetTokens = 0,
  constantReservePercent = 15,
  legacyConstantUnlimited = false,
} = {}) {
  const budget = Math.max(0, toInt(budgetTokens));
  const reservePercent = Math.min(100, Math.max(0, toInt(constantReservePercent, 15)));
  const constantReserveTokens = Math.floor((budget * reservePercent) / 100);
  const list = Array.isArray(items) ? items : [];

  const normalized = list.map((item, index) => ({
    ...item,
    index,
    tokens: Math.max(0, toInt(item?.tokens)),
    order: toInt(item?.order, 100),
    score: Number.isFinite(Number(item?.score)) ? Number(item.score) : 0,
    isConstant: Boolean(item?.isConstant),
  }));

  const ignoresBudget = (item) => Boolean(item.ignoreBudget ?? item.entry?.ignoreBudget);
  const exempt = normalized.filter(ignoresBudget).sort(byOrderThenRank);
  const constants = normalized.filter((item) => !ignoresBudget(item) && item.isConstant).sort(byOrderThenRank);
  const others = normalized.filter((item) => !ignoresBudget(item) && !item.isConstant).sort(byScoreThenOrder);

  const included = [];
  const skipped = [];
  const pendingConstants = [];
  let usedTokens = 0;
  let constantTokens = 0;
  let constantDropped = 0;

  const admit = (item, admittedBy) => {
    const row = { ...item, admittedBy };
    included.push(row);
    usedTokens += item.tokens;
    if (item.isConstant) constantTokens += item.tokens;
  };

  // Pass 0 — explicit author exemptions still count towards actual usage.
  for (const item of exempt) admit(item, 'ignore-budget');

  // Pass 1 — constant entries claim their guaranteed reserve slice, in entry order.
  for (const item of constants) {
    if (legacyConstantUnlimited) {
      admit(item, 'legacy');
      continue;
    }
    if (constantTokens + item.tokens <= constantReserveTokens && usedTokens + item.tokens <= budget) {
      admit(item, 'constant-reserve');
      continue;
    }
    pendingConstants.push(item);
  }

  // Pass 2 — relevance decides the rest of the budget. Content matching the scene wins
  // over constant entries that did not fit their reserve.
  for (const item of others) {
    if (usedTokens + item.tokens <= budget) {
      admit(item, 'relevance');
      continue;
    }
    skipped.push({ ...item, reason: 'budget' });
  }

  // Pass 3 — leftover budget is never wasted: remaining constant entries may use it.
  for (const item of pendingConstants) {
    if (usedTokens + item.tokens <= budget) {
      admit(item, 'leftover');
      continue;
    }
    constantDropped += 1;
    skipped.push({
      ...item,
      // `budget` — too large for the whole budget; `constant-reserve` — it would fit the
      // budget but had no space left after the reserve and the relevant entries.
      reason: item.tokens > budget ? 'budget' : 'constant-reserve',
    });
  }

  included.sort(byOrderThenRank);

  return {
    included,
    skipped,
    usedTokens,
    budgetTokens: budget,
    constantReserveTokens,
    constantTokens,
    constantDropped,
    overflowTokens: Math.max(0, usedTokens - budget),
    legacyConstantUnlimited: Boolean(legacyConstantUnlimited),
  };
}