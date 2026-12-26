export const decisionProviders = {
  chat: { label: 'Chat model (tool call)' },
  typesafe: { label: 'TypeSafe' },
  gemini: { label: 'Gemini Decisions' },
  openai: { label: 'OpenAI Decisions' },
};

export function decisionModelLabel({ provider, defaultModel }) {
  return defaultModel || (provider === 'chat' ? 'Selected chat model' : '');
}

/**
 * @typedef {keyof typeof decisionProviders} DecisionProvider
 * @typedef {string | number | boolean | null | Json[] | {[key: string]: Json}} Json
 * @typedef {{type: 'text', text: string} | {type: 'json', value: Json} |
 *   {type: 'image' | 'audio' | 'video' | 'document', mimeType: string,
 *    data: string}} DecisionBlock
 * @typedef {{type: 'noul', instructions: string} |
 *   {type: 'choice', criteria: Record<string, string>, instructions?: string} |
 *   {type: 'score', criteria: string[], instructions?: string}} Question
 * @typedef {{provider?: DecisionProvider, connectionId?: string,
 *   input: string | DecisionBlock[],
 *   questions: Record<string, Question>}} DecisionRequest
 * @typedef {{type: 'noul' | 'score', value: number} |
 *   {type: 'choice', value: string} | {type: 'refusal', value: null}} Answer
 * @typedef {{answers: Record<string, Answer & {confidence?: number,
 *   probabilities?: Record<string, number>}>}} DecisionResult
 */
