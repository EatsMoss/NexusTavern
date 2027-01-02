import { useEffect, useState } from 'react';
import { executeRegexOnBackend } from './regexApi.js';
import { REGEX_PLACEMENT, shouldRunRegexScript } from './regexEngine.js';

const CACHE_LIMIT = 500;
const BATCH_DELAY_MS = 16;

const resultCache = new Map();
const inFlightKeys = new Set();
const listenersByKey = new Map();
let pendingQueue = [];
let flushTimer = null;

function hashString(str = '') {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function buildScriptsFingerprint(scripts = []) {
  const parts = scripts.map(
    (s) =>
      `${s.id || ''}:${s.findRegex || ''}:${s.replaceString || ''}:${(s.trimStrings || []).join(',')}:${(s.placement || []).join(',')}:${s.disabled ? 1 : 0}:${s.markdownOnly ? 1 : 0}:${s.promptOnly ? 1 : 0}:${s.substituteRegex || 0}:${s.minDepth ?? ''}:${s.maxDepth ?? ''}:${s.runOnBackend ? 1 : 0}`,
  );
  return hashString(parts.join('\u0001'));
}

function buildRequestKey({ scriptsFingerprint, placement, depth, charName, userName, text, reasoning }) {
  const contentHash = hashString(`${text || ''}\u0002${reasoning || ''}`);
  return `${scriptsFingerprint}|${placement}|${depth ?? ''}|${charName}|${userName}|${contentHash}`;
}

function setCachedResult(key, value) {
  if (resultCache.has(key)) {
    resultCache.delete(key);
  } else if (resultCache.size >= CACHE_LIMIT) {
    const oldest = resultCache.keys().next().value;
    if (oldest !== undefined) resultCache.delete(oldest);
  }
  resultCache.set(key, value);
}

function notifyKey(key) {
  const set = listenersByKey.get(key);
  if (!set) return;
  for (const fn of set) {
    try {
      fn();
    } catch {
      // ignore listener errors
    }
  }
}

function subscribeKey(key, listener) {
  let set = listenersByKey.get(key);
  if (!set) {
    set = new Set();
    listenersByKey.set(key, set);
  }
  set.add(listener);
  return () => {
    const cur = listenersByKey.get(key);
    if (!cur) return;
    cur.delete(listener);
    if (cur.size === 0) listenersByKey.delete(key);
  };
}

async function flushPendingBatch() {
  flushTimer = null;
  if (pendingQueue.length === 0) return;

  const batch = pendingQueue;
  pendingQueue = [];

  // Group by scriptsFingerprint so each HTTP call sends one script array
  const groups = new Map();
  for (const item of batch) {
    const groupKey = item.scriptsFingerprint;
    let group = groups.get(groupKey);
    if (!group) {
      group = { scripts: item.scripts, items: [] };
      groups.set(groupKey, group);
    }
    group.items.push(item);
  }

  for (const group of groups.values()) {
    const payload = {
      scripts: group.scripts,
      isMarkdown: true,
      messages: group.items.map((item) => ({
        id: item.key,
        text: item.text,
        ...(item.hasReasoning ? { reasoning: item.reasoning } : {}),
        placement: item.placement,
        depth: item.depth,
        charName: item.charName,
        userName: item.userName,
      })),
    };

    try {
      const response = await executeRegexOnBackend(payload);
      const list = Array.isArray(response?.results) ? response.results : [];
      const byId = new Map(list.map((r) => [r.id, r]));

      for (const item of group.items) {
        inFlightKeys.delete(item.key);
        const match = byId.get(item.key);
        if (match) {
          setCachedResult(item.key, {
            text: match.text,
            reasoning: item.hasReasoning ? match.reasoning : undefined,
          });
          notifyKey(item.key);
        }
      }
    } catch {
      for (const item of group.items) {
        inFlightKeys.delete(item.key);
      }
    }
  }
}

function enqueueBackendDisplayJob(job) {
  if (resultCache.has(job.key) || inFlightKeys.has(job.key)) return;
  inFlightKeys.add(job.key);
  pendingQueue.push(job);
  if (!flushTimer) {
    flushTimer = setTimeout(flushPendingBatch, BATCH_DELAY_MS);
  }
}

export function hasEligibleBackendDisplayScript(scripts = [], { placement, depth, hasReasoning = false } = {}) {
  if (!Array.isArray(scripts) || scripts.length === 0) return false;
  for (let i = 0; i < scripts.length; i += 1) {
    const s = scripts[i];
    if (!s || !s.runOnBackend || s.disabled) continue;
    if (
      shouldRunRegexScript(s, {
        placement,
        isMarkdown: true,
        isStreaming: false,
        depth,
      })
    ) {
      return true;
    }
    if (
      hasReasoning &&
      shouldRunRegexScript(s, {
        placement: REGEX_PLACEMENT.REASONING,
        isMarkdown: true,
        isStreaming: false,
        depth,
      })
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Offloads display regex execution to the backend worker when at least one active
 * display rule for this message has `runOnBackend: true` and the message is not streaming.
 * Multiple concurrent messages are micro-batched into a single POST /api/regex/execute call.
 */
export function useBackendDisplayRegex({
  enabled = false,
  scripts = [],
  text = '',
  reasoning = '',
  placement = REGEX_PLACEMENT.AI_OUTPUT,
  depth = null,
  charName = 'Character',
  userName = 'User',
} = {}) {
  const hasReasoning = Boolean(reasoning);
  const shouldOffload =
    Boolean(enabled) &&
    Boolean(text || reasoning) &&
    hasEligibleBackendDisplayScript(scripts, { placement, depth, hasReasoning });

  const scriptsFingerprint = shouldOffload ? buildScriptsFingerprint(scripts) : '';
  const key = shouldOffload
    ? buildRequestKey({
        scriptsFingerprint,
        placement,
        depth,
        charName,
        userName,
        text,
        reasoning,
      })
    : '';

  const [, setTick] = useState(0);

  useEffect(() => {
    if (!shouldOffload || !key) return undefined;
    const unsubscribe = subscribeKey(key, () => setTick((n) => n + 1));
    if (!resultCache.has(key)) {
      enqueueBackendDisplayJob({
        key,
        scriptsFingerprint,
        scripts,
        text,
        reasoning,
        hasReasoning,
        placement,
        depth,
        charName,
        userName,
      });
    }
    return unsubscribe;
  }, [
    shouldOffload,
    key,
    scriptsFingerprint,
    scripts,
    text,
    reasoning,
    hasReasoning,
    placement,
    depth,
    charName,
    userName,
  ]);

  if (!shouldOffload || !key) {
    return { active: false, ready: false, text: null, reasoning: null };
  }

  const cached = resultCache.get(key);
  if (cached) {
    return {
      active: true,
      ready: true,
      text: cached.text,
      reasoning: cached.reasoning,
    };
  }

  return { active: true, ready: false, text: null, reasoning: null };
}

export function clearBackendRegexCache() {
  resultCache.clear();
  inFlightKeys.clear();
}
