export function defaultDecisionTree() {
  return {
    enabled: false,
    root: {
      connectionId: '',
      state: '{{lastMessage}}',
      instructions: '',
      questions: [{
        id: 'refusal',
        type: 'noul',
        instructions: 'Does the assistant refuse to answer the request?',
        options: [],
        mode: 'threshold',
        threshold: 0.5,
        then: [{ type: 'regenerate' }],
        else: [{ type: 'noop' }],
      }],
    },
  };
}
