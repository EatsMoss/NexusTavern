/**
 * Experimental trusted author contracts. JSDoc only, not a published runtime API or a sandbox.
 * Runtime validation and authority remain in manifest/context/events/commands/host; this file implements no operations.
 * @typedef {Object} PluginSelectedChat
 * @property {string} cardId Native selected identity, not a display name or a machine path.
 * @property {string} chatFile Native committed chat identity, not a caller-selectable target.
 * @property {boolean} loading Current owner status.
 * @property {boolean} isGenerating Current owner status.
 */

/**
 * Detached successful read; may become stale after delivery. No messages, credentials or mutation authority.
 * @typedef {Object} PluginSelectedChatSnapshot
 * @property {number} selectionRevision Nonnegative safe-integer admission epoch, not a message/content version.
 * @property {PluginSelectedChat|null} chat Null when no supported committed chat is selected.
 */

/** @typedef {() => void|Promise<void>} PluginCleanupCallback Owned cleanup; must settle within host limits. */
/** @typedef {() => void|Promise<void>} PluginSelectedChatListener Payload-free invalidation, not an initial notification. */

/**
 * No arguments, not even explicit undefined. Bound to the real instance/grant; never selects a target or grants itself access.
 * @typedef {Readonly<{ getSelectedChat: () => Promise<PluginSelectedChatSnapshot> }>} PluginReadContext
 */

/**
 * Exactly one listener argument. Returned cleanup is synchronous/idempotent; it does not await running callbacks.
 * @typedef {Readonly<{ subscribeSelectedChat: (listener: PluginSelectedChatListener) => (() => void) }>} PluginReadEvents
 */

/**
 * Exact caller request; target must still be selected at dispatch. Revision is an admission epoch, not a content version.
 * @typedef {{ target: { cardId: string, chatFile: string }, selectionRevision: number }} PluginStopGenerationRequest
 */

/**
 * Stop admission only; false means no matching local generation. Neither value acknowledges persistence or rollback.
 * @typedef {{ command: 'chat.generation.stop', target: { cardId: string, chatFile: string }, selectionRevision: number,
 *   origin: { type: 'plugin', pluginId: string, instanceId: string }, stopRequested: boolean }} PluginStopGenerationResult
 */

/** @typedef {Readonly<{ stopSelectedChatGeneration: (request: PluginStopGenerationRequest) => Promise<PluginStopGenerationResult> }>} PluginCommands */

/**
 * Frozen host-created trusted activation context; neither fixture/registry/grant authority nor transport authentication.
 * Revoke/stop invalidate bound operations; retained snapshots are not retracted, arbitrary code cannot be preempted.
 * @typedef {Readonly<{ pluginId: string, instanceId: string, signal: AbortSignal,
 *   onDispose: (callback: PluginCleanupCallback) => void, context: PluginReadContext, events: PluginReadEvents,
 *   commands: PluginCommands, text?:PluginTextPromptApi['text'], prompt?:PluginTextPromptApi['prompt'],
 *   tools?:PluginToolContributionApi, integrations?:PluginIntegrationApi }>} PluginActivationContext
 */

/**
 * Existing host adapter shape only. Activate resolves after initial work, not after the whole instance lifetime.
 * Deactivate receives the same context after cancellation; it cannot use it to start new host operations.
 * Long-lived work needs an owned disposer that explicitly drains it. This is not a manifest-entry export contract.
 * @typedef {{ activate: (context: PluginActivationContext) => void|Promise<void>,
 *   deactivate?: (context: PluginActivationContext) => void|Promise<void> }} TrustedPluginAdapter
 */

export {};

/**
 * PL5 opt-in trusted contribution context, not the isolated RPC PluginApi.
 * @typedef {'display'|'permanent'|'edit'|'prompt'} PluginTextStage
 * @typedef {{id:string, priority?:number, errorPolicy?:'skip'|'fail'}} PluginContributionOptions
 * @typedef {{target:{cardId:string,chatFile:string},model:{modelId:string,protocol:string},mode:'normal'|'swipe'|'continue',
 *   contextTokens:number,isUser:boolean,isStreaming:boolean,depth:number}} PluginContributionContext
 * @typedef {{content:string,role:'system'|'user'|'assistant',position:'before-history'|'after-history'|'depth',depth?:number,
 *   tokenBudget:number,models?:string[],modes?:string[],conflictKey?:string}} PluginPromptContribution
 * @typedef {{text:{register:(stage:PluginTextStage,options:PluginContributionOptions,
 *   handler:(input:{text:string,context:PluginContributionContext},options:{signal:AbortSignal})=>string|Promise<string>)=>(()=>void)},
 *   prompt:{register:(options:PluginContributionOptions,
 *   handler:(context:PluginContributionContext,options:{signal:AbortSignal})=>PluginPromptContribution|null|Promise<PluginPromptContribution|null>)=>(()=>void)}} PluginTextPromptApi
 * @typedef {{register:(options:PluginContributionOptions & {definition:{description:string,parameters:object}},
 *   handler:(input:object,options:{signal:AbortSignal})=>object|Promise<object>)=>(()=>void)}} PluginToolContributionApi
 */

/** PL6 server-host injected fixed operations only, never ordinary client or isolated RPC authority.
 * @typedef {{execute:(request:{connection:string,operation:'service.health'|'api-hub.models'|'comfyui.status'|'comfyui.submit',
 *   requestId:string})=>Promise<object>,cancel:(requestId:string)=>void}} PluginIntegrationApi
 */
