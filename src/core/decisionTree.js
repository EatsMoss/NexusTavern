export const regenerationLimit = 3;
export const defaultDecisionTtl = 1;

export function defaultDecisionTree(phase = 'after') {
  const before = phase === 'before';
  return {
    enabled: false,
    root: {
      connectionId: '',
      state: before ? '{{lastUserMessage}}' : '{{lastMessage}}',
      instructions: '',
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
