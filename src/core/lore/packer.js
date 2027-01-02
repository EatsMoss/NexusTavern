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
 * Default retention share when `loreBudgetPercent` is 0 (Auto): keep ~50% of the
 * activated lore volume on large lorebooks instead of scaling wildly with model context.
 */
export const DEFAULT_LORE_RETENTION_PERCENT = 50;

/**
 * Floor below which Smart Lore Retrieval will not aggressively trim a turn's lore.
 * Normal/medium lorebooks under 12k tokens pass through intact (subject to context safety).
 */
export const DEFAULT_LORE_RETENTION_FLOOR_TOKENS = 12000;

/**
 * Safety ceiling as a share of `maxContextTokens` so even a 150k lorebook at 100%
 * retention cannot wipe out the chat history on smaller context windows.
 */
export const MAX_LORE_CONTEXT_SHARE = 0.7;

function toInt(value, fallback = 0) {
  const parsed = Math.trunc(Number(value));
  return Number.isFinite(parsed) ? parsed : fallback;
}

/**
 * Resolves the token budget for lore injection using the Lore Retention model:
 *
 * - `loreBudgetPercent` (1..100, or 0 = Auto -> 50%) controls what share of the
 *   *activated* lore volume to retain, independent of how huge the model context is.
 * - `retentionFloorTokens` (default 12,000) prevents needlessly trimming small/normal
 *   lorebooks while still honoring the context safety ceiling and any explicit cap.
 * - `maxContextTokens` only acts as a safety guardrail (70% ceiling) so lore never
 *   suffocates chat history on smaller context windows.
 * - `loreBudgetCapTokens` (> 0) applies an explicit user-defined hard ceiling on top.
 */
export function resolveLoreBudget({
  maxContextTokens = 0,
  activatedTokens = null,
  loreBudgetPercent = 0,
  loreBudgetCapTokens = 0,
  retentionFloorTokens = DEFAULT_LORE_RETENTION_FLOOR_TOKENS,
} = {}) {
  const contextTokens = Math.max(0, toInt(maxContextTokens));
  const requested = toInt(loreBudgetPercent, 0);
  const autoBudget = requested <= 0;
  const percent = autoBudget
    ? DEFAULT_LORE_RETENTION_PERCENT
    : Math.min(100, requested);
  const floor = Math.max(MIN_LORE_BUDGET_TOKENS, toInt(retentionFloorTokens, DEFAULT_LORE_RETENTION_FLOOR_TOKENS));
  const safetyCeiling = contextTokens > 0
    ? Math.max(MIN_LORE_BUDGET_TOKENS, Math.floor(contextTokens * MAX_LORE_CONTEXT_SHARE))
    : 0;

  const hasActivated = activatedTokens !== null && activatedTokens !== undefined && Number.isFinite(Number(activatedTokens));
  const rawActivated = hasActivated ? Math.max(0, toInt(activatedTokens)) : 0;

  let targetTokens;
  if (hasActivated) {
    const scaled = Math.floor((rawActivated * percent) / 100);
    targetTokens = Math.max(floor, scaled);
  } else {
    targetTokens = safetyCeiling > 0 ? safetyCeiling : floor;
  }

  const safetyCapApplied = safetyCeiling > 0 && targetTokens > safetyCeiling;
  const boundedByContext = safetyCapApplied ? safetyCeiling : targetTokens;
  const cap = Math.max(0, toInt(loreBudgetCapTokens));
  const capApplied = cap > 0 && cap < boundedByContext;
  const budgetTokens = capApplied
    ? cap
    : Math.max(MIN_LORE_BUDGET_TOKENS, boundedByContext);

  return {
    budgetTokens,
    targetTokens,
    activatedTokens: hasActivated ? rawActivated : null,
    retentionFloorTokens: floor,
    safetyCeilingTokens: safetyCeiling,
    safetyCapApplied,
    capTokens: cap,
    capApplied,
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
  if (b.priority !== a.priority) return b.priority - a.priority;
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
    priority: Number.isFinite(Number(item?.priority)) ? Number(item.priority) : 0,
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

  // Pass 3 — leftover budget is never wasted: remaining constant entries may use it,
  // preferring scene-relevant constants first before falling back to entry order.
  pendingConstants.sort(byScoreThenOrder);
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