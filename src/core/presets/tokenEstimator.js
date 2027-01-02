/**
 * Isomorphic token estimator shared across client PromptManager, AppShell live chat
 * history tracking, and server Tail-First chat window summaries (`chatStore.js`).
 */

import {
  applyRegexPipeline,
  shouldRunRegexScript,
  REGEX_PLACEMENT,
} from '../regex/regexEngine.js';
import {
  normalizeRecapConfig,
  buildRecapSyntheticRegexScript,
} from '../recap/recapEngine.js';
import { templateResult } from '../templates/engine.js';
import { createTokenEstimateCache } from './tokenEstimateCache.js';

const textEstimateCache = createTokenEstimateCache();
const processedEstimateCache = createTokenEstimateCache();

export function clearTokenEstimateCaches() {
  textEstimateCache.clear();
  processedEstimateCache.clear();
}

export function getTokenEstimateCacheStats() {
  return { text: textEstimateCache.getStats(), processed: processedEstimateCache.getStats() };
}

const REASONING_TAGS_RE =
  /<(?:think|thinking|reasoning|thinking_block|thought)>[\s\S]*?<\/(?:think|thinking|reasoning|thinking_block|thought)>/gi;

export function stripReasoningBlocksForTokens(rawText = '') {
  if (!rawText) return '';
  return String(rawText).replace(REASONING_TAGS_RE, '').trim();
}

function renderTokenText(rawText, context) {
  const { text, error } = templateResult(rawText, context ?? {});
  // Never charge for a diagnostic or interrupt an unfinished editor draft.
  if (error) console.warn('Token estimate unavailable:', error);
  return text;
}

export function estimateTextTokens(rawText = '', tokenContext = null, { useCache = true } = {}) {
  return countRenderedTokens(renderTokenText(rawText, tokenContext), useCache);
}

function countRenderedTokens(text, useCache) {
  if (!text) return 0;
  const cacheKey = useCache ? text : null;
  if (useCache) {
    const cached = textEstimateCache.get(cacheKey);
    if (cached !== undefined) return cached;
  }

  const trimmed = text.trim();
  if (!trimmed) {
    if (useCache) textEstimateCache.set(cacheKey, 0);
    return 0;
  }

  let latinCount = 0;
  let cyrillicCount = 0;
  let cjkOrSymbolCount = 0;
  let punctOrTagCount = 0;

  for (const ch of trimmed) {
    const code = ch.codePointAt(0) || 0;
    if (
      (code >= 0x30 && code <= 0x39) ||
      (code >= 0x41 && code <= 0x5a) ||
      (code >= 0x61 && code <= 0x7a) ||
      ch === ' ' ||
      ch === '\t' ||
      ch === '\n' ||
      ch === '\r' ||
      code === 0x00a0 ||
      code === 0x2800 ||
      (code >= 0x2000 && code <= 0x200b)
    ) {
      latinCount += 1;
    } else if (code < 0x80) {
      punctOrTagCount += 1;
    } else if (
      (code >= 0x0400 && code <= 0x052f) ||
      (code >= 0x0370 && code <= 0x03ff) ||
      (code >= 0x00c0 && code <= 0x024f)
    ) {
      cyrillicCount += 1;
    } else {
      cjkOrSymbolCount += 1;
    }
  }

  const result = Math.max(
    1,
    Math.ceil(
      latinCount / 3.95 +
        cyrillicCount / 2.15 +
        punctOrTagCount / 2.6 +
        cjkOrSymbolCount / 1.25,
    ),
  );
  if (useCache) textEstimateCache.set(cacheKey, result);
  return result;
}

function extractRawHistoryMessageText(msg) {
  if (!msg || typeof msg !== 'object') return '';
  if (typeof msg.text === 'string') return msg.text;
  if (
    Array.isArray(msg.swipes) &&
    typeof msg.swipe_id === 'number' &&
    msg.swipes[msg.swipe_id] !== undefined
  ) {
    return String(msg.swipes[msg.swipe_id] ?? '');
  }
  return String(msg.mes ?? '');
}

/**
 * Estimates prompt tokens contributed by an array of chat history messages
 * (either client UI message objects or raw `.jsonl` server message records).
 */
export function estimateHistorySliceTokens(messages = [], tokenContext = null) {
  if (!Array.isArray(messages) || messages.length === 0) return 0;
  let sum = 0;
  for (const msg of messages) {
    if (!msg || msg.is_system) continue;
    const isUser = Boolean(msg.isUser ?? msg.is_user);
    const rendered = renderTokenText(extractRawHistoryMessageText(msg), tokenContext);
    const cleanText = isUser ? rendered : stripReasoningBlocksForTokens(rendered);
    sum += countRenderedTokens(cleanText, true);
  }
  return sum;
}

/**
 * Computes both active (post-regex / post-recap) and raw (uncompressed) token counts
 * for a chat history slice, respecting message depth from the tail of the chat.
 */
export function estimateHistorySliceTokenBreakdown(
  messages = [],
  tokenContext = null,
  { regexScripts = [], recapConfig = null, tailCountAfterSlice = 0, useCache = true } = {},
) {
  if (!Array.isArray(messages) || messages.length === 0) {
    return { activeTokens: 0, rawTokens: 0, savedTokens: 0 };
  }

  const charName = tokenContext?.charName || 'Character';
  const userName = tokenContext?.userName || 'User';
  const recapStripScript = recapConfig
    ? buildRecapSyntheticRegexScript(recapConfig)
    : null;
  const effectiveScripts = recapStripScript
    ? [recapStripScript, ...(Array.isArray(regexScripts) ? regexScripts : [])]
    : Array.isArray(regexScripts)
      ? regexScripts
      : [];

  const tailOffset = Math.max(0, Math.floor(Number(tailCountAfterSlice) || 0));
  // Snapshot values on every call, including in-place edits. Do not cache by object identity.
  // Only fields consumed by the prompt regex pipeline affect the processed estimate.
  const scriptSignatures = useCache ? effectiveScripts.map((script) =>
    script ? JSON.stringify([String(script.findRegex ?? ''), String(script.replaceString ?? ''),
      script.trimStrings || [], script.substituteRegex ?? 0]) : null) : [];
  let rawTokens = 0;
  let activeTokens = 0;

  for (let i = 0; i < messages.length; i += 1) {
    const msg = messages[i];
    if (!msg || msg.is_system) continue;
    const isUser = Boolean(msg.isUser ?? msg.is_user);
    const rendered = renderTokenText(extractRawHistoryMessageText(msg), tokenContext);
    const cleanText = isUser ? rendered : stripReasoningBlocksForTokens(rendered);
    if (!cleanText || !cleanText.trim()) continue;

    const rawTok = countRenderedTokens(cleanText, useCache);
    rawTokens += rawTok;

    if (effectiveScripts.length === 0) {
      activeTokens += rawTok;
      continue;
    }

    const msgDepth = messages.length - 1 - i + tailOffset;
    const placement = isUser ? REGEX_PLACEMENT.USER_INPUT : REGEX_PLACEMENT.AI_OUTPUT;
    const applicableScripts = effectiveScripts.filter((script) => shouldRunRegexScript(script, {
      placement, isPrompt: true, depth: msgDepth,
    }));
    if (applicableScripts.length === 0) {
      activeTokens += rawTok;
      continue;
    }
    // Depth/role select applicable rules. Their ordered content, not the exact
    // depth within an unchanged rule range, determines the transformation.
    const applicableSignature = useCache ? scriptSignatures.filter((_, index) =>
      shouldRunRegexScript(effectiveScripts[index], { placement, isPrompt: true, depth: msgDepth })) : null;
    // Templates can read context fields outside the cache key.
    const cacheResult = useCache && !applicableSignature.some((signature) =>
      signature.includes('{{') || signature.includes('{%'));
    const processedKey = cacheResult ? JSON.stringify([
      applicableSignature, charName, userName, cleanText,
    ]) : null;
    const cachedProcessed = cacheResult ? processedEstimateCache.get(processedKey) : undefined;
    if (cachedProcessed !== undefined) {
      activeTokens += cachedProcessed;
      continue;
    }
    let transformed;
    try {
      transformed = applyRegexPipeline(cleanText, applicableScripts, {
        placement, isPrompt: true, depth: msgDepth, charName, userName,
        macroContext: tokenContext,
      }).trim();
    } catch (error) {
      console.warn('Regex token estimate unavailable:', error.message);
      continue;
    }

    const activeTok = countRenderedTokens(transformed, useCache);
    if (cacheResult) processedEstimateCache.set(processedKey, activeTok);
    activeTokens += activeTok;
  }

  return {
    activeTokens,
    rawTokens,
    savedTokens: Math.max(0, rawTokens - activeTokens),
  };
}

/**
 * Computes prompt tokens added by enabled Message Recap prompts (Opening Rules + Closing Reminder).
 */
export function estimateRecapInjectedPromptTokens(rawConfig = null, tokenContext = null) {
  const cfg = normalizeRecapConfig(rawConfig);
  if (!cfg.enabled) return 0;
  let sum = 0;
  if (cfg.openingEnabled && cfg.openingPrompt?.trim()) {
    sum += estimateTextTokens(cfg.openingPrompt, tokenContext);
  }
  if (cfg.closingEnabled && cfg.closingPrompt?.trim()) {
    sum += estimateTextTokens(cfg.closingPrompt, tokenContext);
  }
  return sum;
}
