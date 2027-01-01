/** Exposes only the history values needed by macro display, not the full chat. */
export function buildMacroHistory(messages = []) {
  const textOf = (message) => String(message?.swipes?.[message.swipe_id ?? message.swipeId ?? 0]
    ?? message?.mes ?? message?.text ?? '');
  const isUser = (message) => Boolean(message.is_user ?? message.isUser ?? message.role === 'user');
  const isSystem = (message) => Boolean(message.is_system || message.role === 'system');
  const user = messages.findLast((message) => !isSystem(message) && isUser(message));
  const character = messages.findLast((message) => !isSystem(message) && !isUser(message));
  return {
    lastMessage: textOf(messages.at(-1)), lastUserMessage: textOf(user), lastCharMessage: textOf(character),
    lastMessageId: messages.length - 1, lastUserMessageDate: user?.send_date ?? user?.sendDate,
  };
}