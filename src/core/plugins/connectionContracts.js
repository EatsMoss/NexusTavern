import { PluginIntegrationError } from './integrationContracts.js';
import { PLUGIN_GENERATION_INPUT_MAX_BYTES } from './resourceLimits.js';

const invalid = () => { throw new PluginIntegrationError('PLUGIN_INTEGRATION_INVALID'); };
export const PLUGIN_ENDPOINT_CAPABILITIES = Object.freeze({ connections: 'connections.endpoint.invoke', http: 'network.configured' });
export function validatePluginConnectionRequest(raw, kind) {
  if (!Object.hasOwn(PLUGIN_ENDPOINT_CAPABILITIES, kind)) invalid();
  const copy = record(raw); const field = kind === 'connections' ? 'connectionId' : 'connectorId';
  if (typeof copy[field] !== 'string' || !copy[field].trim() || copy[field].length > 256
    || typeof copy.requestId !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(copy.requestId)) invalid();
  const endpoint = Object.fromEntries(Object.entries(copy).filter(([key]) => ![field, 'requestId'].includes(key)));
  validatePluginEndpointRequest(endpoint);
  return JSON.parse(JSON.stringify(copy));
}
function record(raw) {
  if (!raw || Object.getPrototypeOf(raw) !== Object.prototype) invalid();
  const copy = {};
  for (const key of Reflect.ownKeys(raw)) {
    const descriptor = Object.getOwnPropertyDescriptor(raw, key);
    if (typeof key !== 'string' || !descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) invalid();
    Object.defineProperty(copy, key, { value: descriptor.value, enumerable: true });
  }
  return copy;
}

/** Shared strict endpoint vocabulary; validation alone grants no network authority. */
export function validatePluginEndpointRequest(raw) {
  const copy = record(raw);
  if (Object.keys(copy).some((key) => !['method', 'path', 'query', 'headers', 'body', 'bodyType', 'responseType'].includes(key))
    || !['GET', 'POST', 'PUT', 'DELETE'].includes(copy.method)
    || !['json', 'text', 'bytes', 'sse'].includes(copy.responseType)
    || typeof copy.path !== 'string' || copy.path.length > 2048 || !copy.path.startsWith('/')
    || /[\\%?#\s\x00-\x1f\x7f]/.test(copy.path) || copy.path.includes('//')
    || copy.path.split('/').some((part) => part === '.' || part === '..')) invalid();
  const query = record(copy.query ?? {});
  if (Object.keys(query).length > 64 || Object.entries(query).some(([key, value]) => key.length < 1 || key.length > 128
    || !['string', 'number', 'boolean'].includes(typeof value) || typeof value === 'number' && !Number.isFinite(value)
    || String(value).length > 4096)) invalid();
  const headers = {};
  for (const [key, value] of Object.entries(record(copy.headers ?? {}))) {
    const name = key.toLowerCase();
    if (!/^[a-z0-9!#$&'*+.^_`|~-]{1,128}$/.test(name) || Object.hasOwn(headers, name)
      || /^(?:authorization|proxy-.*|cookie|set-cookie|host|connection|content-length|transfer-encoding|trailer|te|upgrade|expect|accept-encoding|forwarded|x-forwarded-.*|x-api-key|api-key|x-goog-api-key|origin|referer)$/i.test(name)
      || typeof value !== 'string' || value.length > 4096 || /[^\x20-\x7e]/.test(value)) invalid();
    Object.defineProperty(headers, name, { value, enumerable: true });
  }
  if (Object.keys(headers).length > 32) invalid();
  const bodyType = copy.bodyType ?? 'json';
  if (!['json', 'text', 'base64'].includes(bodyType) || copy.method === 'GET' && copy.body !== undefined) invalid();
  let body = copy.body;
  if (body !== undefined) {
    if (bodyType !== 'json' && typeof body !== 'string') invalid();
    if (bodyType === 'base64' && (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(body))) invalid();
    if (bodyType === 'json') {
      const inspect = (value, depth = 0) => {
        if (depth > 32) invalid();
        if (value === null || ['string', 'boolean'].includes(typeof value) || typeof value === 'number' && Number.isFinite(value)) return;
        if (Array.isArray(value)) {
          if (Object.getPrototypeOf(value) !== Array.prototype || Reflect.ownKeys(value).length !== value.length + 1) invalid();
          for (let index = 0; index < value.length; index += 1) {
            const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
            if (!descriptor || !Object.hasOwn(descriptor, 'value')) invalid(); inspect(descriptor.value, depth + 1);
          }
        } else { for (const item of Object.values(record(value))) inspect(item, depth + 1); }
      };
      inspect(body);
      body = JSON.stringify(body);
    }
    if (new TextEncoder().encode(body).length > PLUGIN_GENERATION_INPUT_MAX_BYTES) invalid();
  }
  return { method: copy.method, path: copy.path, query, headers, body, bodyType, responseType: copy.responseType };
}