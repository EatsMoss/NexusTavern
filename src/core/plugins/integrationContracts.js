/** Fixed broker vocabulary. No URL, headers, paths, workflow or credential arguments. */
export const PLUGIN_INTEGRATION_OPERATIONS = Object.freeze({
  'service.health': Object.freeze({ capability: 'integrations.external.read', kind: 'external', sideEffect: false }),
  'api-hub.models': Object.freeze({ capability: 'integrations.external.read', kind: 'api-hub', sideEffect: false }),
  'comfyui.status': Object.freeze({ capability: 'integrations.local.read', kind: 'comfyui', sideEffect: false }),
  'comfyui.submit': Object.freeze({ capability: 'integrations.local.submit', kind: 'comfyui', sideEffect: true }),
});

const errors = Object.freeze({
  PLUGIN_INTEGRATION_INVALID: [400, 'Supply a valid connection reference, operation and request identity.'],
  PLUGIN_INTEGRATION_DENIED: [403, 'This instance is not authorized for the integration operation.'],
  PLUGIN_INTEGRATION_CONSENT_REQUIRED: [403, 'The owner must approve this exact side effect before submission.'],
  PLUGIN_INTEGRATION_URL_DENIED: [403, 'The integration destination is not permitted.'],
  PLUGIN_INTEGRATION_DNS_DENIED: [403, 'The integration address is not permitted.'],
  PLUGIN_INTEGRATION_REDIRECT_DENIED: [502, 'Integration redirects are not permitted.'],
  PLUGIN_INTEGRATION_RESPONSE_INVALID: [502, 'The integration returned an invalid or oversized response.'],
  PLUGIN_INTEGRATION_UNAVAILABLE: [503, 'The integration service is unavailable. No automatic retry was performed.'],
  PLUGIN_INTEGRATION_STORAGE_INVALID: [409, 'Stored integration tasks are invalid. The original file was not replaced.'],
  PLUGIN_INTEGRATION_TIMEOUT: [504, 'The integration deadline expired. A submitted side effect may have completed.'],
  PLUGIN_INTEGRATION_CANCELLED: [409, 'The integration operation was cancelled. Cancellation does not imply rollback.'],
  PLUGIN_INTEGRATION_CONFLICT: [409, 'This request identity already belongs to a different operation.'],
  PLUGIN_INTEGRATION_LIMIT: [429, 'The integration resource budget is exhausted.'],
  PLUGIN_INTEGRATION_CLOSED: [503, 'The integration runtime is closed.'],
});

export class PluginIntegrationError extends Error {
  constructor(code) {
    if (!Object.hasOwn(errors, code)) throw new TypeError('Invalid integration diagnostic.');
    const [status, message] = errors[code];
    super(message); this.name = 'PluginIntegrationError'; this.code = code; this.status = status;
  }
  toJSON() { return { ok: false, code: this.code, error: this.message }; }
}

export function validatePluginIntegrationRequest(raw) {
  const invalid = () => { throw new PluginIntegrationError('PLUGIN_INTEGRATION_INVALID'); };
  if (!raw || Object.getPrototypeOf(raw) !== Object.prototype
    || Reflect.ownKeys(raw).some((key) => typeof key !== 'string')
    || Reflect.ownKeys(raw).sort().join(',') !== 'connection,operation,requestId') invalid();
  for (const key of Reflect.ownKeys(raw)) {
    const descriptor = Object.getOwnPropertyDescriptor(raw, key);
    if (!descriptor.enumerable || !Object.hasOwn(descriptor, 'value') || typeof descriptor.value !== 'string') invalid();
  }
  if (!/^connection_[a-f0-9]{64}$/.test(raw.connection)
    || !Object.hasOwn(PLUGIN_INTEGRATION_OPERATIONS, raw.operation)
    || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(raw.requestId)) invalid();
  return { connection: raw.connection, operation: raw.operation, requestId: raw.requestId };
}
