/** Merge inline batches into their character reply; retain legacy system-card handling. */
export function insertComfyChatMessage(messages, image, { tempStreamId, totalMessages }) {
  if (!image.image?.messageId && !image.plugin?.messageId) return messages;
  if (image.isSystem && messages.some((message) => message.plugin?.messageId === image.plugin.messageId)) return messages;
  if (!image.isSystem) {
    const index = messages.findIndex((message) => message.id === tempStreamId || message.index === image.index);
    if (index < 0) return [...messages, image];
    return messages.map((message, position) => position === index
      ? { ...message, ...image, id: message.id, reasoning: image.reasoning || message.reasoning,
        isStreaming: true, imageGenerating: false } : message);
  }
  const next = messages.filter((message) => message.id !== tempStreamId || message.text?.trim())
    .map((message) => message.id === tempStreamId ? { ...message, index: totalMessages } : message);
  const pendingIndex = next.findIndex((message) => message.id === tempStreamId);
  next.splice(pendingIndex < 0 ? next.length : pendingIndex, 0, image);
  return next;
}

/** Materialize a missing reply only for legacy system-card streams. */
export function materializeComfyReply(messages, reply) {
  if (!reply.text?.trim() || messages.some((message) => message.id === reply.id)) return messages;
  if (!messages.some((message) => message.plugin?.id === 'comfyui')) return messages;
  const index = Math.max(-1, ...messages.map((message) => message.index ?? -1)) + 1;
  return [...messages, { ...reply, index }];
}

/** Only successfully persisted images make an otherwise empty answer valid. */
export function resolveComfyReplyOutcome(text, reasoning, imageMessages = []) {
  const imageOnly = imageMessages.length > 0 && !text.trim();
  return {
    imageOnly,
    text: imageOnly ? '' : text,
    reasoning,
    imageReply: imageMessages.length ? {
      version: 1, messageIds: imageMessages.map((saved) => saved.message.image?.messageId || saved.message.plugin?.messageId),
    } : null,
  };
}