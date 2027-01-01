const capabilities = Object.freeze([
  Object.freeze({ id: 'context.chat.read', scope: 'selected-chat',
    description: 'Read the selected chat identity and status, not its messages or full history.' }),
  Object.freeze({ id: 'storage.read', scope: 'plugin',
    description: 'Read data from the plugin-owned storage namespace.' }),
  Object.freeze({ id: 'storage.write', scope: 'plugin',
    description: 'Write data to the plugin-owned storage namespace.' }),
  Object.freeze({ id: 'ui.panel', scope: 'plugin',
    description: 'Contribute a plugin-owned panel through an approved host UI slot.' }),
  Object.freeze({ id: 'commands.chat.generation.stop', scope: 'selected-chat',
    description: 'Request stopping generation through the selected chat owner, not writing its history.' }),
  Object.freeze({ id: 'text.display', scope: 'selected-chat',
    description: 'Transform displayed text only; never save it to history.' }),
  Object.freeze({ id: 'text.permanent', scope: 'selected-chat',
    description: 'Transform text at the existing mutation owner, including explicit edits.' }),
  Object.freeze({ id: 'prompt.contribute', scope: 'generation',
    description: 'Prepare bounded provider-neutral prompt text, without provider secrets.' }),
  Object.freeze({ id: 'tools.execute', scope: 'generation',
    description: 'Advertise and execute namespaced AI tools through the existing tool pipeline.' }),
  Object.freeze({ id: 'integrations.external.read', scope: 'approved-connection',
    description: 'Read a fixed external service operation through a server-owned connection.' }),
  Object.freeze({ id: 'integrations.local.read', scope: 'approved-connection',
    description: 'Read ComfyUI status at an exactly approved local endpoint.' }),
  Object.freeze({ id: 'integrations.local.submit', scope: 'approved-connection',
    description: 'Submit an owner-configured ComfyUI workflow after approval of the exact side effect.' }),
  Object.freeze({ id: 'messages.selected.read', scope: 'selected-message', description: 'Read only a message explicitly selected through a plugin action; never the full history.' }),
  Object.freeze({ id: 'generation.request', scope: 'approved-provider', description: 'Request independent API Hub generation after reviewing the exact data and destination.' }),
  Object.freeze({ id: 'generation.automatic', scope: 'approved-provider', description: 'Allow automatic independent calls only for separately owner-approved profiles and budgets.' }),
  Object.freeze({ id: 'history.read', scope: 'selected-chat', description: 'Read bounded pages of persisted selected-chat messages with IDs and revisions.' }),
  Object.freeze({ id: 'history.write', scope: 'selected-chat', description: 'Propose a revision-bound history edit for explicit owner review, with conflict-safe undo.' }),
  Object.freeze({ id: 'context.card.read', scope: 'selected-chat', description: 'Read the selected character text fields, separately from history.' }),
  Object.freeze({ id: 'context.persona.read', scope: 'selected-chat', description: 'Read the selected chat persona text, separately from history.' }),
  Object.freeze({ id: 'events.chat.read', scope: 'selected-chat', description: 'Read bounded post-save selected-chat events without message content.' }),
  Object.freeze({ id: 'context.lore.read', scope: 'selected-chat', description: 'Read activated selected-chat lore entries through the application scanner.' }),
  Object.freeze({ id: 'messages.send.intercept', scope: 'selected-chat',
    description: 'Read, transform or cancel composer input before the owner saves and sends it.' }),
  Object.freeze({ id: 'connections.endpoint.invoke', scope: 'approved-connection', description: 'Invoke an API Hub endpoint after owner review of the exact request; credentials stay on the server.' }),
  Object.freeze({ id: 'network.configured', scope: 'approved-connection', description: 'Invoke a plugin-declared owner-configured connector after exact request review.' }),
]);

export const PLUGIN_CAPABILITY_IDS = Object.freeze(capabilities.map(({ id }) => id));

/** Declarations are experimental requests, never evidence of a grant or implemented host operation. */
export function getPluginCapabilityCatalog() {
  return capabilities.map((capability) => ({ ...capability, status: 'experimental' }));
}
