import { getPluginCapabilityCatalog } from '../../../src/core/plugins/capabilities.js';

/** Local authoring diagnostics only; do not reuse for application HTTP error responses. */
export function pluginAuthorDiagnostic(error, manifest) {
  const result = { ok: false, code: error.code ?? 'PLUGIN_DEV_FAILED', file: 'manifest.json',
    field: error.field ?? null, error: error.message, hint: 'Check the SDK manifest schema and authoring guide.' };
  if (error.field?.startsWith('permissions.')) {
    const values = manifest?.permissions?.[error.field.split('.')[1]];
    const catalog = getPluginCapabilityCatalog().map((entry) => entry.id);
    const index = Array.isArray(values) ? values.findIndex((value) => !catalog.includes(value)) : -1;
    if (index >= 0) {
      result.field = `${error.field}[${index}]`;
      result.error = `Unknown capability ${JSON.stringify(values[index])}.`;
      result.hint = values[index] === 'chat.read' ? 'Use history.read for messages or context.chat.read for selected chat identity.'
        : `Use a supported capability: ${catalog.join(', ')}.`;
    }
  }
  if (error.code === 'UNRESOLVED_IMPORT' || /(?:failed to resolve import|Could not resolve)/i.test(error.message ?? '')) {
    result.code = 'PLUGIN_IMPORT_UNRESOLVED';
    result.file = error.importer ?? error.id ?? error.loc?.file ?? 'src/index.jsx';
    result.import = error.exporter ?? error.source ?? error.message?.match(/(?:resolve import|Could not resolve)\s+["']([^"']+)["']/i)?.[1] ?? null;
    result.field = null;
    result.hint = 'Correct the import path or install the dependency in this project; bundle all dependencies with Vite (no external imports).';
  } else if (error.loc) {
    result.file = error.loc.file ?? error.id ?? 'src/index.jsx';
    result.line = error.loc.line; result.column = error.loc.column;
    result.hint = 'Fix the syntax at this location, then rebuild both entries.';
  }
  return result;
}