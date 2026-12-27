import { formatShortChatDate as formatShortDate } from './timelineForest.js';

/** Builds a message preview from persisted timeline metadata without JSX or DOM. */
export function buildLastMessageForPreview(node, characterName) {
  const lm = node?.lastMessage;
  if (lm && typeof lm === 'object') {
    const rawText = String(lm.mes ?? '');
    return {
      id: `tl-preview-${node.fileName}`,
      index: Number.isInteger(lm.index)
        ? lm.index
        : Math.max(0, (node.messageCount || 1) - 1),
      sender: lm.name || (lm.is_user ? node.personaName || 'User' : characterName),
      isUser: Boolean(lm.is_user),
      time: lm.send_date || node.lastSendDate || formatShortDate(node),
      tokens: lm.tokens || Math.max(6, Math.ceil(rawText.length / 3.8)),
      text: rawText || '*(Empty message)*',
      swipeId: Number(lm.swipe_id ?? 0),
      swipeCount: Number(lm.swipe_count ?? 1),
      reasoning: lm.reasoning || '',
      reasoningDurationMs: lm.reasoningDurationMs ?? null,
      durationMs: lm.durationMs ?? lm.extra?.time_spent ?? null,
      api: lm.extra?.api || null,
      model: lm.extra?.model || null,
      fallbackInfo: lm.fallbackInfo || lm.extra?.fallback_info || null,
      worldInfoInfo: lm.worldInfoInfo || lm.extra?.world_info_activated || null,
      tokenUsage: lm.tokenUsage || lm.extra?.token_usage || null,
      userAvatarUrl: lm.userAvatarUrl || null,
      userAvatarMissing: Boolean(lm.userAvatarMissing),
      attachments: Array.isArray(lm.attachments) ? lm.attachments : [],
      checkpoint: node.checkpoint || lm.checkpoint || null,
    };
  }

  const fallbackText = String(node?.lastPreview || '');
  return {
    id: `tl-preview-${node?.fileName || 'empty'}`,
    index: Math.max(0, (node?.messageCount || 1) - 1),
    sender: characterName || 'Character',
    isUser: false,
    time: node?.lastSendDate || formatShortDate(node),
    tokens: Math.max(6, Math.ceil(fallbackText.length / 3.8)),
    text: fallbackText || '*(No messages in this chat yet)*',
    swipeId: 0,
    swipeCount: 1,
    reasoning: '',
  };
}
