export const COMFY_PNG_LIMIT = 20 * 1024 * 1024;
export const COMFY_METADATA_LIMIT = 8 * 1024 * 1024;

export function normalizeComfyAddress(value) {
  let url;
  try { url = new URL(String(value).trim()); } catch { throw new Error('Enter a valid ComfyUI HTTP or HTTPS address.'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('Use an HTTP or HTTPS address without credentials, query parameters or a fragment.');
  }
  return url.href.replace(/\/+$/, '');
}

function isRecord(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

export function validateComfyWorkflow({ prompt = null, workflow = null } = {}) {
  if (!prompt && !workflow) throw new Error('This PNG has no ComfyUI prompt or workflow metadata. Use the original generated PNG.');
  if (prompt !== null) {
    if (!isRecord(prompt) || !Object.keys(prompt).length || Object.keys(prompt).length > 2000) throw new Error('Invalid executable ComfyUI graph.');
    for (const [id, node] of Object.entries(prompt)) {
      if (!id || id.length > 128 || !isRecord(node) || typeof node.class_type !== 'string' || !node.class_type || !isRecord(node.inputs)) throw new Error('Invalid ComfyUI node definition.');
      for (const value of Object.values(node.inputs)) {
        if (Array.isArray(value) && value.length === 2 && typeof value[0] === 'string' && Number.isInteger(value[1])) {
          if (!Object.hasOwn(prompt, value[0]) || value[1] < 0) throw new Error('The ComfyUI graph contains a broken node link.');
        }
      }
    }
  }
  if (workflow !== null && (!isRecord(workflow) || !Array.isArray(workflow.nodes) || workflow.nodes.length > 2000)) throw new Error('Invalid ComfyUI editor workflow.');
  return { prompt, workflow };
}

export function inspectComfyDependencies(imported, definitions) {
  const issues = [];
  if (!imported?.prompt) return [{ kind: 'execution', message: 'Only editor metadata is available. Executable graph conversion has not been verified.' }];
  for (const [nodeId, node] of Object.entries(imported.prompt)) {
    const schema = Object.hasOwn(definitions, node.class_type) ? definitions[node.class_type] : null;
    if (!schema) {
      issues.push({ kind: 'node', nodeId, message: `Missing node: ${node.class_type}` });
      continue;
    }
    const inputs = { ...schema.input?.required, ...schema.input?.optional };
    for (const [name, value] of Object.entries(node.inputs)) {
      const definition = inputs[name];
      const options = Array.isArray(definition?.[0]) ? definition[0] : definition?.[0] === 'COMBO' ? definition[1]?.options : null;
      if (options && !Array.isArray(value) && !options.includes(value)) {
        issues.push({ kind: 'option', nodeId, inputName: name, message: `${node.class_type} · ${name}: unavailable value "${String(value)}"` });
      }
      if (['image', 'mask', 'video', 'audio'].includes(name) && typeof value === 'string' && !options) {
        issues.push({ kind: 'asset', nodeId, inputName: name, message: `${node.class_type} · ${name}: external asset availability is not verified.` });
      }
    }
  }
  return issues;
}