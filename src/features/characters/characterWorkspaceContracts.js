/**
 * Sole owner of library selection and editable/clean card baselines. Portrait and
 * binding scenarios update this owner rather than maintain independent drafts.
 * @typedef {ReturnType<import('./useCharacterSessionState.js').useCharacterSessionState>} CharacterSessionState
 */

/**
 * @typedef {Object} CharacterBindingContext
 * @property {CharacterSessionState} sessionState
 * @property {ReturnType<import('./useCharacterLibrary.js').useCharacterLibrary>} library
 */

/**
 * @typedef {Object} CharacterWorkspacePorts
 * @property {boolean} isMobile
 * @property {boolean} sheetExpanded
 * @property {{current:import('@core/contracts/workspaceData.js').WorkspaceGuardBridge}} workspaceGuardBridgeRef
 * @property {function(function():void,Object=):void} runWithWorkspaceUnsavedGuard
 * @property {function(Object):void} pushToast
 * @property {function(Array<Object>):string} consumeRestoredCardAvatar
 * @property {function(string,string):void} recordSessionPointer
 */

export {};