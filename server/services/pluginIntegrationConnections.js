import { readApiHubStore, getOrderedCandidateKeys } from './apiHubStore.js';
import { OFFICIAL_BY_ID, resolveConnectionEndpointMode } from './apiHubProviders.js';
import { readRawSecretsServerOnly } from './secretsStore.js';
import { createComfyStore } from './comfyStore.js';
import { buildComfyGenerationSnapshot } from '../../src/core/comfyui/generation.js';
import { PluginIntegrationError } from '../../src/core/plugins/integrationContracts.js';
import { lookup } from 'node:dns/promises';
import { createPluginIntegrationTransport, validatePluginIntegrationDestination } from './pluginIntegrationTransport.js';
import { inspectComfyDependencies } from '../../src/core/comfyui/workflow.js';
import { PLUGIN_INTEGRATION_RESPONSE_MAX_BYTES } from '../../src/core/plugins/resourceLimits.js';

const denied = () => { throw new PluginIntegrationError('PLUGIN_INTEGRATION_DENIED'); };
const unavailable = () => { throw new PluginIntegrationError('PLUGIN_INTEGRATION_UNAVAILABLE'); };
const supportedHub = (connection) => connection && (connection.type === 'official_api'
  ? OFFICIAL_BY_ID.get(connection.officialProviderId)?.protocol === 'openai'
  : resolveConnectionEndpointMode(connection) === 'direct');

/** Trusted owner connection adapter, never given to a plugin. Uses existing configuration owners.
 * Deliberately supports direct OpenAI-compatible models reads only: no fallback, discovery or generation. */
export function createPluginIntegrationConnections({ runtime, readHub = readApiHubStore,
  readSecrets = readRawSecretsServerOnly, comfyStore = createComfyStore(), resolve = lookup, transport = createPluginIntegrationTransport() } = {}) {
  if (typeof runtime?.approveConnection !== 'function' || typeof runtime.revokeConnection !== 'function'
    || typeof readHub !== 'function' || typeof readSecrets !== 'function' || typeof comfyStore?.read !== 'function') {
    throw new TypeError('Invalid integration connection adapters.');
  }
  const adapter = Object.freeze({
    async list(operation) {
      if (operation === 'api-hub.models') return readHub().connections.filter(supportedHub).map((item) => ({ id: item.id, label: item.name || item.id }));
      if (operation === 'comfyui.status' || operation === 'comfyui.submit') {
        const config = await comfyStore.read();
        return config.enabled && (operation !== 'comfyui.submit' || config.useFunctionTool && config.imported)
          ? [{ id: 'configured-comfyui', label: 'Configured ComfyUI' }] : [];
      }
      return [];
    },
    async approve({ pluginId, version, operation, target, prompts }) {
      if (!(await adapter.list(operation)).some((item) => item.id === target)) denied();
      if (operation === 'api-hub.models') return adapter.approveApiHub({ pluginId, version, connectionId: target });
      const config = await comfyStore.read();
      const addresses = (await resolve(new URL(config.address).hostname.replace(/^\[|\]$/g, ''), { all: true })).map((item) => item.address);
      // Validate and pin the configured local destination before any discovery request.
      const reference = await adapter.approveComfy({ pluginId, version, addresses });
      if (operation !== 'comfyui.submit') return reference;
      runtime.revokeConnection(reference);
      const destination = config.address.replace(/\/$/, '') + '/object_info';
      validatePluginIntegrationDestination(destination, { local: true, addresses });
      const definitions = await transport.request({ destination, local: true, addresses, signal: AbortSignal.timeout(10_000), maxBytes: PLUGIN_INTEGRATION_RESPONSE_MAX_BYTES });
      if (JSON.stringify(await comfyStore.read()) !== JSON.stringify(config) || inspectComfyDependencies(config.imported, definitions).length) denied();
      return adapter.approveComfy({ pluginId, version, addresses, submit: true, definitions, prompts });
    },
    approveApiHub({ pluginId, version, connectionId } = {}) {
      const connection = readHub().connections.find((item) => item.id === connectionId);
      if (!supportedHub(connection)) denied();
      const endpoint = connection.baseUrl.replace(/\/$/, '') + '/models';
      let reference;
      const credentials = async () => {
        const current = readHub().connections.find((item) => item.id === connectionId);
        if (!current || current.baseUrl !== connection.baseUrl || current.type !== connection.type
          || current.officialProviderId !== connection.officialProviderId || !supportedHub(current)) {
          runtime.revokeConnection(reference); denied();
        }
        // Select one current key server-side; never reveal the key list or perform another provider pipeline.
        const selected = getOrderedCandidateKeys(current, readSecrets(), false)[0];
        if (current.keys?.length && !selected) unavailable();
        return selected ? { authorization: `Bearer ${selected.rawKey}` } : {};
      };
      reference = runtime.approveConnection({ pluginId, version, kind: 'api-hub', endpoint,
        operations: ['api-hub.models'], credentials });
      return reference;
    },
    async approveComfy({ pluginId, version, addresses, submit = false, definitions, prompts } = {}) {
      if (typeof submit !== 'boolean') denied();
      const config = await comfyStore.read();
      if (config.enabled !== true || submit && config.useFunctionTool !== true) denied();
      // Existing workflow validation/bindings remain authoritative. No caller workflow or arbitrary HTTP body.
      const workflow = submit ? buildComfyGenerationSnapshot(config.imported, definitions, config.workflowSettings, prompts) : undefined;
      const signature = JSON.stringify(config);
      let reference;
      const credentials = async () => {
        if (JSON.stringify(await comfyStore.read()) !== signature) { runtime.revokeConnection(reference); denied(); }
        return {};
      };
      reference = runtime.approveConnection({ pluginId, version, kind: 'comfyui', endpoint: config.address,
        operations: ['comfyui.status', ...(submit ? ['comfyui.submit'] : [])], local: true, addresses,
        credentials, ...(submit ? { workflow } : {}) });
      return reference;
    },
  });
  return adapter;
}
