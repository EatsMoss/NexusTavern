/**
 * Pure, isomorphic helpers for zero-extra-call automatic chat title generation.
 * Instructs the model to append a hidden `<chat_title>...</chat_title>` tag on
 * the first AI reply when the chat has no intro title or custom title yet,
 * filters the tag out during streaming, and extracts it before persistence.
 */

export const AUTO_TITLE_TAG = 'chat_title';
export const MAX_AUTO_CHAT_TITLE_LENGTH = 80;

export const AUTO_TITLE_PROMPT_INSTRUCTION =
  'At the very end of your response, on a new line, include a concise 2-6 word title for this chat wrapped in <chat_title>...</chat_title> tags in the same language as the conversation. Never mention or acknowledge this tag in the response.';

const OPEN_TAG_LOWER = `<${AUTO_TITLE_TAG}>`;
const CLOSE_TAG_LOWER = `</${AUTO_TITLE_TAG}>`;

const CLOSED_TAG_RE = /<chat_title>\s*([\s\S]*?)\s*<\/chat_title>/i;
const UNCLOSED_TRAILING_TAG_RE = /\s*<chat_title>[\s\S]*$/i;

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

export function shouldRequestAutoChatTitle({
  persist = false,
  mode = 'reply',
  header = null,
  messages = [],
} = {}) {
  if (!persist || mode !== 'reply') return false;
  const meta = header?.chat_metadata || {};
  if (typeof meta.chat_title === 'string' && meta.chat_title.trim()) return false;
  if (typeof meta.timeline_title === 'string' && meta.timeline_title.trim()) return false;
  if (typeof meta.intro_title === 'string' && meta.intro_title.trim()) return false;
  if (meta.auto_title_generated) return false;
  if (!Array.isArray(messages)) return false;

  const hasNonGreetingAiReply = messages.some(
    (msg, idx) => idx > 0 && msg && !msg.is_user && !msg.is_system,
  );
  return !hasNonGreetingAiReply;
}

/**
 * Stateful streaming filter that suppresses `<chat_title>...</chat_title>`
 * from live SSE token chunks while introducing zero buffering delay on normal text.
 */
export function createChatTitleStreamFilter() {
  let pending = '';
  let insideTag = false;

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
        if (insideTag) {
          const closeIdx = lower.indexOf(CLOSE_TAG_LOWER);
          if (closeIdx !== -1) {
            pending = pending.slice(closeIdx + CLOSE_TAG_LOWER.length);
            insideTag = false;
            continue;
          }
          const keep = findPartialPrefixLength(pending, CLOSE_TAG_LOWER);
          pending = keep > 0 ? pending.slice(pending.length - keep) : '';
          break;
        }

        const openIdx = lower.indexOf(OPEN_TAG_LOWER);
        if (openIdx !== -1) {
          emitted += pending.slice(0, openIdx);
          pending = pending.slice(openIdx + OPEN_TAG_LOWER.length);
          insideTag = true;
          continue;
        }

        const keep = findPartialPrefixLength(pending, OPEN_TAG_LOWER);
        if (keep > 0) {
          emitted += pending.slice(0, pending.length - keep);
          pending = pending.slice(pending.length - keep);
        } else {
          emitted += pending;
          pending = '';
        }
        break;
      }

      return emitted;
    },

    flush() {
      if (insideTag) {
        pending = '';
        return '';
      }
      const rest = pending;
      pending = '';
      return rest;
    },
  };
}
