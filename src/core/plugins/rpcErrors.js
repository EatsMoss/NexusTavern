import { errorPayload } from '../api/apiErrors.js';

const definitions = {
  PLUGIN_RPC_MESSAGE_INVALID: [400, 'Invalid plugin RPC message.'],
  PLUGIN_RPC_SIZE_INVALID: [413, 'Plugin RPC message exceeds the wire limit.'],
  PLUGIN_RPC_CHANNEL_INVALID: [409, 'The plugin RPC channel is not current.'],
  PLUGIN_RPC_REPLAY: [409, 'Plugin RPC request IDs must be strictly sequential.'],
  PLUGIN_RPC_METHOD_INVALID: [400, 'The plugin RPC method or parameters are not supported.'],
  PLUGIN_RPC_LIMIT: [413, 'The plugin RPC resource budget is exhausted.'],
  PLUGIN_RPC_FAILED: [500, 'Plugin RPC operation failed.'],
  PLUGIN_RPC_CLOSED: [409, 'The plugin RPC channel is closed.'],
  PLUGIN_SANDBOX_UNAVAILABLE: [503, 'The isolated plugin runtime is unavailable.'],
  PLUGIN_SANDBOX_FAILED: [500, 'The isolated plugin runtime failed and was stopped.'],
  PLUGIN_SANDBOX_TIMEOUT: [504, 'The isolated plugin runtime did not respond and was stopped.'],
  PLUGIN_SANDBOX_SOURCE_INVALID: [400, 'Supply a bounded self-contained ESM client source.'],
  PLUGIN_SAFE_MODE: [403, 'Plugin execution is disabled by host safe mode.'],
};

export class PluginRpcError extends Error {
  constructor(code) {
    const definition = Object.hasOwn(definitions, code) ? definitions[code] : null;
    if (!definition) throw new TypeError('Invalid plugin RPC diagnostic.');
    super(definition[1]);
    this.name = 'PluginRpcError'; this.code = code; this.status = definition[0];
  }
  toJSON() { return errorPayload(this.status, { code: this.code, error: this.message }); }
}
