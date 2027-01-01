# Workspace and storage contracts (H4)

## Prompts navigation

- Prompts (`aiconfig`) opens the existing left page on desktop and the existing compact route on narrow screens, not a preset workspace modal. Re-selecting the page follows the normal left-page toggle behavior.
- `PromptsTomeContent` composes `PresetVaultInspector` directly, retaining preset management, samplers and the existing sortable `PromptManager`. Selected prompts use the existing standalone `PromptEditorSheet` with Apply/Discard through the center workspace sheets.
- The three-column `PromptsWorkspace` and its redesign have been removed at the owner's request. Settings and Plugins retain their independent workspace modals.
- The existing PromptManager footer (Unlinked Prompts, Create folder, New) sticks to the bottom of the page scroll viewport with an opaque surface. The preset and prompt containers fill the available page height for short/filtered lists; long lists retain page scrolling and their last rows remain reachable above the footer. There is no viewport-fixed overlay or replacement action handler.
- Prompt processing/behavior, utilities/templates and request overrides live in one `Prompts` category in application Settings, composed by `PromptsSettingsContent` against the existing `presets.activeOpenaiDoc` draft. Active preset management, saving, character bindings and `Scope & Samplers` / `Samplers & Context` remain on the Prompts page, together with the list/editor and sticky footer. Settings has no Active Prompt Preset or samplers block, and the page has no Prompts/Settings subtabs. The `Use System Prompt` settings card is removed, without deleting saved protocol flags or the chat composer's quick toggle. Compact Settings uses the same category/content via its existing adaptive route.

## Dependency direction

`src/app` composes features explicitly. Features consume `core` and `ui`, never
each other. Pure rules and native data contracts live in `src/core`; UI owns
rendering and interaction. Server services can consume pure core modules, not
browser API adapters, JSX, UI, or React hooks. ESLint and the import-graph tests
enforce these boundaries, including transitive server dependencies.

## Application settings navigation

- `CategoryWorkspace` in UI layouts is the shared settings-reference shell.
  Sidebar/title/items, nested navigation, path/header, capped content stage,
  destination rows, overlay scroll area and modal adapter are reusable parts,
  exported through the UI barrel and demonstrated in TokenSandbox. Geometry,
  typography, active surfaces and icon sizing use `--bb-category-*` and
  `--bb-settings-row-*` tokens in `src/styles/tokens.css`; feature CSS must not
  redefine desktop shell dimensions. Settings retains its search/drill-down and
  mobile category-list behavior; plugins supplies its own categories and footer.
  Numeric token defaults live in the token registry; the 767px CSS breakpoint
  follows the existing compact window class (CSS variables cannot be used in
  native media-query conditions).

- Desktop/tablet Plugins opens in `EditorModal` with independent `plugins` width
  storage, preserving the current left workspace. Its left category navigation
  has Built-in and Third-party at the top, with Manage plugins last, pinned at
  the bottom; management renders inside
  the same modal rather than opening another dialog. Compact navigation uses
  the same categorized content in its full-screen page. Plugin host ownership,
  grants, installation reviews and explicit document-runtime activation remain
  unchanged.

- Subsections end with Related settings links to relevant tasks, including other
  categories. Destinations use the same drill-down navigation, focus handling and
  mobile Back behavior; unavailable lore links are omitted.
- Settings titles use `--bb-font-heading`. Category and subsection descriptions
  are short functional summaries, without decorative slogans. Group headings omit
  icons; navigation and individual controls retain theirs. `SectionHeading` accepts
  `icon={false}` without removing its default icon in other consumers.
- Nested settings rows reserve icon space in their gutter instead of a vertical rule;
  child fields align with their text. All row content (including sliders and
  child fields) reserves only icon space at the start (14px + 32px icon + 11px
  gap = 57px) and disclosure space at the end (14px + 26px = 40px).
  Headers with a chevron use the actual trailing disclosure slot instead.
  Related settings has no top divider.
  Card header icons occupy their original slot without shifting the text
  column. Outer vertical card padding is 4px roomier; internal content gaps and
  header-to-body spacing stay unchanged.
  The large right-pane header has 6px top padding. Settings destinations use
  registered 24px filled SVG silhouettes; category and related lists do not
  repeat destination icons or reuse their parent category icon.
  Ordinary settings cards, subrows and row sliders resolve semantic filled icons
  from the shared label map; explicit icon props override it. Collapsible headers
  in the settings workspace omit leading icons. Forced-open headers are not
  buttons unless clicking can enable an off toggle. Google Fonts remains a real
  collapsible section supporting pointer and keyboard activation.
  Ordinary row icons share `SettingsIcon`: a rounded 32px tonal square with a
  17px SVG centered on both axes, including subrows, sliders and text colors.
  Ordinary settings row icon squares sit 14px below the row's top edge, never
  centered against its height or title. Nested flat sliders use their own 2px
  top padding. Normal Prose uses a full-width filled text-lines glyph.

- Desktop/tablet Settings opens in the shared prompt `EditorModal` shell, with its
  own persisted resize width (`settings`); opening it does not replace or toggle
  the current left workspace. Compact layouts keep the full-screen destination.
- Settings shows categories on the left and subcategory cards on the right.
  Desktop category buttons expand/collapse their subsection list; subsection buttons
  open controls directly and mark the active destination. Search and related links
  also expand the destination category. The right header and controls are centered
  within a 760px maximum width; extra dialog width adds side space, not wider rows.
  Opening a subcategory replaces those cards with its controls; Back returns to
  the category. Narrow screens retain category → subsection → controls navigation.
  Search routes to matching subcategories. Every indexed setting belongs to exactly
  one subcategory, checked by navigation tests.
- Related appearance controls share Theme & Colors (presets and all palette/text
  colors) and Fonts & Styling (typefaces, scale and CSS). Performance & Motion groups
  GPU/history controls with reduced motion; Backup & Reset keeps export/restore and
  reset together. Existing persistence keys and feature boundaries are unchanged.
- `SettingsWorkspace` is app-owned composition. Lore persistence and current-chat
  Preview remain worlds-owned via `loreSettingsContent`; guarded Inspector navigation
  closes the settings dialog only after the unsaved-draft decision succeeds.

## Old-tab recovery

- `src/core/session/staleTabRecovery.js` compares same-origin module entries with
  fresh HTML on tab visibility, restored `pageshow`, and `online`. Failed/offline
  checks and missing entries are not evidence of a new build. It requests only
  the pathname, without URL query/hash pairing credentials.
- Only the top-level application boundary opts into automatic chunk recovery.
  Each loaded entry gets at most one chunk-triggered reload per tab. A confirmed
  `401 UNAUTHORIZED` from the application status check gets one separate attempt,
  rearmed only by successful authorization. Provider/storage/general render errors
  retain their existing local recovery. Disabled tab storage fails without a loop.
- Markers contain no drafts or credentials. A full reload may discard unsaved
  editor text; it never clears library data, caches or pairing keys, and cannot
  renew revoked pairing credentials. Persistent authorization failure requires
  scanning the active host QR code, not repeated reloads or weakened access checks.

## PL7 installed extension packages

- `pluginPackageStore` owns one atomic package/grants/global-data envelope per ID
  under the canonical portable private root. Forced verified backups precede
  transitions; CAS/file locks and authorization before each write retry prevent
  stale approval. Migrations are bounded declarative key operations, never code.
- Local and public GitHub ready ZIPs use the same bounded strict validation without
  evaluation or npm/build. GitHub source/release/asset is retained; each redirect
  uses an allowlisted HTTPS host, public DNS and pinned socket. Owner-only routes
  do not change CORS/pairing/E2EE, and executable assets stay off static user-data.
- The app owner registers installed packages disabled and passes text only into
  existing opaque sandboxes. Switches await all server-tracked tab cleanup leases;
  unresponsive tabs fail the update rather than being declared clean by a timeout.
  Document slots stop on close; worker instances survive manager navigation.
- `Manage extensions` opens the shared M3 modal with existing settings/cards.
  Results/errors are toast only; `?` controls hide guidance. Document risks require
  explicit review. Paired clients are read-only. Retain/export/delete touches only
  the chosen namespace; recovery backups are not securely erased.
- No server-code loader, generic network proxy or external PL5/PL6 contribution
  execution is implied. Actual support and manual/Node/phone validation limits:
  `C:\AI\bookbound-app\server\services\pluginPackageREADME.md`.

## Chat ownership and commands

- Selected-message plugin actions use the app-owned message action queue and the
  feature owner's read-only projection port. Owner-issued opaque IDs are local to
  the loaded selection, not persisted history IDs; unloading/replacing a window
  invalidates them. Text/role/variant/revision comparisons reject stale results.
  Only explicit message-menu actions disclose `{ id, role, text, variantId, revision }`.
  Adjacent results are plain presentation text, never a chat mutation. Worker
  actions survive manager navigation; document actions stop with their panel.
- Independent plugin generation is runtime-token/grant-bound on the server and
  uses API Hub provider adapters without the main prompt compiler or persistence.
  Each request has explicit messages/instruction, a separate ID/cancel and bounded
  ordered polling. Exact data/destination consent precedes dispatch. Automatic calls
  require an additional grant and exact runtime-local profile/model approval.
  Rate/concurrency/conservative hourly token reservations precede network activity;
  cancellation does not refund unknown provider cost. Main chat stream and settings
  are untouched. Revoke/disable/safe mode/runtime close and selection invalidation
  cancel related tasks. Missing provider completion markers reject partial output.

- PL5 adds lifecycle/grant-bound host-only text/prompt/tool registrations, not an
  external loader or isolated RPC methods. The server contribution singleton and
  app contribution registry remain empty even with installed ZIPs. The app owner observes contribution revision
  and exposes only a narrow display adapter; CenterWorkspaceSheets/ChatViewport/
  ChatMessageCard pass it before MessageDecorator's existing sanitization. Empty
  registry is a null adapter. Source, selection/admission epoch, revoke and owner
  unmount discard stale presentation without changing persisted text.
- Permanent/edit contributions run in canonical chat file-mutation locks, with
  contribution revision and file-stat checks before commit. These are admission
  fingerprints, not stable message IDs or a cross-process lock. The shared async
  `prepareChatPrompt` feeds canonical role/position/depth buckets before history
  selection through a single-use synchronous compiler finish closure. Existing
  synchronous callers remain synchronous; native input evaluation is not duplicated.
  Prompt transformations retain vision token costs and respect the final budget.
- Dry-run, reply/swipe/continue and refusal fallback share preparation; streaming
  retries reuse their prepared snapshot. Preview owns cancellation/selection checks,
  is text-only inspection and never invokes a provider or save. Caller-provided
  prepared hooks and tools are discarded by HTTP. Provider conversion/cache injection
  remain in existing adapters. Independent nondeterministic previews need not match.
- Plugin tools extend the existing registry/executor and per-generation replay
  ledger, never another transport. Names and schemas are bounded; global availability,
  live grants and owner validity are rechecked before transport, batch and replay.
  Deadlines/cancellation do not roll back side effects or preempt trusted runaway
  code. SDK contribution declarations are separate from isolated PluginApi; external
  contributions are not enabled by PL7 package installation.

## PL6 fixed server integration ownership

- The owner approved a fixed-operation broker/runtime without arbitrary third-party
  Node.js execution. There is no server entry loader, VM/Worker security claim,
  universal HTTP proxy, shell or filesystem operation. `createApp` owns one empty,
  inert `pluginIntegrations` runtime; no external plugins/connections/tasks activate
  at startup. Existing owner-only policy updates cancel tasks on safe mode. Server
  lifecycle cancels and drains the runtime; no automatic background restart queue.
- Actual host lifecycle/access leases supply plugin version/instance authority.
  The isolated client/RPC does not gain integration methods. Trusted owner ports
  approve exact destinations and issue opaque references; no public integration
  execute/grant/approval route exists. PL7 package grants do not authorize integrations.
- Fixed external health/API Hub models and local ComfyUI status/submit operations
  use fresh checked DNS with IP-pinned sockets, no redirects, exact local IP lists,
  bounded JSON responses, rate/concurrency/retention limits and cancellation. Raw
  credentials/error bodies are not returned. API Hub selects one existing server
  key without failover/new provider pipeline; ComfyUI uses existing workflow
  validation and never writes chat data or interrupts unrelated jobs.
- Submission requires independent exact owner consent. The canonical private
  journal uses existing serialized atomic writes before dispatch, stores hashes
  only, blocks replay after restart, and never turns corruption into empty state.
  Duplicate logical IDs share current-instance work; conflicts fail closed. New
  IDs are new operations. Stop/timeout do not promise rollback or distributed
  exactly-once completion. See `C:\AI\bookbound-app\server\services\pluginIntegrationREADME.md`.

## Chat controller ownership (continued)

- `useChatWorkspace` only wires named scenario results and returns the existing
  controller API. No new global store or runtime dependency was introduced.
- `useChatSessionState` owns messages, committed chat/card identity, metadata,
  loading and dialog state. Its refs are technical admission state, not a second
  store: `messagesRef` is the latest message view; `loadedSessionRef` identifies
  the committed data; `chatWindowSeqRef` rejects stale load/mutation results;
  `swipeMutationBusyRef` admits one structural/swipe mutation at a time.
- `useChatWindow` owns loading/pagination behavior. The owner supplies its
  prefetch epoch and in-flight page refs, so chat switches and mutations invalidate
  the same prefetch. `onBeforeCommit` lets the viewport capture its reading anchor
  before a prepend. The viewport, not the workspace, owns DOM scroll restoration.
- `useChatCatalog`, `useChatLibraryActions`, `useChatNavigation`,
  `useChatTimelines`, `useChatMessageMutations`, `useChatAttachments`,
  `useChatGeneration`, and `useChatComposerActions` each own their named scenario.
  `useChatPresentation` derives aligned portraits and summaries.
- `useChatComposerActions` admits one pending Send. AppShell supplies only a
  `beforeSend(input)` callback into its lifecycle/permission-bound plugin queue;
  features never receive a plugin host. Interception precedes attachment upload
  and user-message append and rechecks card/window/session admission after awaits.
  Cancellation restores the original draft unless explicitly consumed. Creating
  a concrete chat precedes the hook for previews; cancellation is not chat rollback.
  A message already appended is not restored as a duplicate draft after switching.
- Streaming remains in `useChatStreaming`: stop/retry is scoped to the selected
  card/file; a newly created file is passed explicitly. Cancellation is not rollback.
- `useChatStableCommands` is the single current-command bridge used by memoized
  UI. It owns no messages/selection and never binds one scenario to another by ref.
- Clearing a character is composed by AppShell: reset the committed chat session
  and clear the character selection. The streaming hook independently stops the
  old request. Changing the selected card alone does not erase committed history
  ahead of the application transition.
- `useChatWorkspace().pluginContext` is an experimental **host-only** context/command port,
  not a plugin API or second selection store. `useChatContextPort` projects existing
  selection/session and card/window admission refs into an epoch and detached
  identity/loading/generation status. Same-identity session replacement and A → B → A
  invalidate pending reads; message mutations may advance the shared admission ref,
  ordinary pagination/status changes do not. Demo/uncommitted/empty selections have
  no chat identity; a pending switch still describes the committed chat as loading.
  Ports close on owner unmount. PL1.7 originally composed an empty host in AppShell;
  PL7 registers installed client packages there. Group mapping and concurrent-render
  guarantees are not added.
- `createPluginHost({ chatContext: chatWorkspace.pluginContext })` packages the
  experimental trusted-host registry/grants/context composition. Required grants
  gate activation; only the actual lifecycle-bound read/events/command APIs and lifecycle cleanup
  reach trusted adapters, never registry/grant authority or a workspace controller.
  Grant replacement cancels reads, not arbitrary active code; stop is explicit.
  Shutdown closes admission synchronously and drains independent lifecycle cleanup.
  Only isolated test/dev fixtures supply synthetic grants. The PL7 loader uses server
  records and adds no history-writing commands or additional selection owner.
- PL1.6 adds the named host-only `pluginContext.subscribe(onInvalidate, onClose)`
  source, with payload-free revision/loading/generation invalidations after React
  commit. It retains only a bounded listener set/signature, never a second chat store.
  Trusted adapters get frozen `events.subscribeSelectedChat(listener)`, bound to the
  actual instance and `context.chat.read`; no target, grant authority or payload.
  Callback work is coalesced/serialized per subscriber; failures remain local.
  Unsubscribe/revoke/stop/shutdown/owner unmount detach sources and suppress queued
  calls. Regrant does not revive subscriptions. Active trusted code cannot be
  preempted; unfinished callbacks retain their independent subscription budget.
  This is not a message-saved event, content revision, mutation origin contract or
  concurrent-render transaction. Installed clients need `context.chat.read`.
- Original PL1.7 lifetime before PL7: `AppShell` calls app-only `usePluginHost(chat.pluginContext)`, retaining
  authority outside features/UI. Its inert owner creates an empty host after commit,
  never grants/registers/activates anything or reads/subscribes at startup. Port identity
  is stable across ordinary selection/status renders. Cleanup synchronously closes
  host admission; StrictMode/port replacement wait for registry-owned lifecycle drain
  before creating a fresh empty host, without copied grants or registrations.
  Superseded/unmounted pending mounts do not start. Local initialization failure or
  non-graceful shutdown blocks automatic restart within that owner, using only fixed
  `initialization`/`cleanup` reasons. No retry UI/global/persistence is added. The drain
  does not preempt arbitrary trusted work or implicitly await running event callbacks;
  a wholly new shell owner is not process-wide quarantine. Built-ins remain unchanged.
- PL1.8 adds a standalone trusted read-only development reference under
  `C:\AI\bookbound-app\tools\plugin-examples\selected-chat-status\`, with no internal
  imports or production consumers. Only isolated tests use the app-owned host to
  register it with explicit synthetic `context.chat.read` consent. Initial/event
  reads share one serialized pump; its disposer closes subscriptions and drains
  running observer work within existing lifecycle limits. The injected observer is
  a dev-only seam, not a UI contribution or additional host operation. No grants,
  UI, storage, writes, external loading or extra chat owner are added to the app.
- PL1.9's opt-in tooling under `C:\AI\bookbound-app\tools\plugin-dev\` checks a
  stable local manifest with existing core rules and bounded reads, required/optional
  dev capability availability and local entry presence. It never reads/imports entry
  source, registers/activates a plugin, grants access or writes files. Its catalog is
  dev-preset availability, not lifecycle grants or a published API. Linked components
  are rejected during local inspection, but concurrent replacement, hard links and
  other filesystem security guarantees are outside this local check.
  Neither app nor server consumes the tooling; production contracts are unchanged.
- PL1.10 adds an opt-in trusted synthetic fixture/smoke under that dev directory.
  Its sole synthetic owner composes the existing selected-chat adapter, notifications
  and real host, without a second application store or lifecycle/access implementation.
  Explicitly imported trusted adapters receive only existing lifecycle-bound APIs;
  fixture host/commit authority stays in dev code. The argument-free smoke imports
  only the fixed reference and uses local synthetic grants, never a manifest loader.
  Production remains unchanged. This Node fixture is not a sandbox, React workspace,
  external runtime or permission to execute arbitrary downloaded code.
- PL1.11 adds JSDoc-only core author read/context/events/lifecycle shapes, referenced
  by existing implementations without runtime imports. Local dev `authoring.js`
  explicitly reexports existing core/checker/fixture values and aliases those typedefs,
  without copied validation, new authority or plugin imports at import time. Its
  complete author test uses the existing trusted reference with synthetic consent.
  No published SDK/runtime API, dependency, TS compilation or app/server consumer is
  introduced. Fixture/namespace authority must stay outside the plugin adapter.
- PL1.12 adds a copyable private native ESM read-only starter under
  `C:\AI\bookbound-app\tools\plugin-starter\selected-chat-status\`. The plugin
  source is an editable reference copy, not copied registry/grants/core contracts.
  Offline unit tests use API doubles; separate integration tests explicitly import
  a trusted local dev module using `NEXUSTAVERN_PLUGIN_DEV_URL` and the actual
  synthetic host. No manifest-selected execution or implicit checkout discovery is
  added. The plugin has no internal imports or dev authority. No dependency/build,
  published SDK, sandbox, UI/storage or normal app/server consumer is introduced.
- PL1.13 completes the technical PL1 command scope with
  `commands.stopSelectedChatGeneration({ target: { cardId, chatFile }, selectionRevision })`
  and separate `commands.chat.generation.stop` permission. Host identity/grants and
  admission epoch are rechecked across the microtask and immediately before synchronous
  owner dispatch. The context adapter refuses loading/stale targets; generation owner
  additionally checks current selection and active stream identity/request, then reuses
  existing Stop. No chat store, messages setter, alternative persistence/HTTP mechanism,
  global event bus or feature-to-feature import is added. Origin is host-created instance
  metadata, not a persisted audit or an event payload. Revoke/stop before dispatch rejects;
  cancellation after dispatch cannot undo Stop. Result acknowledges Stop admission only,
  never saved history. The existing SSE/persistence lifecycle remains owner-controlled.
  The standalone command reference runs only in isolated tests/browser fixtures;
  the PL1 starter/dev synthetic preset remains read-only.
- PL2's `src/app/plugins` explicitly composes an opaque trusted relay and Dedicated
  Worker; only the worker imports separately host-supplied self-contained ESM source.
  Pure core RPC validates private-port channels, exact bounded wire records, sequential
  request IDs and resource limits, and delegates only to existing lifecycle/grant-bound
  PL1 APIs. It adds no feature/controller access, second lifecycle/store, HTTP proxy,
  storage namespace or server/background task. Grant changes/disable/safe mode/shutdown
  terminate the local worker; explicit recovery creates a fresh channel. PL7
  uses this runtime for installed workers. Existing API/CORS,
  pairing/owner rights, rich HTML, user CSS, LAN/tunnel and persistence remain unchanged.
  Worker-only execution avoids document navigation exfiltration; hard memory/clone/
  nested-worker quotas, covert channels and cross-browser availability are not promised.
  See `C:\AI\bookbound-app\src\app\plugins\README.md` for the exact limitations.
- PL3's `createDocumentPluginHost` is a separate explicitly risk-accepted composition,
  used by PL7 for installed document panels. It reuses the registry/grants/RPC
  and host-owned slot, but full React/DOM/custom CSS execute only in an opaque child.
  The pure optional extension factory binds storage/theme to real instances/grants;
  storage is detached, namespace-bound CAS with quotas. The standalone SDK/starter
  consumes no private application paths. Synthetic dev storage reuses canonical
  file-mutation locks/backups/atomic writes in a separate temporary root. It is not
  production storage/authorization or an installer: in-flight synthetic HTTP writes
  can finish after local revoke. Document self-navigation and shared-renderer runaway
  remain explicit risks, not worker-grade guarantees. PL7 now supplies bounded package
  delivery/activation and server-authoritative own storage; it does not turn the
  synthetic SDK fixture into production authority or expose PL6 integrations.

### PL4 manager and execution policy

- `src/app/AppShell/usePluginManager.js` composes one app-owned manager with the existing
  inert `usePluginHost` owner and server policy. UI receives detached registry projections
  and narrowly scoped enable/disable/retry/review/revoke actions, never registration,
  package loading, host/grant objects or the chat owner port. Existing built-ins retain
  their own feature state and lazy settings editors; the app contribution catalog is
  metadata/composition, not a second registry. External settings stay in an approved
  plugin-owned panel; no new universal settings schema or UI runtime is introduced.
- Owner UI revision: Plugins keeps the original `SettingsGroup`/`ModuleNavCard` built-in
  hub, without catalog search, metadata action rows or a global safe-mode control.
  The final **Manage extensions** card opens the shared modal, including an empty
  registry's install workflow. `PluginManagerPanel` renders installed cards only inside
  that modal. Each card has its own enable/disable switch; clicks open permissions/details.
  Individual disable uses the existing registration-bound lifecycle, does not revoke
  grants and does not stop neighbors. Internal policy/authority/shutdown gates remain.
- `PluginManagerPanel` and `PluginDetailsPanel` are presentation-only organisms using
  existing M3 atoms/molecules/tokens. Version/origin/status/diagnostics are
  projections. Permission drafts and transient UI operations do not own lifecycle.
  Each action binds the registration ID and rechecks host identity/authority after
  cleanup. The manager refuses overlapping actions and never clears recovery quarantine.
- `server/services/pluginPolicyStore.js` owns only versioned execution policy under
  the canonical private data root (`.nexustavern/plugins/policy.json`). Reads are inert;
  writes use existing file-mutation locks, backup/atomic writer and revision CAS.
  Corruption is not defaulted. `GET /api/plugins/policy` gives paired clients a policy
  projection; `PATCH` rechecks `isLocalHostRequest` and operation/shutdown admission
  before writing. Pairing, CORS, static access and general API privileges are unchanged.
  Safe fixed policy diagnostics pass the common HTTP contract without raw exception text.
- Policy and packages reconcile before opening manager admission, with 2-second polling
  while installed entries exist and roughly 14-second polling when empty, on focus/online,
  or explicit reconnect; offline events invalidate pending replies. Detected loss of
  connection/owner authority closes execution. This is not instantaneous cross-tab
  revocation: a tab observes changes at its next refresh,
  and an already admitted atomic policy write may finish after HTTP cancellation.
  Safe mode stops all external instances independently with existing bounded cleanup;
  leaving it, reconnecting, UI navigation and reload never auto-enable plugins.
- AppShell's app-owned package bridge now registers approved installed packages disabled
  and passes text only into the existing worker/document runtimes. UI never imports
  downloaded modules or obtains host authority. Durable grants, GitHub/local delivery
  and activation use actual PL7 server records, not a UI-only flag. Failed package
  refresh closes admission; runtime/storage routes enforce owner-only administration.

## Character ownership and dirty-state

- `useCharacterSessionState` owns cards, selection, editable card, clean object
  and serialized editable baseline. `useCharacterWorkspace` wires scenarios.
- Library loading/view/actions, editor/intro commands, portraits, bindings,
  navigation, bulk operations, and menus have separate hooks. Menu construction
  stays in the feature; it is not a core rule or another feature's responsibility.
- Persisted lore bindings merge into both the editable card and clean baseline
  without overwriting unrelated unsaved fields. Private portrait metadata and
  chat summary changes do not dirty editable native fields.
- AppShell owns the guard bridge and sets `activeKind` / `isCardDirty` from the
  active editors. Navigation calls the supplied unsaved guard, never saves or
  discards implicitly. Stable gallery commands are bridged in one dedicated hook.
- Pure snapshots and intro conversion live in `core/cards/cardEditorModel.js`
  and `cardIntroModel.js`, no longer exported by JSX components.

## Server storage ownership

`cardStore.js` preserves the public API as a facade. `cardPaths` owns canonical
paths; `characterCardFiles` owns native reads/writes and the **single** new-file
allocation chain. Creation, transfer/import/export, portraits, and library mutations
share those card operations; `personaStore` owns persona storage and consumes the
same settings lock. Codecs stay in the existing `pngCardCodec` module.

`cardIndexCache` is the only owner of full-card LRU, summary/folder caches and
persistent snapshot timers. Both readers and writers use it directly. File and
chat mutation invalidation still reaches the same cache, including shutdown flush.
`cardChatStats` and `characterCardIndex` are readers/index projections.

`userSettingsStore` owns shared settings read/write and uses the canonical H2
`withFileMutation(settings.json)` lock. Tags, personas, pins, and other services
share it, including reentrant calls. Multi-file card deletions retain H2 locks and
backup-before-delete behavior. Storage remains PNG/JSON/JSONL plus the existing
private namespace, preserving unknown native/extension fields.

## UI/domain split and validation

Prompt tree/edit/injection rules are in `core/presets/promptGroupsModel.js`;
`src/ui` does not re-export them. Connection route normalization and grouped model
filtering are in `core/api-hub/connectionPickerModel.js`; preview conversion is in
`core/chats/timelinePreviewModel.js`. Picker interaction and timeline camera state
remain local UI responsibilities. `ChatMessageCard` was not rewritten: message,
portrait and editing rules already consume core helpers; its animation/editor
interaction state and small badge-formatting helper remain presentation-local.

JSDoc data/API/scenario contracts are in `core/contracts/workspaceData.js` and
feature-local `*WorkspaceContracts.js`. This is not a TypeScript migration; no
TypeScript compiler or architecture package is required. Pure model tests run
without JSX/DOM. Browser fixtures execute real workspace hooks with mocked HTTP
and no owner data/backend; Node storage tests use process-private temporary roots.
