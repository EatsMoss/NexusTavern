import { normalizeComfyAddress, inspectComfyDependencies } from '../../src/core/comfyui/workflow.js';
import { createComfyTransport } from './comfyTransport.js';

export async function connectComfy(address, imported = null, fetchImpl = fetch) {
  const base = normalizeComfyAddress(address);
  const transport = createComfyTransport(base, { fetchImpl });
  const [stats, definitions] = await Promise.all([
    transport.request('system_stats'),
    transport.request('object_info'),
  ]);
  if (!stats?.system || !definitions || Array.isArray(definitions) || typeof definitions !== 'object' || !Object.keys(definitions).length) throw new Error('The address does not expose a valid ComfyUI API.');
  return {
    address: base,
    version: String(stats.system.comfyui_version || 'Unknown'),
    nodeDefinitionCount: Object.keys(definitions).length,
    checkedAt: new Date().toISOString(),
    issues: imported ? inspectComfyDependencies(imported, definitions) : [],
    definitions: Object.fromEntries([...new Set(Object.values(imported?.prompt || {}).map((node) => node.class_type))]
      .filter((type) => Object.hasOwn(definitions, type)).map((type) => [type, definitions[type]])),
  };
}