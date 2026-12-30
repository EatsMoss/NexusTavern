import { normalizeLoreRetrievalSettings } from '@core/lore/retrievalSettings.js';
import { resolveLoreBudget } from '@core/lore/packer.js';

export function resolveJournalLoreBudget(scanSettings = {}, availableContextTokens = null) {
  if (!Number.isFinite(availableContextTokens) || availableContextTokens <= 0) return null;
  const cfg = normalizeLoreRetrievalSettings(scanSettings.retrieval);
  const caps = [Number(scanSettings.budgetCapTokens), cfg.loreBudgetCapTokens].filter((cap) => cap > 0);
  return resolveLoreBudget({
    maxContextTokens: availableContextTokens,
    loreBudgetPercent: cfg.loreBudgetPercent,
    loreBudgetCapTokens: caps.length ? Math.min(...caps) : 0,
  });
}

export function describeJournalLoreBudget(budget) {
  if (!budget) return 'Auto follows the context budget ladder. Open a prompt preset to see the resolved token budget.';
  const count = (value) => value.toLocaleString('en-US');
  return `${budget.autoBudget ? 'Auto → ' : ''}${budget.budgetPercent}% · ${count(budget.budgetTokens)} tok of ${count(budget.contextTokens)} available${budget.capApplied ? ' · Hard cap applied' : ''}`;
}