import { assertPluginApiCompatible, PLUGIN_API_VERSION } from './apiVersion.js';
import { PluginContractError } from './errors.js';
import { PLUGIN_MANIFEST_MAX_BYTES, PLUGIN_MANIFEST_SCHEMA } from './manifestSchema.js';
import { copyPluginStorageValue, validatePluginStorageKey } from './storageContracts.js';

/**
 * @typedef {Object} PluginManifest
 * @property {1} manifestVersion
 * @property {string} id Lowercase namespaced identity, not a trusted author claim.
 * @property {string} name
 * @property {string} version Semantic version of this plugin, not the Plugin API.
 * @property {string} [description]
 * @property {string} [author]
 * @property {string} [license]
 * @property {{ major: number, minMinor: number }} api
 * @property {{ client: string }} entry Package-relative ESM file; never imported by validation.
 * @property {{ required: string[], optional: string[] }} permissions Requests only, not grants.
 * @property {'worker'|'document'} [runtime]
 * @property {string} [handler] Independent bundled worker for a document package.
 * @property {number} [dataVersion]
 * @property {Array<object>} [migrations] Non-executable global/scene key migrations.
 * @property {Array<string>} [surfaces] Declared document locations; empty defaults to settings.
 * @property {Array<{id: string, label: string, defaultUrl: string, requiresSecret: boolean, localAllowed: boolean}>} [connections] Connector declarations, not approved destinations.
 */

const reservedPathSegment = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
const reservedNamespace = new Set(['constructor', 'prototype', '__proto__']);
const encoder = new TextEncoder();

function invalid(field = 'manifest') {
  throw new PluginContractError('PLUGIN_MANIFEST_INVALID', field);
}

/** Only the fixed schema's keywords are needed; no executable or remote schema references. */
function validateValue(value, schema, field) {
  if (schema.type === undefined) {
    try { return copyPluginStorageValue(value); } catch { invalid(field); }
  } else if (schema.type === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) invalid(field);
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== null && prototype !== Object.prototype) invalid(field);
    const keys = Reflect.ownKeys(value);
    if (keys.length > Object.keys(schema.properties).length) invalid(field);
    for (const key of keys) {
      if (typeof key !== 'string' || !Object.hasOwn(schema.properties, key)) invalid(field);
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) invalid(field);
    }
    for (const key of schema.required) if (!Object.hasOwn(value, key)) invalid(field);
    const result = {};
    for (const key of keys) {
      result[key] = validateValue(Object.getOwnPropertyDescriptor(value, key).value, schema.properties[key],
        field === 'manifest' ? key : `${field}.${key}`);
    }
    return result;
  } else if (schema.type === 'array') {
    if (!Array.isArray(value) || value.length > schema.maxItems
      || Object.getPrototypeOf(value) !== Array.prototype
      || Reflect.ownKeys(value).length !== value.length + 1) invalid(field);
    const result = [];
    for (let index = 0; index < value.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      if (!descriptor?.enumerable || !Object.hasOwn(descriptor, 'value')) invalid(field);
      result.push(validateValue(descriptor.value, schema.items, field));
    }
    if (schema.uniqueItems && new Set(result).size !== result.length) invalid(field);
    return result;
  } else if (schema.type === 'string') {
    if (typeof value !== 'string' || /[\x00-\x1f\x7f]/.test(value)
      || value.length > (schema.maxLength ?? Infinity) * 2) invalid(field);
    const length = [...value].length;
    if (length < (schema.minLength ?? 0) || length > (schema.maxLength ?? Infinity)
      || schema.pattern && !new RegExp(schema.pattern).test(value)
      || schema.enum && !schema.enum.includes(value)) invalid(field);
  } else if (schema.type === 'boolean') {
    if (typeof value !== 'boolean') invalid(field);
  } else if (schema.type === 'integer') {
    if (!Number.isSafeInteger(value) || value < (schema.minimum ?? -Infinity)
      || value > (schema.maximum ?? Infinity)) invalid(field);
    if (schema.const !== undefined && value !== schema.const) {
      throw new PluginContractError('PLUGIN_MANIFEST_VERSION_UNSUPPORTED', field);
    }
  } else {
    throw new TypeError('Unsupported plugin manifest schema keyword.');
  }
  return value;
}

function assertSemanticFields(manifest) {
  for (const field of ['name', 'description', 'author', 'license']) {
    if (Object.hasOwn(manifest, field)
      && (manifest[field] !== manifest[field].trim() || /[\x00-\x1f\x7f]/.test(manifest[field]))) invalid(field);
  }
  if (manifest.id.split('.').some((segment) => reservedPathSegment.test(segment)
    || reservedNamespace.has(segment))) invalid('id');
  const version = manifest.version.match(new RegExp(PLUGIN_MANIFEST_SCHEMA.properties.version.pattern));
  if (version.slice(1, 4).some((part) => !Number.isSafeInteger(Number(part)))
    || version[4]?.split('.').some((part) => /^\d+$/.test(part) && part.length > 1 && part.startsWith('0'))) invalid('version');
  if (manifest.entry.client.split('/').some((segment) => reservedPathSegment.test(segment)
    || segment.endsWith('.'))) invalid('entry.client');
  if (manifest.handler !== undefined && (manifest.runtime === 'worker' || manifest.handler === manifest.entry.client
    || manifest.handler.split('/').some((segment) => reservedPathSegment.test(segment) || segment.endsWith('.')))) invalid('handler');
  const seen = new Set();
  for (const migration of manifest.migrations ?? []) {
    if (migration.to !== migration.from + 1 || seen.has(migration.from)) invalid('migrations');
    seen.add(migration.from);
    for (const operation of [...migration.operations, ...(migration.sceneOperations ?? [])]) {
      const keys = operation.op === 'rename' ? 'key,op,to' : operation.op === 'default' ? 'key,op,value' : 'key,op';
      if (Object.keys(operation).sort().join(',') !== keys) invalid('migrations');
      try { validatePluginStorageKey(operation.key); if (operation.op === 'rename') validatePluginStorageKey(operation.to); }
      catch { invalid('migrations'); }
    }
  }
  const required = new Set(manifest.permissions.required);
  if (manifest.surfaces?.length && (manifest.runtime === 'worker'
    || ![...required, ...manifest.permissions.optional].includes('ui.panel'))) invalid('surfaces');
  const connectorIds = new Set();
  for (const connector of manifest.connections ?? []) {
    if (connectorIds.has(connector.id)) invalid('connections');
    connectorIds.add(connector.id);
    if (connector.defaultUrl) {
      let url; try { url = new URL(connector.defaultUrl); } catch { invalid('connections'); }
      if (!['https:', ...(connector.localAllowed ? ['http:'] : [])].includes(url.protocol)
        || url.username || url.password || url.search || url.hash || /[\\%?#\s]/.test(connector.defaultUrl)
        || /(?:^|\/)\.{1,2}(?:\/|$)/.test(connector.defaultUrl.replace(/^https?:\/\/[^/]+/, ''))) invalid('connections');
    }
  }
  if (manifest.permissions.optional.some((capability) => required.has(capability))) invalid('permissions');
}

/**
 * Never imports plugin modules, mutates inputs, issues grants, or resolves filesystem paths.
 * This experimental format supports isolated client entries only. Trust and provenance belong to host.
 * @param {unknown} raw
 * @param {{ major: number, minor: number }} [hostApi] Host-supplied API version, not manifest data.
 * @returns {PluginManifest} A detached manifest with explicit empty optional permissions.
 */
export function validatePluginManifest(raw, hostApi = PLUGIN_API_VERSION) {
  const manifest = validateValue(raw, PLUGIN_MANIFEST_SCHEMA, 'manifest');
  manifest.permissions.optional ??= [];
  assertSemanticFields(manifest);
  assertPluginApiCompatible(manifest.api, hostApi);
  return manifest;
}

/** JSON parsing is bounded separately from the package installer's future asset/archive limits. */
export function parsePluginManifest(text, hostApi = PLUGIN_API_VERSION) {
  if (typeof text !== 'string' || text.length > PLUGIN_MANIFEST_MAX_BYTES
    || encoder.encode(text).byteLength > PLUGIN_MANIFEST_MAX_BYTES) invalid();
  let raw;
  try { raw = JSON.parse(text); } catch { invalid(); }
  return validatePluginManifest(raw, hostApi);
}
