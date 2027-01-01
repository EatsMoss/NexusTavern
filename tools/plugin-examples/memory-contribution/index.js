/** Explicit trusted PL5 reference; no discovery, storage, network, provider or implicit activation. */
export const manifest = Object.freeze({ manifestVersion: 1, id: 'example.memory', name: 'Memory Contribution',
  version: '1.0.0', api: { major: 1, minMinor: 0 }, entry: { client: 'index.js' },
  permissions: { required: ['prompt.contribute', 'tools.execute'], optional: [] } });

export function createMemoryContribution({ readMemory = () => 'The library closes at sunset.' } = {}) {
  return { activate(api) {
    api.prompt.register({ id: 'memory', priority: 10 }, async (context, { signal }) => {
      const content = await readMemory(context.target, signal);
      signal.throwIfAborted();
      return { content, role: 'system', position: 'before-history', tokenBudget: 256,
        modes: ['normal', 'swipe', 'continue'], conflictKey: 'scene-memory' };
    });
    api.tools.register({ id: 'recall', definition: { description: 'Recall a synthetic scene fact without external requests.',
      parameters: { type: 'object', properties: { topic: { type: 'string', minLength: 1, maxLength: 80 } },
        required: ['topic'], additionalProperties: false } } }, async ({ topic }, { signal }) => {
      signal.throwIfAborted(); return { status: 'completed', fact: `Synthetic memory: ${topic}` };
    });
  } };
}
