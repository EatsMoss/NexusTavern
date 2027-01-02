/**
 * Pure, isomorphic helpers for zero-extra-call automatic chat, branch, and
 * checkpoint title generation.
 *
 * Supports:
 * - Configurable built-in plugin settings (initial AI reply #, assistant-card
 *   1st-reply fast path, one-time naming for legacy date-only chats, periodic
 *   updates every N AI replies, and branch/checkpoint auto-naming).
 * - Two-part prompt injection (full instruction prompt placed e.g. at Start of
 *   Chat alongside Message Recap or at @Depth, plus a short Rename Nudge sent
 *   only on turns when a rename is actually triggered).
 * - Manual title lock: user-renamed chats/branches/checkpoints are never
 *   overwritten and receive no title instructions or nudges.
 * - Intro-named chats (`intro_title`) ARE eligible for initial and periodic
 *   renaming.
 */

import { readSwipeCheckpoint, resolveMessageActiveSwipeId } from './chatCheckpoints.js';
import { parseEmbeddedChatTimestamp } from './timelineForest.js';

export const AUTO_TITLE_CONFIG_SCHEMA_VERSION = 1;
export const AUTO_TITLE_TAG = 'chat_title';
export const AUTO_START_SUMMARY_TAG = 'chat_summary';
export const MAX_AUTO_CHAT_TITLE_LENGTH = 80;
export const MAX_AUTO_START_SUMMARY_LENGTH = 360;

export const DEFAULT_INITIAL_AI_MESSAGE_NUMBER = 4;
export const DEFAULT_PERIODIC_UPDATE_INTERVAL = 20;
export const DEFAULT_START_SUMMARY_AI_MESSAGE_NUMBER = 1;
export const DEFAULT_INSTRUCTION_DEPTH = 4;
export const DEFAULT_NUDGE_DEPTH = 0;

export const DEFAULT_AUTO_TITLE_INSTRUCTION_PROMPT =
  '[CHAT TITLE PROTOCOL: When explicitly requested at the end of the prompt to generate or update the chat title, append a concise 2-6 word title reflecting the current story or conversation at the very end of your response on a new line, wrapped in <chat_title>...</chat_title> tags in the same language as the conversation. Do not output <chat_title> unless requested, and never mention or acknowledge this tag in your response.]';

export const DEFAULT_AUTO_TITLE_NUDGE_PROMPT =
  '[At the very end of your response, on a new line, include a concise 2-6 word title for this chat wrapped in <chat_title>...</chat_title> tags in the same language as the conversation.]';

export const DEFAULT_AUTO_START_SUMMARY_PROMPT =
  '[At the very end of your response, on a new line, include a concise 1-2 sentence summary of the initial plot/premise wrapped in <chat_summary>...</chat_summary> tags in the same language as the conversation. Never mention or acknowledge this tag in your response.]';

export const AUTO_TITLE_PROMPT_INSTRUCTION = DEFAULT_AUTO_TITLE_NUDGE_PROMPT;

const VALID_ROLES = new Set(['system', 'user']);
const VALID_INSTRUCTION_POSITIONS = new Set(['before_history', 'depth', 'after_all']);
const VALID_NUDGE_POSITIONS = new Set(['after_all', 'depth']);

const HIDDEN_TAG_PAIRS = [
  { open: `<${AUTO_TITLE_TAG}>`, close: `</${AUTO_TITLE_TAG}>` },
  { open: `<${AUTO_START_SUMMARY_TAG}>`, close: `</${AUTO_START_SUMMARY_TAG}>` },
];

const CLOSED_TAG_RE = /<chat_title>\s*([\s\S]*?)\s*<\/chat_title>/i;
const UNCLOSED_TRAILING_TAG_RE = /\s*<chat_title>[\s\S]*$/i;
const CLOSED_SUMMARY_TAG_RE = /<chat_summary>\s*([\s\S]*?)\s*<\/chat_summary>/i;
const UNCLOSED_TRAILING_SUMMARY_TAG_RE = /\s*<chat_summary>[\s\S]*$/i;

const DATE_ONLY_TITLE_PATTERNS = [
  /^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}(?:[\sT@_-]+\d{1,2}[:h]\d{1,2}(?:[:m]\d{1,2}s?)?(?:\d{1,3}ms)?)?$/i,
  /^\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?$/,
  /^Story\s*·\s*[A-Za-z]{3,9}\s+\d{1,2},\s*\d{1,2}:\d{2}\s*(?:AM|PM)?$/i,
];

function clampInt(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

export function normalizeAutoTitleConfig(raw = null) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const enabled = src.enabled !== false;
  const initialNamingEnabled = src.initialNamingEnabled !== false;
  const initialAiMessageNumber = clampInt(
    src.initialAiMessageNumber,
    1,
    50,
    DEFAULT_INITIAL_AI_MESSAGE_NUMBER,
  );
  const assistantImmediateEnabled = src.assistantImmediateEnabled !== false;
  const renameDateChatsEnabled = src.renameDateChatsEnabled !== false;
  const periodicUpdateEnabled = src.periodicUpdateEnabled !== false;
  const periodicUpdateInterval = clampInt(
    src.periodicUpdateInterval,
    2,
    500,
    DEFAULT_PERIODIC_UPDATE_INTERVAL,
  );
  const branchAndCheckpointNamingEnabled = src.branchAndCheckpointNamingEnabled !== false;
  const startSummaryEnabled = src.startSummaryEnabled !== false;
  const startSummaryAiMessageNumber = clampInt(
    src.startSummaryAiMessageNumber,
    1,
    50,
    DEFAULT_START_SUMMARY_AI_MESSAGE_NUMBER,
  );
  const startSummaryPrompt =
    typeof src.startSummaryPrompt === 'string'
      ? src.startSummaryPrompt
      : DEFAULT_AUTO_START_SUMMARY_PROMPT;

  const instructionRole = VALID_ROLES.has(src.instructionRole) ? src.instructionRole : 'system';
  const instructionPosition = VALID_INSTRUCTION_POSITIONS.has(src.instructionPosition)
    ? src.instructionPosition
    : 'before_history';
  const instructionDepth = clampInt(src.instructionDepth, 0, 200, DEFAULT_INSTRUCTION_DEPTH);
  const instructionPrompt =
    typeof src.instructionPrompt === 'string'
      ? src.instructionPrompt
      : DEFAULT_AUTO_TITLE_INSTRUCTION_PROMPT;

  const nudgeRole = VALID_ROLES.has(src.nudgeRole) ? src.nudgeRole : 'system';
  const nudgePosition = VALID_NUDGE_POSITIONS.has(src.nudgePosition)
    ? src.nudgePosition
    : 'after_all';
  const nudgeDepth = clampInt(src.nudgeDepth, 0, 200, DEFAULT_NUDGE_DEPTH);
  const nudgePrompt =
    typeof src.nudgePrompt === 'string' ? src.nudgePrompt : DEFAULT_AUTO_TITLE_NUDGE_PROMPT;

  return {
    schemaVersion: AUTO_TITLE_CONFIG_SCHEMA_VERSION,
    enabled,
    initialNamingEnabled,
    initialAiMessageNumber,
    assistantImmediateEnabled,
    renameDateChatsEnabled,
    periodicUpdateEnabled,
    periodicUpdateInterval,
    branchAndCheckpointNamingEnabled,
    startSummaryEnabled,
    startSummaryAiMessageNumber,
    startSummaryPrompt,
    instructionRole,
    instructionPosition,
    instructionDepth,
    instructionPrompt,
    nudgeRole,
    nudgePosition,
    nudgeDepth,
    nudgePrompt,
  };
}

export function createDefaultAutoTitleConfig({ enabled = true } = {}) {
  return normalizeAutoTitleConfig({ enabled: Boolean(enabled) });
}

export function isAssistantCardName(charName = '') {
  return /assistant/i.test(String(charName || ''));
}

export function isDateOnlyChatTitle(title = '') {
  const clean = String(title || '').trim();
  if (!clean) return true;
  if (parseEmbeddedChatTimestamp(clean) > 0) return true;
  return DATE_ONLY_TITLE_PATTERNS.some((re) => re.test(clean));
}

export function sanitizeAutoChatTitle(raw = '') {
  const cleaned = String(raw || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/^[\s"'`«»„“”*#:\-–—]+|[\s"'`«»„“”*#:\-–—]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  if (cleaned.length > MAX_AUTO_CHAT_TITLE_LENGTH) {
    return cleaned.slice(0, MAX_AUTO_CHAT_TITLE_LENGTH).trim();
  }
  return cleaned;
}

export function extractAutoChatTitle(text = '') {
  const source = String(text || '');
  if (!source) return { title: '', cleanText: '' };

  const match = CLOSED_TAG_RE.exec(source);
  if (match) {
    const title = sanitizeAutoChatTitle(match[1]);
    const before = source.slice(0, match.index).replace(/[ \t]*\r?\n[ \t]*$/, '');
    const after = source.slice(match.index + match[0].length).replace(/^[ \t]*\r?\n/, '');
    const cleanText = before && after ? `${before}\n${after}` : `${before}${after}`;
    return { title, cleanText: cleanText.trimEnd() };
  }

  if (UNCLOSED_TRAILING_TAG_RE.test(source)) {
    return {
      title: '',
      cleanText: source.replace(UNCLOSED_TRAILING_TAG_RE, '').trimEnd(),
    };
  }

  return { title: '', cleanText: source };
}

export function sanitizeAutoStartSummary(raw = '') {
  const cleaned = String(raw || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/^[\s"'`«»„“”*#:\-–—]+|[\s"'`«»„“”*#:\-–—]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  if (cleaned.length > MAX_AUTO_START_SUMMARY_LENGTH) {
    return cleaned.slice(0, MAX_AUTO_START_SUMMARY_LENGTH).trim();
  }
  return cleaned;
}

export function extractAutoStartSummary(text = '') {
  const source = String(text || '');
  if (!source) return { summary: '', cleanText: '' };

  const match = CLOSED_SUMMARY_TAG_RE.exec(source);
  if (match) {
    const summary = sanitizeAutoStartSummary(match[1]);
    const before = source.slice(0, match.index).replace(/[ \t]*\r?\n[ \t]*$/, '');
    const after = source.slice(match.index + match[0].length).replace(/^[ \t]*\r?\n/, '');
    const cleanText = before && after ? `${before}\n${after}` : `${before}${after}`;
    return { summary, cleanText: cleanText.trimEnd() };
  }

  if (UNCLOSED_TRAILING_SUMMARY_TAG_RE.test(source)) {
    return {
      summary: '',
      cleanText: source.replace(UNCLOSED_TRAILING_SUMMARY_TAG_RE, '').trimEnd(),
    };
  }

  return { summary: '', cleanText: source };
}

/**
 * Counts AI replies in `messages` starting at `startIndex`, excluding the
 * opening character greeting (an AI message at index 0).
 */
export function countNonIntroAiReplies(messages = [], startIndex = 0) {
  if (!Array.isArray(messages) || messages.length === 0) return 0;
  let count = 0;
  const from = Math.max(0, Number(startIndex) || 0);
  for (let i = from; i < messages.length; i += 1) {
    const msg = messages[i];
    if (!msg || typeof msg !== 'object') continue;
    if (msg.is_user || msg.is_system) continue;
    if (i === 0) continue; // exclude intro greeting at index 0
    count += 1;
  }
  return count;
}

function findDeepestActiveForkPoint(messages = []) {
  if (!Array.isArray(messages)) return null;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (!msg || typeof msg !== 'object' || !Array.isArray(msg.swipe_info)) continue;
    const activeSwipeId = resolveMessageActiveSwipeId(msg);
    let hasOtherContinuation = false;
    for (let s = 0; s < msg.swipe_info.length; s += 1) {
      if (s === activeSwipeId) continue;
      if (msg.swipe_info[s]?.extra?.nexustavern?.continuation) {
        hasOtherContinuation = true;
        break;
      }
    }
    if (hasOtherContinuation) {
      return {
        forkIndex: i,
        forkSwipeId: activeSwipeId,
        swipeMeta: msg.swipe_info[activeSwipeId]?.extra?.nexustavern || {},
      };
    }
  }
  return null;
}

function findDeepestActiveCheckpointPoint(messages = []) {
  if (!Array.isArray(messages)) return null;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (!msg || typeof msg !== 'object') continue;
    const activeSwipeId = resolveMessageActiveSwipeId(msg);
    const checkpoint = readSwipeCheckpoint(msg, activeSwipeId);
    if (checkpoint) {
      return {
        checkpointIndex: i,
        checkpointSwipeId: activeSwipeId,
        checkpoint,
      };
    }
  }
  return null;
}

function resolveChatTitleState(meta = {}) {
  const chatTitle = typeof meta.chat_title === 'string' ? meta.chat_title.trim() : '';
  const timelineTitle = typeof meta.timeline_title === 'string' ? meta.timeline_title.trim() : '';
  const introTitle = typeof meta.intro_title === 'string' ? meta.intro_title.trim() : '';
  const effectiveTitle = chatTitle || timelineTitle;
  const explicitSource = typeof meta.chat_title_source === 'string' ? meta.chat_title_source : '';

  if (explicitSource === 'manual' && effectiveTitle) {
    return {
      isManualLocked: true,
      hasGeneratedTitle: false,
      isDateOnly: false,
      isIntroOnly: false,
    };
  }

  if (!effectiveTitle || isDateOnlyChatTitle(effectiveTitle)) {
    return {
      isManualLocked: false,
      hasGeneratedTitle: false,
      isDateOnly: true,
      isIntroOnly: false,
    };
  }

  if (explicitSource === 'intro' || (introTitle && effectiveTitle === introTitle && !meta.auto_title_generated)) {
    return {
      isManualLocked: false,
      hasGeneratedTitle: false,
      isDateOnly: false,
      isIntroOnly: true,
    };
  }

  if (explicitSource === 'auto' || meta.auto_title_generated) {
    return {
      isManualLocked: false,
      hasGeneratedTitle: true,
      isDateOnly: false,
      isIntroOnly: false,
    };
  }

  // Legacy custom title without explicit source flag — treat as manual so we never overwrite it.
  return {
    isManualLocked: true,
    hasGeneratedTitle: false,
    isDateOnly: false,
    isIntroOnly: false,
  };
}

/**
 * Evaluates whether automatic chat/branch/checkpoint title instructions and/or
 * rename nudge should be injected for the upcoming generation turn.
 */
export function evaluateAutoChatTitlePlan({
  persist = false,
  mode = 'reply',
  header = null,
  messages = [],
  charName = '',
  config = null,
} = {}) {
  const cfg = normalizeAutoTitleConfig(config);
  const emptyPlan = {
    enabled: cfg.enabled,
    shouldIncludeInstruction: false,
    shouldTriggerRename: false,
    shouldTriggerStartSummary: false,
    shouldFilterStream: false,
    target: 'none',
    reason: 'disabled',
    isManualLocked: false,
    nextAiReplyCount: 0,
    forkIndex: null,
    forkSwipeId: null,
    checkpointIndex: null,
    checkpointSwipeId: null,
    checkpointId: null,
    config: cfg,
  };

  if (!cfg.enabled || !persist || mode !== 'reply' || !Array.isArray(messages)) {
    return emptyPlan;
  }

  const hasAnyFeatureEnabled =
    cfg.initialNamingEnabled ||
    cfg.renameDateChatsEnabled ||
    cfg.periodicUpdateEnabled ||
    cfg.startSummaryEnabled;
  if (!hasAnyFeatureEnabled) {
    return emptyPlan;
  }

  const initialThreshold =
    cfg.assistantImmediateEnabled && isAssistantCardName(charName)
      ? 1
      : cfg.initialAiMessageNumber;

  const meta = header?.chat_metadata || {};

  // 1. Check active branch / checkpoint if enabled
  if (cfg.branchAndCheckpointNamingEnabled) {
    const activeFork = findDeepestActiveForkPoint(messages);
    const activeCp = findDeepestActiveCheckpointPoint(messages);

    const preferBranch =
      activeFork && (!activeCp || activeFork.forkIndex >= activeCp.checkpointIndex);
    const preferCheckpoint =
      activeCp && (!activeFork || activeCp.checkpointIndex > activeFork.forkIndex);

    if (preferBranch) {
      const { forkIndex, forkSwipeId, swipeMeta } = activeFork;
      const branchTitle =
        typeof swipeMeta.branchTitle === 'string' ? swipeMeta.branchTitle.trim() : '';
      const branchSource =
        typeof swipeMeta.branchTitleSource === 'string' ? swipeMeta.branchTitleSource : '';

      if (branchSource === 'manual' && branchTitle) {
        return {
          ...emptyPlan,
          target: 'branch',
          reason: 'manual_locked',
          isManualLocked: true,
          forkIndex,
          forkSwipeId,
        };
      }

      const upcomingBranchAi = countNonIntroAiReplies(messages, forkIndex + 1) + 1;
      const lastAiCount = Number(swipeMeta.branchTitleLastAiCount) || 0;
      let shouldTriggerRename = false;
      let reason = 'idle';

      if (!branchTitle) {
        if (cfg.initialNamingEnabled && upcomingBranchAi === initialThreshold) {
          shouldTriggerRename = true;
          reason = 'branch_initial';
        } else if (cfg.renameDateChatsEnabled && upcomingBranchAi > initialThreshold) {
          shouldTriggerRename = true;
          reason = 'branch_catchup';
        }
      } else if (
        cfg.periodicUpdateEnabled &&
        upcomingBranchAi - lastAiCount >= cfg.periodicUpdateInterval
      ) {
        shouldTriggerRename = true;
        reason = 'branch_periodic';
      }

      const usesSplitNudge = cfg.instructionPosition !== 'after_all';
      const shouldIncludeInstruction = usesSplitNudge ? true : shouldTriggerRename;
      return {
        ...emptyPlan,
        shouldIncludeInstruction,
        shouldTriggerRename,
        shouldFilterStream: shouldIncludeInstruction || shouldTriggerRename,
        target: 'branch',
        reason,
        nextAiReplyCount: upcomingBranchAi,
        forkIndex,
        forkSwipeId,
      };
    }

    if (preferCheckpoint) {
      const { checkpointIndex, checkpointSwipeId, checkpoint } = activeCp;
      if (checkpoint.labelSource === 'manual') {
        return {
          ...emptyPlan,
          target: 'checkpoint',
          reason: 'manual_locked',
          isManualLocked: true,
          checkpointIndex,
          checkpointSwipeId,
          checkpointId: checkpoint.id,
        };
      }

      const upcomingCpAi = countNonIntroAiReplies(messages, checkpointIndex + 1) + 1;
      const hasAutoTitle = Boolean(checkpoint.autoTitle);
      const lastAiCount = Number(checkpoint.autoTitleLastAiCount) || 0;
      let shouldTriggerRename = false;
      let reason = 'idle';

      if (!hasAutoTitle) {
        if (cfg.initialNamingEnabled && upcomingCpAi === initialThreshold) {
          shouldTriggerRename = true;
          reason = 'checkpoint_initial';
        } else if (cfg.renameDateChatsEnabled && upcomingCpAi > initialThreshold) {
          shouldTriggerRename = true;
          reason = 'checkpoint_catchup';
        }
      } else if (
        cfg.periodicUpdateEnabled &&
        upcomingCpAi - lastAiCount >= cfg.periodicUpdateInterval
      ) {
        shouldTriggerRename = true;
        reason = 'checkpoint_periodic';
      }

      const usesSplitNudge = cfg.instructionPosition !== 'after_all';
      const shouldIncludeInstruction = usesSplitNudge ? true : shouldTriggerRename;
      return {
        ...emptyPlan,
        shouldIncludeInstruction,
        shouldTriggerRename,
        shouldFilterStream: shouldIncludeInstruction || shouldTriggerRename,
        target: 'checkpoint',
        reason,
        nextAiReplyCount: upcomingCpAi,
        checkpointIndex,
        checkpointSwipeId,
        checkpointId: checkpoint.id,
      };
    }
  }

  // 2. Main chat title & start summary evaluation
  const upcomingAi = countNonIntroAiReplies(messages, 0) + 1;
  const hasStartSummary = Boolean(
    (typeof meta.start_summary === 'string' && meta.start_summary.trim()) ||
      meta.start_summary_generated,
  );
  const shouldTriggerStartSummary = Boolean(
    cfg.startSummaryEnabled &&
      !hasStartSummary &&
      upcomingAi === cfg.startSummaryAiMessageNumber,
  );

  const titleState = resolveChatTitleState(meta);
  if (titleState.isManualLocked) {
    return {
      ...emptyPlan,
      shouldTriggerStartSummary,
      shouldFilterStream: shouldTriggerStartSummary,
      target: 'chat',
      reason: shouldTriggerStartSummary ? 'start_summary' : 'manual_locked',
      isManualLocked: true,
      nextAiReplyCount: upcomingAi,
    };
  }

  const lastAiCount = Number(meta.auto_title_last_ai_count) || 0;
  let shouldTriggerRename = false;
  let reason = shouldTriggerStartSummary ? 'start_summary' : 'idle';

  if (!titleState.hasGeneratedTitle) {
    if (cfg.initialNamingEnabled && upcomingAi === initialThreshold) {
      shouldTriggerRename = true;
      reason = titleState.isIntroOnly ? 'intro_initial' : 'initial';
    } else if (
      cfg.renameDateChatsEnabled &&
      upcomingAi > initialThreshold &&
      !meta.auto_title_generated
    ) {
      shouldTriggerRename = true;
      reason = titleState.isIntroOnly ? 'intro_catchup' : 'date_chat';
    }
  } else if (
    cfg.periodicUpdateEnabled &&
    upcomingAi - lastAiCount >= cfg.periodicUpdateInterval
  ) {
    shouldTriggerRename = true;
    reason = 'periodic';
  }

  // If the only enabled rule is initial naming and we're already past it with a generated title,
  // no need to keep sending the instruction either.
  const canEverRenameAgain =
    shouldTriggerRename ||
    cfg.periodicUpdateEnabled ||
    (!titleState.hasGeneratedTitle &&
      ((cfg.initialNamingEnabled && upcomingAi < initialThreshold) ||
        (cfg.renameDateChatsEnabled && !meta.auto_title_generated)));

  const usesSplitNudge = cfg.instructionPosition !== 'after_all';
  const shouldIncludeInstruction = canEverRenameAgain
    ? usesSplitNudge
      ? true
      : shouldTriggerRename
    : false;

  return {
    ...emptyPlan,
    shouldIncludeInstruction,
    shouldTriggerRename,
    shouldTriggerStartSummary,
    shouldFilterStream: shouldIncludeInstruction || shouldTriggerRename || shouldTriggerStartSummary,
    target: 'chat',
    reason,
    nextAiReplyCount: upcomingAi,
  };
}

export function shouldRequestAutoChatTitle(options = {}) {
  return evaluateAutoChatTitlePlan(options).shouldTriggerRename;
}

/**
 * Stateful streaming filter that suppresses `<chat_title>...</chat_title>` and
 * `<chat_summary>...</chat_summary>` from live SSE token chunks while
 * introducing zero buffering delay on normal text.
 */
export function createChatTitleStreamFilter() {
  let pending = '';
  let activeCloseTag = '';

  function findPartialPrefixLength(str, targetLower) {
    const lower = str.toLowerCase();
    const maxLen = Math.min(lower.length, targetLower.length - 1);
    for (let len = maxLen; len >= 1; len -= 1) {
      if (lower.endsWith(targetLower.slice(0, len))) {
        return len;
      }
    }
    return 0;
  }

  return {
    push(chunk) {
      if (!chunk) return '';
      pending += String(chunk);
      let emitted = '';

      while (pending.length > 0) {
        const lower = pending.toLowerCase();
        if (activeCloseTag) {
          const closeIdx = lower.indexOf(activeCloseTag);
          if (closeIdx !== -1) {
            pending = pending.slice(closeIdx + activeCloseTag.length);
            activeCloseTag = '';
            continue;
          }
          const keep = findPartialPrefixLength(pending, activeCloseTag);
          pending = keep > 0 ? pending.slice(pending.length - keep) : '';
          break;
        }

        let earliestIdx = -1;
        let matchedPair = null;
        for (const pair of HIDDEN_TAG_PAIRS) {
          const idx = lower.indexOf(pair.open);
          if (idx !== -1 && (earliestIdx === -1 || idx < earliestIdx)) {
            earliestIdx = idx;
            matchedPair = pair;
          }
        }

        if (matchedPair) {
          emitted += pending.slice(0, earliestIdx);
          pending = pending.slice(earliestIdx + matchedPair.open.length);
          activeCloseTag = matchedPair.close;
          continue;
        }

        let maxKeep = 0;
        for (const pair of HIDDEN_TAG_PAIRS) {
          const keep = findPartialPrefixLength(pending, pair.open);
          if (keep > maxKeep) maxKeep = keep;
        }
        if (maxKeep > 0) {
          emitted += pending.slice(0, pending.length - maxKeep);
          pending = pending.slice(pending.length - maxKeep);
        } else {
          emitted += pending;
          pending = '';
        }
        break;
      }

      return emitted;
    },

    flush() {
      if (activeCloseTag) {
        pending = '';
        return '';
      }
      const rest = pending;
      pending = '';
      return rest;
    },
  };
}
