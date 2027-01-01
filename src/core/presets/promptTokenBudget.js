/** Shared context and response limits used by prompt compilation and budget hints. */
export function resolvePromptTokenBudget(data = {}) {
  const maxContext = Math.min(2000000, Math.max(512, Number(data.openai_max_context) || 16384));
  const maxTokens = Math.min(256000, Math.max(16, Number(data.openai_max_tokens) || 1000));
  return { maxContext, maxTokens, tokenBudget: Math.max(256, maxContext - maxTokens) };
}