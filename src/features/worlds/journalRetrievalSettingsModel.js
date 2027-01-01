import { normalizeLoreRetrievalSettings } from '@core/lore/retrievalSettings.js';
import { resolveLoreBudget } from '@core/lore/packer.js';

export function resolveJournalLoreBudget(scanSettings = {}, availableContextTokens = null) {
  if (!Number.isFinite(availableContextTokens) || availableContextTokens <= 0) return null;
  const cfg = normalizeLoreRetrievalSettings(scanSettings.retrieval);
  if (!cfg.enabled) {
    const contextTokens = Math.max(256, Math.floor(availableContextTokens));
    const budgetPercent = Number(scanSettings.contextBudgetPercent) || 25;
    const percentageTokens = Math.max(64, Math.floor(contextTokens * budgetPercent / 100));
    const cap = Number(scanSettings.budgetCapTokens) || 0;
    return { contextTokens, budgetPercent, budgetTokens: cap > 0 ? Math.min(percentageTokens, cap) : percentageTokens,
      autoBudget: false, capApplied: cap > 0 && cap < percentageTokens };
  }
  const caps = [Number(scanSettings.budgetCapTokens), cfg.loreBudgetCapTokens].filter((cap) => cap > 0);
  return resolveLoreBudget({
    maxContextTokens: availableContextTokens,
    loreBudgetPercent: cfg.loreBudgetPercent,
    loreBudgetCapTokens: caps.length ? Math.min(...caps) : 0,
  });
}

/** Keep imported ceilings until the author edits the single shared cap. */
export function resolveJournalLoreCap(scanSettings = {}) {
  const cfg = normalizeLoreRetrievalSettings(scanSettings.retrieval);
  const legacy = Math.max(0, Number(scanSettings.budgetCapTokens) || 0);
  const caps = [legacy, cfg.loreBudgetCapTokens].filter((cap) => cap > 0);
  return cfg.enabled && caps.length ? Math.min(...caps) : legacy;
}

export function describeJournalLoreBudget(budget) {
  if (!budget) return 'Auto follows the context budget ladder. Open a prompt preset to see the resolved token budget.';
  const count = (value) => value.toLocaleString('en-US');
  return `${budget.autoBudget ? 'Auto → ' : ''}${budget.budgetPercent}% · ${count(budget.budgetTokens)} tok of ${count(budget.contextTokens)} available${budget.capApplied ? ' · Hard cap applied' : ''}`;
}