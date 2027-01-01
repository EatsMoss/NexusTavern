/**
 * The session hook is the only owner of committed messages, chat identity,
 * metadata, loading, and request admission. Scenario hooks receive this object
 * explicitly and must not create a second copy of messages or selection.
 * Host-only context projection uses this owner's existing session/admission refs;
 * it never makes a second selection store or exposes this state to plugins.
 * @typedef {ReturnType<import('./useChatSessionState.js').useChatSessionState>} ChatSessionState
 */

/**
 * Application-supplied ports. Other presentation setters are forwarded explicitly
 * by the coordinator; no scenario imports another feature or the app layer.
 * @typedef {Object} ChatWorkspacePorts
 * @property {string} selectedCardId
 * @property {{current: string}} selectedCardIdRef
 * @property {boolean} hasActiveCharacter
 * @property {import('@core/contracts/workspaceData.js').CharacterCard} activeCharacter
 * @property {import('@core/contracts/workspaceData.js').CharacterCard|null} activeCardFull
 * @property {Array<Object>} cards
 * @property {Array<Object>} groups
 * @property {function(Object):void} commitLoadedActiveCard
 * @property {function(string,Object):void} patchCardChatSummary
 * @property {function(function():void,Object=):void} runWithWorkspaceUnsavedGuard
 * @property {function():void} scrollToChatBottom
 * @property {function(Object):void} pushToast
 * @property {function(Object):Promise<Object>} beforeSend Owner-only input interception port; never the plugin host.
 */

/**
 * @typedef {Object} ChatMutationContext
 * @property {ChatSessionState} sessionState
 * @property {ReturnType<import('./useChatWindow.js').useChatWindow>} window
 * @property {ReturnType<import('./useChatGeneration.js').useChatGeneration>} generation
 * @property {string} selectedCardId
 * @property {{current:string}} selectedCardIdRef
 * @property {function(Object):void} pushToast
 * @property {function(Object):void} syncSessionPersona
 * @property {Array<Object>} groups
 * @property {import('@core/contracts/workspaceData.js').CharacterCard|null} activeCardFull
 */

export {};
