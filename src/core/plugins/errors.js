import { errorPayload } from '../api/apiErrors.js';

const definitions = {
  PLUGIN_MANIFEST_INVALID: [400, 'Invalid plugin manifest. Check the indicated field against the manifest schema.'],
  PLUGIN_MANIFEST_VERSION_UNSUPPORTED: [400, 'Unsupported plugin manifest version. Use the supported manifest format.'],
  PLUGIN_API_INCOMPATIBLE: [409, 'Incompatible Plugin API. Use a supported API major version and minimum minor version.'],
};
const fields = new Set(['manifest', 'manifestVersion', 'id', 'name', 'version', 'description',
  'author', 'license', 'api', 'api.major', 'api.minMinor', 'entry', 'entry.client',
  'permissions', 'permissions.required', 'permissions.optional', 'hostApi', 'runtime', 'handler', 'dataVersion',
  'migrations', 'migrations.from', 'migrations.to', 'migrations.operations', 'migrations.sceneOperations',
  'migrations.operations.op', 'migrations.operations.key', 'migrations.operations.to', 'migrations.operations.value',
  'migrations.sceneOperations.op', 'migrations.sceneOperations.key', 'migrations.sceneOperations.to', 'migrations.sceneOperations.value',
  'surfaces', 'connections', 'connections.id', 'connections.label', 'connections.defaultUrl', 'connections.requiresSecret', 'connections.localAllowed']);

/** Contract diagnostics never interpolate untrusted manifest values or property names. */
export class PluginContractError extends Error {
  constructor(code, field = 'manifest') {
    const definition = Object.hasOwn(definitions, code) ? definitions[code] : null;
    if (!definition || !fields.has(field)) throw new TypeError('Invalid plugin contract diagnostic.');
    super(definition[1]);
    this.name = 'PluginContractError';
    this.code = code;
    this.status = definition[0];
    this.field = field;
  }

  toJSON() {
    return { ...errorPayload(this.status, { code: this.code, error: this.message }), field: this.field };
  }
}

const runtimeDefinitions = {
  PLUGIN_ALREADY_REGISTERED: [409, 'A plugin with this ID is already registered.'],
  PLUGIN_NOT_FOUND: [404, 'The plugin is not registered.'],
  PLUGIN_BUSY: [409, 'The plugin is stopping. Wait for the current operation to finish.'],
  PLUGIN_REGISTRY_CLOSED: [503, 'The plugin registry is shutting down.'],
  PLUGIN_ADAPTER_INVALID: [400, 'Invalid host lifecycle adapter. Supply an activate function and an optional deactivate function.'],
  PLUGIN_REGISTRY_LIMIT: [413, 'The plugin registry has reached its registration limit.'],
  PLUGIN_DISPOSER_INVALID: [400, 'Invalid plugin cleanup callback. Supply a function.'],
  PLUGIN_RESOURCE_LIMIT: [413, 'The plugin instance has reached its cleanup registration limit.'],
  PLUGIN_INSTANCE_INACTIVE: [409, 'The plugin instance has already finished cleanup. Do not create new resources after cancellation.'],
  PLUGIN_ACTIVATION_FAILED: [500, 'Plugin activation failed. Its registered resources are being cleaned up.'],
  PLUGIN_ACTIVATION_TIMEOUT: [504, 'Plugin activation timed out. Recovery is required before another instance can start.'],
  PLUGIN_OPERATION_CANCELLED: [409, 'Plugin activation was cancelled. Wait for cleanup before retrying.'],
  PLUGIN_CLEANUP_FAILED: [500, 'Plugin cleanup failed. Recovery is required before another instance can start.'],
  PLUGIN_CLEANUP_TIMEOUT: [504, 'Plugin cleanup timed out. Recovery is required before another instance can start.'],
  PLUGIN_RECOVERY_REQUIRED: [409, 'The previous plugin instance could not be safely stopped. Restart the host before retrying.'],
};
const operations = new Set(['register', 'enable', 'disable', 'unregister', 'shutdown', 'activate', 'cleanup']);

/** Adapter failures are replaced with fixed diagnostics, never serialized as raw exceptions. */
export class PluginRuntimeError extends Error {
  constructor(code, operation) {
    const definition = Object.hasOwn(runtimeDefinitions, code) ? runtimeDefinitions[code] : null;
    if (!definition || !operations.has(operation)) throw new TypeError('Invalid plugin runtime diagnostic.');
    super(definition[1]);
    this.name = 'PluginRuntimeError';
    this.code = code;
    this.status = definition[0];
    this.operation = operation;
  }

  toJSON() {
    return { ...errorPayload(this.status, { code: this.code, error: this.message }), operation: this.operation };
  }
}

const accessDefinitions = {
  PLUGIN_ACCESS_CLOSED: [503, 'Plugin access is closed. No new host operations are admitted.'],
  PLUGIN_ACCESS_PLUGIN_NOT_FOUND: [404, 'The plugin is not registered with this host.'],
  PLUGIN_ACCESS_INSTANCE_INVALID: [409, 'The plugin instance is not current or has already stopped.'],
  PLUGIN_GRANTS_INVALID: [400, 'Invalid plugin grants. Grant only unique capabilities requested by this registration.'],
  PLUGIN_PERMISSION_DENIED: [403, 'This plugin instance does not have the required permission.'],
  PLUGIN_PERMISSION_REVOKED: [403, 'Plugin permissions changed during the operation. Request the data again if permitted.'],
  PLUGIN_REQUEST_LIMIT: [413, 'The plugin host has reached its pending operation limit.'],
  PLUGIN_SUBSCRIPTION_LIMIT: [413, 'The plugin host has reached its active subscription limit.'],
  PLUGIN_EVENT_LISTENER_INVALID: [400, 'Supply one listener function for selected chat context invalidations.'],
  PLUGIN_EVENTS_UNAVAILABLE: [503, 'The selected chat owner does not provide context invalidations.'],
  PLUGIN_EVENT_SOURCE_INVALID: [500, 'The host supplied an invalid selected chat invalidation source.'],
  PLUGIN_EVENT_SOURCE_CLOSED: [503, 'The selected chat invalidation source is closed.'],
  PLUGIN_CONTEXT_REQUEST_INVALID: [400, 'The selected chat operation does not accept arguments or a caller-supplied target.'],
  PLUGIN_CONTEXT_INVALID: [500, 'The host supplied an invalid selected chat context.'],
  PLUGIN_CONTEXT_FAILED: [500, 'The selected chat status operation failed. No context data was returned.'],
  PLUGIN_CONTEXT_STALE: [409, 'The selected chat changed during the operation. Request the current context again.'],
  PLUGIN_CONTEXT_TIMEOUT: [504, 'The selected chat status operation timed out.'],
  PLUGIN_CONTEXT_CANCELLED: [409, 'The selected chat status operation was cancelled.'],
  PLUGIN_COMMAND_REQUEST_INVALID: [400, 'Supply exactly a selected chat target and its selection revision.'],
  PLUGIN_COMMAND_UNAVAILABLE: [503, 'The selected chat owner does not provide this command.'],
  PLUGIN_COMMAND_TARGET_UNAVAILABLE: [409, 'The selected chat is unavailable or loading. Read its current context again.'],
  PLUGIN_COMMAND_FAILED: [500, 'The selected chat command failed. A stop request is not a persistence acknowledgement.'],
  PLUGIN_COMMAND_CANCELLED: [409, 'The selected chat command was cancelled before dispatch.'],
};
const accessOperations = new Set(['history.read', 'context.card.read', 'context.persona.read', 'context.lore.read', 'events.chat.read', 'messages.selected.read', 'generation.request', 'generation.automatic', 'grants', 'bind', 'enable', 'context.chat.read', 'events.chat.subscribe', 'commands.chat.generation.stop',
  'messages.send.intercept', 'storage.read', 'storage.write', 'ui.panel', 'text.display', 'text.permanent', 'prompt.contribute', 'tools.execute',
  'integrations.external.read', 'integrations.local.read', 'integrations.local.submit', 'connections.endpoint.invoke', 'network.configured']);

/** Access failures expose only fixed messages and an allowlisted operation, never host data or caller inputs. */
export class PluginAccessError extends Error {
  constructor(code, operation) {
    const definition = Object.hasOwn(accessDefinitions, code) ? accessDefinitions[code] : null;
    if (!definition || !accessOperations.has(operation)) throw new TypeError('Invalid plugin access diagnostic.');
    super(definition[1]);
    this.name = 'PluginAccessError';
    this.code = code;
    this.status = definition[0];
    this.operation = operation;
  }

  toJSON() {
    return { ...errorPayload(this.status, { code: this.code, error: this.message }), operation: this.operation };
  }
}
