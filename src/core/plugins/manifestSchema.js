import { PLUGIN_CAPABILITY_IDS } from './capabilities.js';

export const PLUGIN_MANIFEST_VERSION = 1;
export const PLUGIN_MANIFEST_MAX_BYTES = 64 * 1024;

const permissionList = { type: 'array', maxItems: PLUGIN_CAPABILITY_IDS.length,
  uniqueItems: true, items: { type: 'string', enum: PLUGIN_CAPABILITY_IDS } };

/** Shared schema for runtime checks and author tooling; semantic checks live in manifest.js. */
const schema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  title: 'Experimental NexusTavern plugin manifest v1',
  type: 'object',
  additionalProperties: false,
  required: ['manifestVersion', 'id', 'name', 'version', 'api', 'entry', 'permissions'],
  properties: {
    manifestVersion: { type: 'integer', const: PLUGIN_MANIFEST_VERSION },
    id: { type: 'string', minLength: 3, maxLength: 128,
      pattern: '^[a-z][a-z0-9]*(?:-[a-z0-9]+)*(?:\\.[a-z][a-z0-9]*(?:-[a-z0-9]+)*)+$' },
    name: { type: 'string', minLength: 1, maxLength: 120, pattern: '\\S' },
    version: { type: 'string', minLength: 5, maxLength: 128,
      pattern: '^(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)(?:-([0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*))?(?:\\+([0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*))?$' },
    description: { type: 'string', minLength: 1, maxLength: 1024, pattern: '\\S' },
    author: { type: 'string', minLength: 1, maxLength: 120, pattern: '\\S' },
    license: { type: 'string', minLength: 1, maxLength: 120, pattern: '\\S' },
    api: { type: 'object', additionalProperties: false, required: ['major', 'minMinor'],
      properties: {
        major: { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER },
        minMinor: { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER },
      } },
    entry: { type: 'object', additionalProperties: false, required: ['client'],
      properties: { client: { type: 'string', minLength: 3, maxLength: 240,
        pattern: '^[A-Za-z0-9][A-Za-z0-9._-]*(?:/[A-Za-z0-9][A-Za-z0-9._-]*)*\\.m?js$' } } },
    permissions: { type: 'object', additionalProperties: false, required: ['required'],
      properties: { required: permissionList, optional: permissionList } },
  },
};

function freezeSchema(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(freezeSchema);
    Object.freeze(value);
  }
  return value;
}

export const PLUGIN_MANIFEST_SCHEMA = freezeSchema(schema);

/** Tooling receives a detached JSON Schema, never mutable validation rules. */
export function getPluginManifestSchema() {
  return structuredClone(PLUGIN_MANIFEST_SCHEMA);
}
