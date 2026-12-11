export const DEFAULT_NEW_CHAT_PROMPT = 'Start a new chat';

export function readNewChatPrompt(data = {}) {
  return String(data.new_chat_prompt ?? DEFAULT_NEW_CHAT_PROMPT);
}