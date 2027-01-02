import { templateResult } from '../../../core/templates/engine.js';

function cleanSnippetText(rawText, context) {
  if (!rawText) return '';
  const { text, error } = templateResult(rawText, context);
  if (error) return error;

  return text
    .replace(/<(?:think|thinking|reasoning|thinking_block|thought)>[\s\S]*?<\/(?:think|thinking|reasoning|thinking_block|thought)>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export function resolveCharacterRowSnippet(item, { userName = 'User' } = {}) {
  if (!item) return { text: '', isIntro: false };
  const context = {
    charName: item.name || 'Character',
    userName: userName || 'User',
    charDescription: item.description || item.descriptionPreview || '',
  };
  const chatsCount = Number(item.chatsCount ?? item.chatStats?.chatsCount ?? 0);

  if (chatsCount > 0 && item.latestChatPreview) {
    const text = cleanSnippetText(item.latestChatPreview, context);
    if (text) return { text, isIntro: false };
  }

  const introText = cleanSnippetText(
    item.firstMesPreview || item.first_mes || '',
    context,
  );
  if (introText) return { text: introText, isIntro: true };

  if (item.isGroup) {
    const membersCount = Number(item.memberCount ?? item.members?.length ?? 0);
    return {
      text: membersCount > 0 ? `Group chat • ${membersCount} members` : 'Group chat',
      isIntro: false,
    };
  }

  return {
    text: cleanSnippetText(item.descriptionPreview || '', context),
    isIntro: false,
  };
}

function parseRowTimestampMs(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    const trimmed = raw.trim();
    const parsed = Date.parse(trimmed.replace(/(\d)(am|pm)\b/i, '$1 $2'));
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 0;
}

/**
 * Resolves the single-line supporting metadata (`"24 msgs · Nov 27, 01:40"`) for
 * a character card row's latest chat. Returns `null` when the character has no chats.
 */
export function resolveCharacterRowChatMeta(item, { nowYear } = {}) {
  if (!item) return null;
  const chatsCount = Math.max(0, Number(item.chatsCount ?? item.chatStats?.chatsCount ?? 0));
  if (chatsCount <= 0) return null;

  const rawMsgCount =
    item.latestChatMessageCount ?? item.chatStats?.latestChatMessageCount ?? null;
  let countLabel = '';
  let countTitle = '';
  if (rawMsgCount !== null && rawMsgCount !== undefined && Number.isFinite(Number(rawMsgCount))) {
    const count = Math.max(0, Math.floor(Number(rawMsgCount)));
    countLabel = `${count.toLocaleString('en-US')} ${count === 1 ? 'msg' : 'msgs'}`;
    countTitle = `${count.toLocaleString('en-US')} ${
      count === 1 ? 'message' : 'messages'
    } in latest chat`;
  }

  const rawDate =
    item.latestChatLastMessageAt ??
    item.chatStats?.latestChatLastMessageAt ??
    item.latestChatMtime ??
    item.chatStats?.latestChatMtime ??
    null;
  const tsMs = parseRowTimestampMs(rawDate);
  let dateLabel = '';
  let dateTitle = '';
  if (tsMs > 0) {
    try {
      const d = new Date(tsMs);
      const refYear = Number.isFinite(nowYear) ? nowYear : new Date().getFullYear();
      const sameYear = d.getFullYear() === refYear;
      const datePart = d.toLocaleDateString('en-US', {
        month: 'short',
        day: '2-digit',
        ...(sameYear ? {} : { year: 'numeric' }),
      });
      const timePart = d.toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      });
      dateLabel = `${datePart}, ${timePart}`;
      dateTitle = `Last message: ${d.toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: '2-digit',
      })}, ${timePart}`;
    } catch {
      dateLabel = '';
    }
  }

  if (!countLabel && !dateLabel) return null;

  const title = [countTitle, dateTitle].filter(Boolean).join(' • ');
  return {
    countLabel,
    dateLabel,
    title,
  };
}
