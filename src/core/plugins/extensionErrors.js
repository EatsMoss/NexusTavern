const definitions = Object.freeze({
  PLUGIN_MESSAGE_RENDER_INVALID: [400, 'Supply bounded rich HTML, scoped CSS and valid message action data.'],
  PLUGIN_UI_SURFACE_INVALID: [400, 'Declare chat.modal and call openModal without arguments.'],
  PLUGIN_UI_SURFACE_BUSY: [409, 'Another plugin modal is open. Wait for the owner to close it.'],
  PLUGIN_STORAGE_REQUEST_INVALID: [400, 'Supply a valid storage key, bounded JSON value and expected revision.'],
  PLUGIN_STORAGE_CONFLICT: [409, 'Plugin data changed. Read it again before saving.'],
  PLUGIN_STORAGE_QUOTA: [413, 'The plugin storage quota is exhausted.'],
  PLUGIN_STORAGE_INVALID: [500, 'Stored plugin data is invalid. It was not replaced with empty data.'],
  PLUGIN_STORAGE_FAILED: [500, 'Plugin storage could not complete the operation.'],
  PLUGIN_EXTENSION_UNAVAILABLE: [503, 'This host does not provide the requested plugin capability.'],
  PLUGIN_THEME_INVALID: [500, 'The host theme snapshot is invalid.'],
  PLUGIN_DOCUMENT_OPT_IN_REQUIRED: [403, 'Document execution requires explicit host acceptance of its navigation and resource risks.'],
  PLUGIN_DOCUMENT_SOURCE_INVALID: [400, 'Supply bounded self-contained JavaScript and CSS for the document panel.'],
});

/** Fixed extension diagnostics; no raw provider, document or filesystem errors. */
export class PluginExtensionError extends Error {
  constructor(code) {
    if (!Object.hasOwn(definitions, code)) throw new TypeError('Invalid plugin extension diagnostic.');
    const [status, message] = definitions[code];
    super(message);
    this.name = 'PluginExtensionError'; this.code = code; this.status = status;
  }
  toJSON() { return { ok: false, code: this.code, error: this.message }; }
}
