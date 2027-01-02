export interface PluginManifest {
  manifestVersion: 1; id: string; name: string; version: string;
  description?: string; author?: string; license?: string;
  api: { major: number; minMinor: number }; entry: { client: string };
  permissions: { required: Capability[]; optional?: Capability[] };
  runtime?: 'worker' | 'document'; handler?: string; dataVersion?: number;
  migrations?: PluginPackageDescriptor['migrations'];
  /** Document locations; non-settings locations require an independent handler. */
  surfaces?: PluginDocumentSurface[]; connections?: PluginConnectorDeclaration[];
}
export type PluginDocumentSurface = 'settings' | 'chat.sidebar' | 'chat.drawer' | 'chat.composer.bar' | 'chat.header.hud' | 'chat.modal' | 'chat.overlay';
export interface PluginConnectorDeclaration { id: string; label: string; defaultUrl: string; requiresSecret: boolean; localAllowed: boolean }
export interface PluginEndpointRequest {
  requestId: string; method: 'GET' | 'POST' | 'PUT' | 'DELETE'; path: string;
  query?: Record<string, string | number | boolean>; headers?: Record<string, string>;
  /** Uint8Array is automatically encoded as base64 before RPC (maximum 6 MiB decoded). */
  body?: Json | string | Uint8Array; bodyType?: 'json' | 'text' | 'base64'; responseType: 'json' | 'text' | 'bytes' | 'sse';
}
export interface PluginEndpointResponse { status: number; contentType: string; responseType: 'json' | 'text' | 'bytes' | 'sse';
  /** bytes is base64; SSE is raw UTF-8 text, not parsed events. */ data: Json | string }
export interface PluginEndpointOptions { signal?: AbortSignal; onChunk?: (text: string) => void | Promise<void> }
export interface PluginPackageDescriptor {
  packageVersion: 1; runtime: 'worker' | 'document'; dataVersion: number;
  /** Optional independent worker ESM entry; document packages only, maximum 32 MiB. */
  handler?: string;
  migrations?: { from: number; to: number; operations: PluginDataMigrationOperation[];
    /** Applied independently to every saved scene, atomically with the package update. */
    sceneOperations?: PluginDataMigrationOperation[] }[];
}
export type PluginDataMigrationOperation = { op: 'rename'; key: string; to: string }
  | { op: 'remove'; key: string } | { op: 'default'; key: string; value: Json };
export type Capability = 'messages.send.intercept' | 'context.chat.read' | 'commands.chat.generation.stop' | 'ui.panel' | 'storage.read' | 'storage.write'
  | 'history.read' | 'history.write' | 'context.card.read' | 'context.persona.read' | 'context.lore.read' | 'events.chat.read'
  | 'messages.selected.read' | 'generation.request' | 'generation.automatic'
  | 'text.display' | 'text.permanent' | 'prompt.contribute' | 'tools.execute'
  | 'integrations.external.read' | 'integrations.local.read' | 'integrations.local.submit' | 'connections.endpoint.invoke' | 'network.configured';
export interface SelectedChat { cardId: string; chatFile: string; loading: boolean; isGenerating: boolean }
export interface SelectedChatSnapshot { selectionRevision: number; chat: SelectedChat | null }
export interface StopRequest { target: { cardId: string; chatFile: string }; selectionRevision: number }
export interface StopResult extends StopRequest { command: 'chat.generation.stop'; stopRequested: boolean; origin: { type: 'plugin'; pluginId: string; instanceId: string } }
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export interface StorageSnapshot { revision: number; value: Json }
/** May run again on CAS conflict: keep this callback free of external side effects.
 * Return undefined to leave storage unchanged. */
export type PluginStorageUpdater = (value: Json) => Json | undefined | Promise<Json | undefined>;
export interface PluginStorageChange { scope: 'global' | 'scene'; key: string | null; revision: number;
  target?: { cardId: string; chatFile: string } }
export interface PluginTheme { mode: 'light' | 'dark'; reducedMotion: boolean; tokens: Record<string, string> }
export interface PluginGenerationTarget {
  connectionId: string; connectionName: string; protocol: string;
  modelId: string; modelName: string; isCurrent: boolean;
}
export interface PluginModelSelection { connectionId: string; modelId: string }
export interface PluginApi {
  connections: { listTargets(): Promise<{ connectionId: string; label: string }[]>;
    request(options: PluginEndpointRequest & { connectionId: string }, runtime?: PluginEndpointOptions): Promise<PluginEndpointResponse>;
    cancel(id: string): Promise<null> };
  http: { listTargets(): Promise<{ connectorId: string; label: string }[]>;
    request(options: PluginEndpointRequest & { connectorId: string }, runtime?: PluginEndpointOptions): Promise<PluginEndpointResponse>;
    cancel(id: string): Promise<null> };
  /** Fixed server operations, no minute throttling; upstream JSON safeguard is 32 MiB, selected result fields only.
   * Owner chooses the connection and confirms each request in host UI. */
  integrations: { start(options: { operation: PluginIntegrationOperation; requestId: string }): Promise<string>;
    poll(id: string): Promise<{ id: string; status: 'awaiting-consent' | 'approving' | 'running' | 'completed' | 'failed' | 'cancelled'; result?: Json | null; code?: string | null }>;
    cancel(id: string): Promise<null> };
  /** Static contributions follow the selected chat; strictRevision requires an exact history revision. */
  prompt: { register(options: { id: string; priority?: number; strictRevision?: boolean }, value: PositionedPluginPromptContribution, revision?: string): Promise<() => Promise<void>>;
    registerDynamic(options: PluginContributionOptions, handler: (context: PluginDynamicPromptContext, request: PluginContributionRequest)
      => PositionedPluginPromptContribution | null | Promise<PositionedPluginPromptContribution | null>): Promise<() => Promise<void>> };
  tools: { register(options: PluginToolOptions & { resultSchema: PluginToolObjectSchema }, handler: (args: Record<string, Json>, request: { callId: string; signal: AbortSignal }) => Record<string, Json> | Promise<Record<string, Json>>): Promise<() => Promise<void>> };
  /** Pages: 1–500 full messages, 8 MiB response safeguard; revisions remain mandatory for consistent pagination. */
  history: { page(options: { limit: number; before?: number; revision?: string }): Promise<PluginHistoryPage>;
    context(options: PluginContextSelection): Promise<{ revision: string; contextRevision: string; messages: { role: 'system' | 'user' | 'assistant'; content: string }[] }>;
    propose(options: { messageId: string; revision: string; text: string }): Promise<{ revision: string } | { draft: true }>;
    claimEvent(id: string, epoch: string): Promise<{ claimed: boolean; status: string }>;
    card(): Promise<{ revision: string; card: Record<string, string> | null }>;
    persona(): Promise<{ revision: string; persona: { name: string; description: string } | null }>;
    lore(): Promise<{ revision: string; entries: { uid: number; book: string; source: string; title: string; content: string; tokens: number; position: number; depth: number }[]; tokens: number }>;
    events(after: number, epoch?: string): Promise<{ revision: string; epoch: string | null; events: PluginChatEvent[]; gap: boolean }>;
    sceneRead(key: string): Promise<StorageSnapshot>; sceneWrite(key: string, value: Json, revision: number): Promise<StorageSnapshot>;
    /** Reads fresh state and retries CAS conflicts up to four times; selected-chat storage. */
    sceneUpdate(key: string, updater: PluginStorageUpdater): Promise<StorageSnapshot>;
    sceneExport(before?: number): Promise<{ revision: number; values: Record<string, Json>; before: number | null }>;
    sceneRestore(values: Record<string, Json>, revision: number): Promise<StorageSnapshot>;
    sceneDelete(key: string, revision: number): Promise<StorageSnapshot>; sceneClear(revision: number): Promise<StorageSnapshot>;
    sceneMigrate(operations: { from: string; to: string }[], revision: number): Promise<StorageSnapshot>;
    countTokens(text: string): Promise<{ tokens: number; estimated: true }> };
  messageActions: { register(options: { id: string; label: string }, handler: (message: PluginSelectedMessage,
    invocation: { id: string; signal: AbortSignal }) => string | Promise<string>): Promise<() => Promise<void>> };
  /** No minute/hour usage quota; four actual provider calls globally, 8 MiB input and 32 MiB output safeguards. */
  generation: { listTargets(): Promise<PluginGenerationTarget[]>;
    generate(request: IndependentGenerationRequest, options?: { invocationId?: string; signal?: AbortSignal;
    automatic?: boolean; onChunk?: (text: string, index: number) => void }): Promise<IndependentGenerationResult>; cancel(id: string): Promise<void> };
  readonly signal: AbortSignal;
  onDispose(callback: () => void | Promise<void>): void;
  context: { getSelectedChat(): Promise<SelectedChatSnapshot> };
  commands: { stopSelectedChatGeneration(request: StopRequest): Promise<StopResult> };
  /** Selected-chat Send interception before upload/save; return cancellation to process a local command. */
  chat: { /** Final persisted active-chat messages; events.chat.read + history.read. Own edits excluded by default. */
    onMessage(handler: (message: { id: string; role: 'user' | 'assistant'; text: string; variantId: string | null;
      revision: string; chatFile: string; cardId: string; sourcePluginId?: string | null }) => void | Promise<void>,
      options?: { includeOwn?: boolean }): () => void;
    onBeforeSend(handler: (input: { text: string; mode: 'reply' | 'continue' | 'swipe';
    target: { cardId: string; chatFile: string }; attachments: { name: string; type: string; size: number }[] },
    request: { signal: AbortSignal }) => null | void | PluginBeforeSendResult
    | Promise<null | void | PluginBeforeSendResult>): Promise<() => Promise<void>> };
  events: { subscribeSelectedChat(listener: () => void | Promise<void>): Promise<() => Promise<void>>;
    onStorageChanged(listener: (change: PluginStorageChange) => void | Promise<void>): Promise<() => Promise<void>> };
  runtime: { sendMessage(payload: Json): Promise<null>;
    onMessage(listener: (payload: Json) => void | Promise<void>): Promise<() => Promise<void>> };
  /** Detached JSON, 8 MiB/value, 64 MiB namespace, no key-count quota; writes use revision CAS. */
  storage: { read(key: string): Promise<StorageSnapshot>; write(key: string, value: Json, expectedRevision: number): Promise<StorageSnapshot>;
    /** Reads fresh state and retries CAS conflicts up to four times. Other errors propagate. */
    update(key: string, updater: PluginStorageUpdater): Promise<StorageSnapshot> };
  ui: { /** Present in installed document runtimes, not workers. */ readonly surface?: PluginDocumentSurface | 'message.island';
    /** Native host buttons; ui.panel required. Message clicks additionally require messages.selected.read. */
    registerButton(descriptor: PluginButtonDescriptor, onClick: (context: PluginButtonContext,
      invocation: { signal: AbortSignal }) => void | Promise<void>): Promise<() => Promise<void>>;
    unregisterButton(id: string): Promise<void>;
    /** Read-only host projection; present only in a message island, never the internal card ID. */
    readonly message?: Readonly<PluginSelectedMessage & { rendererId: string }>;
    /** Opens this package's declared chat.modal; requires ui.panel and an independent handler. */
    openModal(options?: { id?: string; title?: string; size?: 'sm' | 'md' | 'lg' | 'xl' }): Promise<null>;
    closeModal(): Promise<null>;
    /** Declared chat.overlay only; false by default, reset on closure or permission revocation. */
    setOverlayInteractive(interactive: boolean): Promise<null>;
    readonly modalId: string | null;
    subscribeModal(listener: (modal: { id: string; title: string; size: 'sm' | 'md' | 'lg' | 'xl' } | null) => void | Promise<void>): Promise<() => Promise<void>>;
    getTheme(): Promise<PluginTheme>; subscribeTheme(listener: () => void | Promise<void>): Promise<() => Promise<void>>;
    attach(options: PluginUiAttachment, handler?: (event: PluginUiEvent, invocation: { signal: AbortSignal }) => void | Promise<void>): Promise<string>; detach(id: string): Promise<null>;
    dialog(options: Omit<PluginUiAttachment, 'slot'>): Promise<string>;
    notify(options: Omit<PluginUiAttachment, 'slot'>): Promise<string> };
  /** Presentation only, no history mutation. Requires text.display; actions also require ui.panel. */
  messages: {
    registerRenderer(options: { id: string; priority?: number },
      handler: (message: PluginSelectedMessage, invocation: { signal: AbortSignal }) =>
        PluginRichMessage | null | void | Promise<PluginRichMessage | null | void>): Promise<() => Promise<void>>;
    /** Re-project visible messages after async data (such as translations) becomes ready. */
    invalidate(): Promise<null>;
    onMessageActionClick(listener: (event: { messageId: string; rendererId: string; action: string; payload: Json },
      invocation: { signal: AbortSignal }) => void | Promise<void>): () => void;
  };
}
export type PluginRichMessageMode = 'replace' | 'append' | 'prepend';
export type PluginRichMessage = ({ html: string; mode?: PluginRichMessageMode; appendHtml?: never; prependHtml?: never }
  | { appendHtml: string; mode?: 'append'; html?: never; prependHtml?: never }
  | { prependHtml: string; mode?: 'prepend'; html?: never; appendHtml?: never }) & { css?: string;
  /** Mount the installed document client alongside sanitized HTML. Requires independent handler, document-risk opt-in and ui.panel. */
  island?: boolean }
export interface PluginUiAttachment { id: string; slot: 'panel' | 'message' | 'composer' | 'settings'; label: string; text: string; order?: number;
  /** Inline is supported only in the composer slot. */
  presentation?: 'dialog' | 'inline'; fields?: { id: string; label: string; value?: string }[];
  actions?: { id: string; label: string; /** Host-confirmed append, not a handler invocation. */ draftText?: string }[] }
export interface PluginUiEvent { id: string; attachmentId: string; actionId: string; values: Record<string, string> }
export interface PluginSelectedMessage { id: string; role: 'system' | 'user' | 'assistant'; text: string; variantId: string; revision: number }
export type PluginButtonLocation = 'composer.toolbar' | 'chat.header' | 'message.actions' | 'character.header' | 'navigation.rail' | 'floating.fab';
export interface PluginButtonDescriptor { id: string; location: PluginButtonLocation; label: string;
  icon?: string; tooltip?: string; badge?: string | number; order?: number }
export type PluginButtonContext = { message: PluginSelectedMessage }
  | { location: Exclude<PluginButtonLocation, 'message.actions'>; selection: { cardId: string; chatFile: string; revision?: number } | null };
export interface PluginHistoryPage { revision: string; messages: (Omit<PluginSelectedMessage, 'revision'> & { revision: string; variantIds: string[]; index: number })[]; before: number | null; total: number }
export interface PluginChatEvent { id: string; sequence: number; type: string; revision: string; source: { type: string; pluginId?: string } }
export interface PluginContextSelection { last: number; card?: boolean; persona?: boolean; lore?: boolean; revision?: string }
export interface IndependentGenerationRequest { context?: PluginContextSelection; requestId: string; instruction: string; messages: { role: 'system' | 'user' | 'assistant'; content: string }[];
  /** Positive safe integer, subject to the selected provider/model rather than a 4096-token host quota. */
  maxTokens: number; temperature?: number; stop?: string[]; stream: boolean; connectionId?: string; modelId?: string;
  /** Use instead of connectionId/modelId. 'active' resolves at server review; consent rules are unchanged. */
  target?: PluginModelSelection | 'active';
  structured?: { mode: 'native' | 'validate-text'; schema: PluginToolObjectSchema } }
export interface IndependentGenerationResult { id: string; text: string; status: 'completed'; finishReason: string; tokenUsage: Json | null }
/** PL5 host-injected trusted contracts only. These methods are NOT isolated PluginApi/RPC operations. */
export type PluginTextStage = 'display' | 'permanent' | 'edit' | 'prompt';
export type PluginGenerationMode = 'normal' | 'swipe' | 'continue';
export interface PluginContributionContext {
  target: { cardId: string; chatFile: string };
  model: { modelId: string; protocol: string };
  mode: PluginGenerationMode; contextTokens: number; isUser: boolean; isStreaming: boolean; depth: number;
}
export interface PluginContributionOptions { id: string; priority?: number; errorPolicy?: 'skip' | 'fail' }
export interface PluginDynamicPromptContext extends PluginContributionContext {
  /** Persisted history at preparation time; no card/lore/secrets or provider payload. */
  history: { revision: string; messages: { role: 'system' | 'user' | 'assistant'; content: string }[] };
}
export interface PluginContributionRequest { signal: AbortSignal }
export interface PluginPromptContribution {
  content: string; role: 'system' | 'user' | 'assistant'; tokenBudget: number;
  models?: string[]; modes?: PluginGenerationMode[]; conflictKey?: string;
}
export type PositionedPluginPromptContribution = PluginPromptContribution & (
  { position: 'before-history' | 'after-history'; depth?: never } | { position: 'depth'; depth: number }
);
/** Injections additionally require prompt.contribute and apply to this Send's generation only. */
export type PluginBeforeSendResult = { cancel: true; clearComposer?: boolean; text?: never; promptInjections?: never }
  | { cancel?: false; text?: string; clearComposer?: never; promptInjections?: PositionedPluginPromptContribution[] };
/** Bounded JSON Schema subset: no refs, patterns, coercion, arbitrary validators or additional properties. */
export interface PluginToolSchemaBase { description?: string; enum?: (string | number | boolean)[] }
export interface PluginToolObjectSchema extends PluginToolSchemaBase {
  type: 'object'; properties: Record<string, PluginToolSchema>; required: string[]; additionalProperties: false;
}
export type PluginToolSchema = PluginToolObjectSchema
  | (PluginToolSchemaBase & { type: 'array'; items: PluginToolSchema; minItems?: number; maxItems: number })
  | (PluginToolSchemaBase & { type: 'string'; minLength?: number; maxLength?: number })
  | (PluginToolSchemaBase & { type: 'number' | 'integer'; minimum?: number; maximum?: number })
  | (PluginToolSchemaBase & { type: 'boolean' });
export interface PluginToolOptions extends PluginContributionOptions {
  definition: { description: string; parameters: PluginToolObjectSchema };
}
export interface TrustedPluginContributionApi {
  text: { register(stage: PluginTextStage, options: PluginContributionOptions,
    handler: (input: { text: string; context: PluginContributionContext }, request: PluginContributionRequest) => string | Promise<string>): () => void };
  prompt: { register(options: PluginContributionOptions,
    handler: (context: PluginContributionContext, request: PluginContributionRequest) => PositionedPluginPromptContribution | null | Promise<PositionedPluginPromptContribution | null>): () => void };
  tools: { register(options: PluginToolOptions,
    handler: (arguments_: { [key: string]: Json }, request: PluginContributionRequest) => { [key: string]: Json } | Promise<{ [key: string]: Json }>): () => void };
}
export function definePlugin(activate: (api: PluginApi, element: HTMLElement) => void | Promise<void>): (api: PluginApi, element: HTMLElement) => void | Promise<void>;
export const PLUGIN_API_VERSION: Readonly<{ major: number; minor: number }>;
export function isPluginApiCompatible(request: { major: number; minMinor: number }, host?: { major: number; minor: number }): boolean;
export function parsePluginManifest(text: string): PluginManifest;
export function validatePluginManifest(value: unknown): PluginManifest;
export function getPluginManifestSchema(): object;
export function getPluginCapabilityCatalog(): { id: Capability; scope: string; description: string; status: string }[];
export function validatePluginStorageKey(key: unknown): string;
export function copyPluginStorageValue(value: unknown): Json;
export const PLUGIN_THEME_TOKENS: readonly string[];
export function validatePluginTheme(raw: unknown): PluginTheme;
export class PluginContractError extends Error { constructor(code: string, field?: string); code: string; status: number; field: string; toJSON(): object }
export class PluginAccessError extends Error { constructor(code: string, operation: string); code: string; status: number; operation: string; toJSON(): object }
export class PluginExtensionError extends Error { constructor(code: string); code: string; status: number; toJSON(): object }

/** PL6 server-host injection only; not an isolated client/RPC API or a generic HTTP proxy. */
export type PluginIntegrationOperation = 'service.health' | 'api-hub.models' | 'comfyui.status' | 'comfyui.submit';
export interface PluginIntegrationRequest { connection: string; operation: PluginIntegrationOperation; requestId: string }
export type PluginIntegrationResult = { available: true } | { available: true; version: string }
  | { models: { id: string }[] } | { promptId: string; queueNumber: number; submitted: true };
export interface ServerPluginIntegrationApi {
  execute(request: PluginIntegrationRequest): Promise<PluginIntegrationResult>;
  cancel(requestId: string): void;
}
export const PLUGIN_INTEGRATION_OPERATIONS: Readonly<Record<PluginIntegrationOperation,
  Readonly<{ capability: Capability; kind: 'external' | 'api-hub' | 'comfyui'; sideEffect: boolean }>>>;
export function validatePluginIntegrationRequest(raw: unknown): PluginIntegrationRequest;
export class PluginIntegrationError extends Error { constructor(code: string); code: string; status: number; toJSON(): object }
