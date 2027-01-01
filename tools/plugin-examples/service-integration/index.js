/** PL6 trusted host reference. The broker executes fixed operations; no external Node module is loaded. */
export const manifest = Object.freeze({ manifestVersion: 1, id: 'example.service-integration', name: 'Service Integration',
  version: '1.0.0', api: { major: 1, minMinor: 0 }, entry: { client: 'index.js' },
  permissions: { required: ['integrations.local.read', 'integrations.local.submit', 'tools.execute'], optional: [] } });

/** Host supplies an opaque reference and stable logical submission ID. Tool arguments cannot change either.
 * Approval remains an independent owner operation; register/activate never grants consent or starts work. */
export function createServiceIntegration({ connection, submissionId, onReady = () => {} } = {}) {
  if (typeof connection !== 'string' || typeof submissionId !== 'string' || typeof onReady !== 'function') {
    throw new TypeError('Supply a host-approved connection and submission identity.');
  }
  return { activate(api) {
    if (!api.integrations) throw new Error('This host does not provide fixed server integration operations.');
    api.tools.register({ id: 'submit', definition: { description: 'Submit the exact owner-approved ComfyUI workflow once.',
      parameters: { type: 'object', properties: {}, required: [], additionalProperties: false } } },
    async (_input, { signal }) => {
      signal.throwIfAborted();
      const cancel = () => { try { api.integrations.cancel(submissionId); } catch { /* No operation may have been admitted. */ } };
      signal.addEventListener('abort', cancel, { once: true });
      try {
        const result = await api.integrations.execute({ connection, operation: 'comfyui.submit', requestId: submissionId });
        signal.throwIfAborted(); return result;
      } finally { signal.removeEventListener('abort', cancel); }
    });
    onReady(api.integrations);
  } };
}
