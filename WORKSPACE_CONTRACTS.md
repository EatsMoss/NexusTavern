# Workspace and storage contracts (H4)

## Dependency direction

`src/app` composes features explicitly. Features consume `core` and `ui`, never
each other. Pure rules and native data contracts live in `src/core`; UI owns
rendering and interaction. Server services can consume pure core modules, not
browser API adapters, JSX, UI, or React hooks. ESLint and the import-graph tests
enforce these boundaries, including transitive server dependencies.

## Chat ownership and commands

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
- Streaming remains in `useChatStreaming`: stop/retry is scoped to the selected
  card/file; a newly created file is passed explicitly. Cancellation is not rollback.
- `useChatStableCommands` is the single current-command bridge used by memoized
  UI. It owns no messages/selection and never binds one scenario to another by ref.
- Clearing a character is composed by AppShell: reset the committed chat session
  and clear the character selection. The streaming hook independently stops the
  old request. Changing the selected card alone does not erase committed history
  ahead of the application transition.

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