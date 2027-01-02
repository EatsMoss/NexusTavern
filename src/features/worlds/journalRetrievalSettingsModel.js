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
  if (!budget) return 'Auto retains 50% of activated lore (12,000 tok floor). Open a prompt preset to see the context safety ceiling.';
  const count = (value) => value.toLocaleString('en-US');
  if (budget.retentionFloorTokens) {
    const prefix = `${budget.autoBudget ? 'Auto → ' : ''}${budget.budgetPercent}% of activated lore · ${count(budget.retentionFloorTokens)} tok floor`;
    const ceiling = budget.capApplied
      ? `Hard cap ${count(budget.budgetTokens)} tok applied`
      : `max ${count(budget.budgetTokens)} tok of ${count(budget.contextTokens)} available`;
    return `${prefix} · ${ceiling}`;
  }
  return `${budget.autoBudget ? 'Auto → ' : ''}${budget.budgetPercent}% · ${count(budget.budgetTokens)} tok of ${count(budget.contextTokens)} available${budget.capApplied ? ' · Hard cap applied' : ''}`;
}