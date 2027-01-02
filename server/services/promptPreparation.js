import fs from 'node:fs';
import { compileChatPrompt } from './promptCompiler.js';
import { estimateTokens } from './macroResolver.js';
import { resolveChatFilePath } from './chatStore.js';
import { pluginContributions } from './pluginContributions.js';
import { contributionError } from '../../src/core/plugins/contributionContracts.js';
import { prepareLoreAsyncRetrieval } from './loreEmbeddingRetrieval.js';
import { applyExtensionPromptOverride } from '../../src/core/presets/extensionPromptOverrides.js';
import { canonicalPromptContribution } from '../../src/core/plugins/contributionContracts.js';

/** Admission fingerprint, not a stable message ID or cross-process lock. */
export function capturePromptTarget(options) {
  const target = options.groupId || options.characterAvatar;
  if (!target || !options.chatFileName || options.messagesOverride) return () => {};
  const { filePath } = resolveChatFilePath(
    target, options.chatFileName, Boolean(options.groupId),
  );
  const fingerprint = () => {
    try { const stat = fs.statSync(filePath); return `${stat.mtimeMs}/${stat.ctimeMs}/${stat.size}`; }
    catch (error) { if (error.code === 'ENOENT') return 'missing'; throw error; }
  };
  const expected = fingerprint();
  return () => { if (fingerprint() !== expected) throw contributionError('PLUGIN_PROMPT_STALE'); };
}

/** Shared async preview/inference boundary; existing compiler stays synchronous. */
export async function prepareChatPrompt(options = {}, { contributions = pluginContributions, signal,
  assertCurrent = capturePromptTarget(options), compile = compileChatPrompt, oneShotContributions = [], assertOneShotCurrent = () => {},
  prepareLore = prepareLoreAsyncRetrieval } = {}) {
  const check = () => { signal?.throwIfAborted(); assertCurrent(); assertOneShotCurrent(); };
  check();
  const contributionRevision = contributions.revision;
  // Never trust precomputed retrieval or deferred plans supplied by HTTP callers.
  let plan = compile({ ...options, precomputedLoreRetrieval: null, deferLorePreparation: true, deferPluginPreparation: true });
  if (plan.finishLore) {
    const retrieval = await prepareLore(plan.loreContext, { mainTarget: options.targetModel, signal, assertCurrent: check });
    check();
    plan = plan.finishLore(retrieval);
  }
  const deadline = Date.now() + 2000;
  const model = plan.model || { modelId: options.targetModel?.upstreamModelId || options.targetModel?.modelId || '',
    protocol: options.targetModel?.protocol || 'openai' };
  const context = { target: { cardId: options.characterAvatar || '', chatFile: options.chatFileName || '' },
    model, mode: options.continueMode ? 'continue' : options.generationType === 'swipe' ? 'swipe' : 'normal',
    contextTokens: plan.contextTokens };
  const prepared = await contributions.preparePrompt(context, { estimateTokens, signal, assertCurrent, deadline,
    promptOverrides: plan.promptOverrides });
  // This argument is supplied by server admission only; options/HTTP prompt text is never trusted.
  const conflicts = new Set(prepared.contributions.filter((item) => !item.disabled).map((item) => item.conflictKey).filter(Boolean));
  for (const original of oneShotContributions) {
    const override = plan.promptOverrides?.[original.source] || {};
    if (override.enabled === false) {
      prepared.contributions.push({ ...structuredClone(original), disabled: true });
      continue;
    }
    const { pluginId, id, priority, tokens: _tokens, source: _source, ...raw } = original;
    const edited = applyExtensionPromptOverride(raw, override);
    if (edited.position !== 'depth') delete edited.depth;
    const item = canonicalPromptContribution(edited, pluginId, id, priority, estimateTokens);
    if (item.models && !item.models.includes(context.model.modelId) || item.modes && !item.modes.includes(context.mode)
      || item.conflictKey && conflicts.has(item.conflictKey)) continue;
    if (prepared.tokens + item.tokens > Math.min(4096, context.contextTokens)) throw contributionError('PLUGIN_CONTRIBUTION_BUDGET');
    prepared.contributions.push(structuredClone(item)); prepared.tokens += item.tokens;
    if (item.conflictKey) conflicts.add(item.conflictKey);
    prepared.trace.push({ pluginId: item.pluginId, id: item.id, stage: 'prompt', status: 'applied' });
  }
  check();
  const compiled = plan.finish(prepared);
  const trace = [...prepared.trace];
  let totalTokens = compiled.stats.totalTokens;
  for (let index = 0; index < compiled.messages.length; index += 1) {
    check();
    const message = compiled.messages[index];
    const result = await contributions.transformText('prompt', message.content,
      { ...context, isUser: message.role === 'user', depth: message.depth || 0 }, { signal, assertCurrent, deadline });
    // Native tokens also include vision payloads; a text-only hook must not erase that cost.
    const tokens = (message.tokens || 0) + estimateTokens(result.text) - estimateTokens(message.content);
    if (totalTokens - (message.tokens || 0) + tokens > compiled.stats.tokenBudget && result.text !== message.content) {
      trace.push(...result.trace.map((item) => ({ ...item, status: 'budget-skipped', block: index })));
    } else {
      totalTokens += tokens - (message.tokens || 0);
      compiled.messages[index] = { ...message, content: result.text, tokens };
      trace.push(...result.trace.map((item) => ({ ...item, block: index })));
    }
  }
  check();
  if (contributions.revision !== contributionRevision) throw contributionError('PLUGIN_CONTRIBUTION_STALE');
  compiled.stats = { ...compiled.stats, totalTokens,
    budgetUsedPct: Math.min(100, Math.round(totalTokens / compiled.stats.tokenBudget * 100)), pluginPromptTokens: prepared.tokens };
  compiled.pluginTrace = trace;
  compiled.pluginContributions = structuredClone(prepared.contributions);
  return compiled;
}
