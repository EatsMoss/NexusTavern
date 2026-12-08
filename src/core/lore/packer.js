/**
 * Hard lore budget packer.
 *
 * The architectural rule of Smart Lore Retrieval: the budget is checked for **every**
 * entry, without exceptions. `constant` entries no longer bypass the limit — they share
 * a dedicated guaranteed slice (`constantReservePercent`) and the remaining budget is
 * distributed by relevance.
 *
 * This module is pure and isomorphic: callers pass items with a cost and an optional
 * relevance score, and get back what fits, what was dropped and why.
 */

export const MIN_LORE_BUDGET_TOKENS = 64;

function toInt(value, fallback = 0) {
  const parsed = Math.trunc(Number(value));
  return Number.isFinite(parsed) ? parsed : fallback;
}

/**
 * Resolves the hard token budget for lore injection.
 * `loreBudgetCapTokens = 0` means "percentage budget only".
 */
export function resolveLoreBudget({
  maxContextTokens = 0,
  loreBudgetPercent = 4,
  loreBudgetCapTokens = 0,
} = {}) {
  const contextTokens = Math.max(0, toInt(maxContextTokens));
  const percent = Math.min(100, Math.max(1, toInt(loreBudgetPercent, 4)));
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

  const constants = normalized.filter((item) => item.isConstant).sort(byOrderThenRank);
  const others = normalized.filter((item) => !item.isConstant).sort(byScoreThenOrder);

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

  // Pass 1 — constant entries claim their guaranteed reserve slice, in entry order.
  for (const item of constants) {
    if (legacyConstantUnlimited) {
      admit(item, 'legacy');
      continue;
    }
    if (constantTokens + item.tokens <= constantReserveTokens) {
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