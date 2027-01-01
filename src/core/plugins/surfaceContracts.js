/** Fixed document locations; declarations never enable execution or issue grants. */
export const PLUGIN_DOCUMENT_SURFACES = Object.freeze([
  'settings', 'chat.sidebar', 'chat.drawer', 'chat.composer.bar', 'chat.header.hud', 'chat.modal', 'chat.overlay',
]);

export function pluginDocumentSurfaces(manifest) {
  return manifest.surfaces?.length ? [...manifest.surfaces] : ['settings'];
}