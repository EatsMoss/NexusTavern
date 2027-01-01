import { buildComfyGenerationSnapshot } from './generation.js';
import { resolveComfySettings } from './fields.js';
import { inspectComfyDependencies, normalizeComfyAddress } from './workflow.js';

/** Configuration readiness is not proof of a model's function-calling support. */
export function describeComfyToolAvailability(config, connection = null) {
  if (config?.enabled !== true || config.useFunctionTool !== true || !config.imported?.prompt) return [];
  const settings = resolveComfySettings(config.imported, config.workflowSettings);
  if (!settings?.bindings?.positive) return [];
  if (!connection) return [{ name: 'generate_image', status: 'configured' }];
  try {
    if (normalizeComfyAddress(config.address) !== connection.address) return [];
    const definitions = connection.definitions || {};
    const snapshot = buildComfyGenerationSnapshot(config.imported, definitions, settings, { positive: 'Validation', negative: '' });
    if (inspectComfyDependencies({ prompt: snapshot }, definitions).some((issue) => ['node', 'option'].includes(issue.kind))) return [];
    return [{ name: 'generate_image', status: 'ready' }];
  } catch { return []; }
}