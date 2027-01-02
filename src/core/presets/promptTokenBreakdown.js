const tokenCount = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.round(number)) : 0;
};

/** Lore is a per-generation snapshot, not part of the persisted chat text. */
export function latestLorebookTokens(messages = []) {
  if (!Array.isArray(messages)) return 0;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (!message || message.isUser || message.is_user || message.is_system || message.role === 'user' || message.role === 'system') continue;
    return tokenCount((message.worldInfoInfo || message.extra?.world_info_activated)?.tokens);
  }
  return 0;
}

export function buildPromptTokenBreakdown(promptTokens, chatTokens, lorebookTokens) {
  const prompts = tokenCount(promptTokens);
  const chat = Math.min(prompts, tokenCount(chatTokens));
  const lorebook = tokenCount(lorebookTokens);
  return { totalTokens: prompts + lorebook, chatTokens: chat, otherPromptTokens: prompts - chat, lorebookTokens: lorebook };
}

export function formatPromptTokenBreakdown(breakdown) {
  const format = (value) => tokenCount(value).toLocaleString('en-US');
  return `Total prompt tokens (estimated): ${format(breakdown.totalTokens)}\nChat history tokens: ${format(breakdown.chatTokens)}\nOther prompt tokens: ${format(breakdown.otherPromptTokens)}\nLorebook tokens (latest generation): ${format(breakdown.lorebookTokens)}`;
}