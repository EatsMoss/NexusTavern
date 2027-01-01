import { PLUGIN_CAPABILITY_IDS } from './capabilities.js';
import { PLUGIN_DOCUMENT_SURFACES } from './surfaceContracts.js';

export const PLUGIN_MANIFEST_VERSION = 1;
export const PLUGIN_MANIFEST_MAX_BYTES = 64 * 1024;

const permissionList = { type: 'array', maxItems: PLUGIN_CAPABILITY_IDS.length,
  uniqueItems: true, items: { type: 'string', enum: PLUGIN_CAPABILITY_IDS } };
const entryPath = { type: 'string', minLength: 3, maxLength: 240,
  pattern: '^[A-Za-z0-9][A-Za-z0-9._-]*(?:/[A-Za-z0-9][A-Za-z0-9._-]*)*\\.m?js$' };
const migrationOperation = { type: 'object', additionalProperties: false, required: ['op', 'key'], properties: {
  op: { type: 'string', enum: ['rename', 'default', 'remove'] },
  key: { type: 'string', minLength: 1, maxLength: 80 },
  to: { type: 'string', minLength: 1, maxLength: 80 }, value: {},
} };
const migrationOperations = { type: 'array', maxItems: 32, items: migrationOperation };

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
    runtime: { type: 'string', enum: ['worker', 'document'] },
    handler: entryPath,
    dataVersion: { type: 'integer', minimum: 1, maximum: 1000 },
    migrations: { type: 'array', maxItems: 32, items: { type: 'object', additionalProperties: false,
      required: ['from', 'to', 'operations'], properties: {
        from: { type: 'integer', minimum: 1, maximum: 999 }, to: { type: 'integer', minimum: 2, maximum: 1000 },
        operations: migrationOperations, sceneOperations: migrationOperations,
      } } },
    // Locations and connector defaults are declarations, never execution approvals.
    surfaces: { type: 'array', maxItems: PLUGIN_DOCUMENT_SURFACES.length, uniqueItems: true,
      items: { type: 'string', enum: PLUGIN_DOCUMENT_SURFACES } },
    connections: { type: 'array', maxItems: 16, items: { type: 'object', additionalProperties: false,
      required: ['id', 'label', 'defaultUrl', 'requiresSecret', 'localAllowed'], properties: {
        id: { type: 'string', minLength: 1, maxLength: 64, pattern: '^[a-z][a-z0-9-]*$' },
        label: { type: 'string', minLength: 1, maxLength: 120, pattern: '\\S' },
        defaultUrl: { type: 'string', maxLength: 2048 }, requiresSecret: { type: 'boolean' }, localAllowed: { type: 'boolean' },
      } } },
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
