export const decisionProviders = {
  chat: { label: 'Chat model' },
  typesafe: { label: 'TypeSafe' },
  gemini: { label: 'Gemini Decisions' },
  openai: { label: 'OpenAI Decisions' },
};

export class DecisionError extends Error {
  constructor(message, status = 400, options) {
    super(message, options);
    this.status = status;
  }

  // Parser messages can contain credentials. Keep the original cause private.
  static store(file, cause) {
    const reason = cause instanceof SyntaxError ? 'Invalid JSON'
      : cause.code || 'Invalid store format';
    return new DecisionError(`${file}: ${reason}.`, 500, { cause });
  }
}

export function checkProvider(provider, requested = provider) {
  if (typeof provider !== 'string' || !Object.hasOwn(decisionProviders, provider)) {
    throw new DecisionError('Select a decision provider.');
  }
  if (requested !== provider) {
    throw new DecisionError('The connection uses a different provider.');
  }
}

// Exclude endpoints and secret references from the client snapshot.
export function decisionState({ decisionConnections = [], activeDecisionConnectionId = '' }) {
  return {
    decisionConnections: decisionConnections.map(
      ({ id, provider, name, defaultModel = '' }) => ({ id, provider, name, defaultModel }),
    ),
    activeDecisionConnectionId,
  };
}

export const regenerationLimit = 3;
export const defaultDecisionTtl = 1;

export function defaultDecisionTree(phase = 'after') {
  const before = phase === 'before';
  return {
    enabled: false,
    root: {
      connectionId: '',
      state: before ? '{{lastUserMessage}}' : '{{lastMessage}}',
      questions: [{
        id: before ? 'request' : 'refusal',
        type: 'noul',
        instructions: before
          ? 'Does the user ask a question?'
          : 'Does the assistant refuse to answer the request?',
        options: [],
        mode: 'threshold',
        threshold: 0.5,
        then: [{ type: before ? 'noop' : 'regenerate' }],
        else: [{ type: 'noop' }],
      }],
    },
  };
}

function decisionMessages({ state, questions }) {
  const text = typeof state === 'string' ? state : state.map((block) => {
    if (block.type === 'text') return block.text;
    if (block.type === 'json') return JSON.stringify(block.value, null, 2);
    return `[${block.mimeType}]`;
  }).join('\n');
  const items = Object.entries(questions).map(([id, question]) => {
    const { type, instructions, criteria } = question;
    const lines = [instructions];
    if (criteria) {
      lines.push('Criteria:');
      for (const [key, label] of Object.entries(criteria)) {
        lines.push(`  ${key}: ${label}`);
      }
    }
    return {
      role: 'system', wireRole: 'question', name: `${id} (${type})`,
      content: lines.filter(Boolean).join('\n'),
    };
  });
  return [{ role: 'user', wireRole: 'state', content: text }, ...items]
    .map((item, index) => ({ ...item, index, chars: item.content.length }));
}

// Derive display fields from sanitized entries, never from the wire payload.
export function decisionLogView(details) {
  const decision = details?.decision;
  if (!decision) return details;
  if (!decision.answers) return { ...details, messages: decisionMessages(decision) };
  const response = Object.entries(decision.answers).map(([id, answer]) => {
    const { type, value, confidence, probabilities } = answer;
    const lines = [`${id} (${type}): ${value ?? 'No answer'}`];
    if (confidence != null) lines.push(`  Confidence: ${confidence}`);
    for (const [key, probability] of Object.entries(probabilities ?? {})) {
      lines.push(`  ${key}: ${probability}`);
    }
    return lines.join('\n');
  }).join('\n');
  return { ...details, response };
}

export function formatDecisionDetails(decision) {
  if (decision.answers) return `Answers\n${JSON.stringify(decision.answers, null, 2)}`;
  const [state, ...items] = decisionMessages(decision);
  const questions = items.map(({ name, content }) => `${name}\n${content}`);
  return `State\n${state.content}\n\nQuestions\n${questions.join('\n\n')}`;
}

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
 *   headers?: string, selection?: {connectionId?: string, modelId?: string},
 *   input: string | DecisionBlock[],
 *   questions: Record<string, Question>}} DecisionRequest
 * @typedef {{type: 'noul' | 'score', value: number} |
 *   {type: 'choice', value: string} | {type: 'refusal', value: null}} Answer
 * @typedef {{answers: Record<string, Answer & {confidence?: number,
 *   probabilities?: Record<string, number>}>}} DecisionResult
 */
