# NexusTavern plugin SDK (experimental)

Use this **React + ESM SDK** to build extensions for NexusTavern. **Installing
or updating a package does not run its code.** The owner enables it separately
in **Plugins → Manage extensions**.

Both `worker` and `document` can read selected-chat status (not messages),
subscribe to changes and request Stop with the corresponding grants. With separate
permissions they can register user-selected-message actions and request independent
API Hub generation after exact data/destination consent. Only
`document` supports React panels, custom CSS and plugin storage. Its panel runs
while open and requires separate risk acceptance (see Security limitations).

## Quick start

Target: NexusTavern 0.6.0-beta, manifest 1, Plugin API 1.0, SDK 0.1.0-experimental.2.
Use Node.js 24.24.0 or later in 24.x with npm. Obtain the versioned SDK `.tgz`
from the maintainer; no registry publication or application checkout is assumed.
In a directory containing that file, run the first command to create a project.
Use `npm` instead of `npm.cmd` outside Windows. npm needs registry access or a warm cache.

```powershell
npm.cmd exec --yes --package=./nexustavern-plugin-sdk-0.1.0-experimental.2.tgz -- nexustavern-plugin create my-scene-notes
cd my-scene-notes
npm.cmd install
npm.cmd test
npm.cmd run build
npm.cmd run validate
npm.cmd run dev
```

Keep `sdk.tgz` and the generated lockfile in the project; use `npm.cmd ci` on
subsequent machines. The template pins React/React DOM 19.3.1 and Vite 6.4.6.
Maintainers only: after `npm ci` at the application root, run
`npm pack ./tools/plugin-sdk --pack-destination .` to produce the archive.

### Minimal document project

Keep the generated `package.json` and `sdk.tgz`. Replace `src/index.jsx` with the
Author API example below and use this `manifest.json` (choose your own stable ID).
The generated `tests/model.test.js` tests Scene Notes, not your replacement:
adapt it to your model, including missing grants, stale reads and invalid data.

```json
{
  "manifestVersion": 1, "id": "author.my-panel", "name": "My panel", "version": "1.0.0",
  "api": { "major": 1, "minMinor": 0 }, "entry": { "client": "dist/plugin.js" },
  "permissions": { "required": ["ui.panel", "context.chat.read"] }
}
```

Open `http://127.0.0.1:4328` yourself. No browser, tunnel, backend, paid provider or
real library is started. Accept the visible document-risk notice to activate a
synthetic plugin. `dev` watches the author source, rebuilds and replaces an active
panel on a changed output; disabled panels stay disabled. `preview` runs the same
fixture against the prebuilt package without Vite or a watcher. Both use the same
actual lifecycle, grants, RPC and document runtime, not a mock React renderer.
Edit `src/index.jsx`, switch synthetic chats, revoke permissions and toggle the theme.
Inspect the fixture status and browser console with synthetic data only. For a busy
port try `npm.cmd run dev -- --port 4330`. Stop with Ctrl+C before packaging.

### Distribution

Run `npm.cmd run zip` to rebuild, validate and write `plugin.zip` in the project
root. Move the previous ZIP first; it is never overwritten. `validate` checks the
last build without rebuilding. The same installer parser checks both commands,
including required permissions. Migrations are tried on an empty namespace;
only the actual update can check conflicts with existing data.

Limits: 2 MiB compressed and unpacked, 16 entries, 1 MiB per file, 256 KiB
worker JS, 1 MiB document JS, 128 KiB document CSS. Without an explicit descriptor,
required `ui.panel` selects document; otherwise the installer selects worker.
Workers export `activate(api)` without an element or CSS. The React dev fixture
is for document panels, not a worker emulator.

Distribute a ready ZIP with `manifest.json` at its root and the bundled entry
at the path declared in the manifest (Scene Notes uses `dist/plugin.js`).
Include `dist/plugin.css` beside that entry for the starter's document panel.
The generated ESM includes one plugin-owned React/React DOM copy and dependencies;
it has no bare/dynamic imports and requires no SDK source, Vite server or end-user
build. CSS is local to the document.
Document ZIPs may additionally declare `handler: "dist/handler.js"` in
`bookbound-package.json` (packageVersion 1, runtime `document`). Bundle that entry
as self-contained ESM exporting `activate(api)`, with no CSS/imports and at most
256 KiB. The packer includes it and installation validates it without evaluation.
The worker starts on explicit package enable even with no open panel. Closing or
reopening the panel stops/recreates only its document transport; both entries use
the same package storage and grants. Explicit disable, safe mode, replacement,
grant changes, runtime faults and application shutdown stop both entries.
No handler runs while the application is closed. Reload does not implicitly
restore owner approval or enable the package. Legacy document ZIPs without
`handler` still stop when their panel closes.
Do not distribute `node_modules`, author tests, credentials or dev data.

The owner chooses **Local ZIP** or a public GitHub Release asset (not a source
archive), reviews permissions and installs before enabling. For updates, keep
the ID and source, increase the manifest version and use **Local ZIP** again
or **Check update** for GitHub. Review grants and enable the new version.

The SDK package itself includes pure contracts, declarations, UI exports/CSS and
the bundled synthetic development tools. It exports no host registry, permission
controller, internal application alias or universal HTTP client.

## Author API

An entry exports `activate(api, element)`. `definePlugin()` validates that this is
a function, without executing it or creating a global API singleton. The host
creates the API for the actual instance. Do not cache it across mounts.

```jsx
import React from 'react';
import { definePlugin } from '@nexustavern/plugin-sdk';
import { Button, mountPluginPanel } from '@nexustavern/plugin-sdk/ui';
import '@nexustavern/plugin-sdk/ui.css';

function Panel({ api }) {
  const [status, setStatus] = React.useState('');
  return <section><h1>My panel</h1><Button onClick={() => {
    void api.context.getSelectedChat().then(({ chat }) => setStatus(chat?.chatFile ?? 'No chat'),
      () => setStatus('Chat unavailable'));
  }}>Read selected scene</Button><output>{status}</output></section>;
}
export const activate = definePlugin((api, element) => mountPluginPanel(api, element, Panel));
```

The complete `scene-notes` starter includes real loading/errors, settings, data,
context invalidation, named Stop, keyboard save, local modal and focused tests;
use that instead of the minimal snippet for a functional project.

### Operation matrix

`core` means trusted host **only**, not a ZIP permission. `plan` is not an API.
Subscriptions return an async function to unsubscribe. Only document activation
also supplies `signal` and `onDispose` for local cleanup (no grant or host data).

| Operation | Worker | Document | Scope | Permission | Data and effects |
| --- | --- | --- | --- | --- | --- |
| `context.getSelectedChat` | yes | yes | ZIP | `context.chat.read` | Selection revision, identity and status; no messages |
| `events.subscribeSelectedChat` | yes | yes | ZIP | `context.chat.read` | Registers a payload-free invalidation listener |
| `commands.stopSelectedChatGeneration` | yes | yes | ZIP | `commands.chat.generation.stop` | Target + revision; requests cancellation of the main generation |
| `storage.read` | yes | yes | ZIP | `storage.read` | Own key → JSON and namespace revision |
| `storage.write` | yes | yes | ZIP | `storage.write` | Key, JSON and revision; persists an atomic update |
| `ui.getTheme` | no | yes | ZIP | `ui.panel` | Panel theme tokens, mode and reduced motion |
| `ui.subscribeTheme` | no | yes | ZIP | `ui.panel` | Registers a theme invalidation listener |
| `ui.attach` | no | yes | ZIP | `ui.panel` | Registers or replaces bounded host-rendered text, fields and actions at panel/message/composer/settings |
| `ui.detach` | no | yes | ZIP | `ui.panel` | Removes own attachment by ID |
| `ui.dialog` | no | yes | ZIP | `ui.panel` | Opens a bounded host dialog with source attribution |
| `ui.notify` | no | yes | ZIP | `ui.panel` | Publishes an own dismissible text notification |
| `text.register:display` | no | no | core | `text.display` | Changes rendered text only |
| `text.register:permanent` | no | no | core | `text.permanent` | Transforms text before persistence |
| `text.register:edit` | no | no | core | `text.permanent` | Transforms an explicit edit before saving |
| `text.register:prompt` | yes | yes | core | `prompt.contribute` | Trusted host transformation; not ZIP text RPC |
| `prompt.register` | yes | yes | ZIP | `prompt.contribute` | Bounded revision-bound text; additionally requires history.read |
| `tools.register` | yes | yes | ZIP | `tools.execute` | Advertises argument/result schemas and executes validated calls |
| `service.health` | no | no | core | `integrations.external.read` | Trusted composition only; no configured ZIP adapter |
| `api-hub.models` | no | no | core | `integrations.external.read` | Fixed executor; ZIP requests through integrations.start |
| `comfyui.status` | no | no | core | `integrations.local.read` | Fixed executor; ZIP requests through integrations.start |
| `comfyui.submit` | no | no | core | `integrations.local.submit` | Fixed executor; ZIP requests through integrations.start |
| `cancel` | no | no | core | — | Trusted executor cancellation; no rollback |
| `integrations.start` | yes | yes | ZIP | `integrations.external.read` | api-hub.models; owner selects profile and approves read |
| `integrations.start:local-read` | yes | yes | ZIP | `integrations.local.read` | comfyui.status; owner approves configured service read |
| `integrations.start:local-submit` | yes | yes | ZIP | `integrations.local.submit` | comfyui.submit; owner enters prompts and confirms job |
| `integrations.poll` | yes | yes | ZIP | — | Own task; original operation permission rechecked |
| `integrations.cancel` | yes | yes | ZIP | — | Own task cancellation; no rollback |
| `messageActions.register` | yes | yes | ZIP | `messages.selected.read` | User-selected message only; separate adjacent text result |
| `generation.generate` | yes | yes | ZIP | `generation.request` | Independent approved model request; stream, status and usage |
| `generation.cancel` | yes | yes | ZIP | `generation.request` | Cancels only own independent task; no cost rollback |
| `generation.generate:automatic` | yes | yes | ZIP | `generation.automatic` | Additional permission AND owner-approved exact profile/model for this runtime |
| `history.page` | yes | yes | ZIP | `history.read` | Last N persisted messages, backward cursor and revision |
| `history.context` | yes | yes | ZIP | `history.read` | Explicit last/card/persona/lore selection; each selected source needs its own grant |
| `history.claimEvent` | yes | yes | ZIP | `events.chat.read` | Persisted once-only event claim; own results are refused |
| `history.propose` | yes | yes | ZIP | `history.write` | Owner-reviewed edit, draft alternative and conflict-safe undo |
| `history.card` | yes | yes | ZIP | `context.card.read` | Selected character text fields only |
| `history.persona` | yes | yes | ZIP | `context.persona.read` | Selected chat persona name and description |
| `history.lore` | yes | yes | ZIP | `context.lore.read` | Activated lore entries and resolved text from the application scanner |
| `history.events` | yes | yes | ZIP | `events.chat.read` | Post-save events, bounded cursor and gap indicator |
| `history.countTokens` | yes | yes | ZIP | — | Local text estimate, not a provider tokenizer |
| `history.sceneRead` | yes | yes | ZIP | `storage.read` | Own selected-chat key and package-wide scene revision |
| `history.sceneWrite` | yes | yes | ZIP | `storage.write` | Own selected-chat value, atomic compare-and-swap |
| `history.sceneExport` | yes | yes | ZIP | `storage.read` | Bounded selected-scene export page with revision and forward cursor |
| `history.sceneRestore` | yes | yes | ZIP | `storage.write` | Replace selected-scene keys with revision checking |
| `history.sceneDelete` | yes | yes | ZIP | `storage.write` | Delete one selected-scene key with CAS |
| `history.sceneClear` | yes | yes | ZIP | `storage.write` | Delete selected-scene data with CAS |
| `history.sceneMigrate` | yes | yes | ZIP | `storage.write` | Atomic key rename batch with collision rejection |

Manifest required/optional declarations are requests, not grants. The synthetic
fixture issues declared grants only after explicit risk acceptance. No such
automatic consent mechanism is introduced in the real application.

### Host-rendered UI attachments (section 4)

Document packages with `ui.panel` can call:

```js
await api.ui.attach({ id: 'summary', slot: 'composer', label: 'Scene summary',
  text: 'Current scene summary', order: 10 });
await api.ui.notify({ id: 'saved', label: 'Scene saved', text: 'The summary is ready.' });
```

Slots are `panel` (launcher outside manager), `message` (adjacent action),
`composer` (above input) and `settings` (own package details). Actions open
host-rendered dialogs by default; they do not pass message or composer contents to
the plugin or write history. Use the separately authorized
`messageActions` API when selected-message processing is needed.
`dialog({ id, label, text })` opens the same text surface immediately;
`detach(id)` removes an own attachment. Registering the same ID replaces it.
Order is ascending, then namespaced ID. Each instance has at most eight
attachments and eight notifications; labels are at most 80 characters and
bodies 8,192 characters. All text is literal, not HTML or Markdown.
Disable, grant replacement/revocation, safe mode and uninstall remove surfaces.
The existing isolated document panel is unchanged. For UI available with that
panel closed, register attachments in the package's independent handler.
Worker packages still cannot request `ui.panel`; the document risk consent and
runtime capability policy have not been widened. A narrow Chromium viewport
is tested, not a real phone. Server integration ZIP acceptance uses synthetic services; real-service acceptance remains open.

For an interactive inventory in chat, use a declaration in the independent
document package handler (not arbitrary HTML or an application React mount):

```js
await api.ui.attach({ id: 'inventory', slot: 'composer', presentation: 'inline',
  label: 'Inventory', text: 'Potion × 2',
  fields: [{ id: 'item', label: 'Item', value: 'Potion' }],
  actions: [{ id: 'use', label: 'Use item' },
    { id: 'draft', label: 'Prepare message', draftText: 'I use a potion.' }],
}, async (event, { signal }) => {
  if (signal.aborted) return;
  if (event.actionId === 'use') {
    await api.ui.notify({ id: 'selection', label: 'Selected item', text: event.values.item || 'No item' });
  }
});
```

The callback receives only `{ id, attachmentId, actionId, values }` containing
panel field values explicitly submitted by the user. Typing does not publish
events. IDs are unique within one declaration; up to eight fields and eight
actions, 512 characters per field, 4,096 per draft text, 12 KiB UTF-8 per declaration
(also subject to the existing 16 KiB RPC envelope). Only `composer` supports
`presentation: 'inline'`; other slots open dialogs. Notifications have no controls.
Only one invocation per attachment can be outstanding; repeated clicks cannot
queue duplicates. There are at most 64 outstanding events across the host.
Replacement/detach, lifecycle teardown, revocation and chat-selection changes
invalidate events. The callback's signal is checked by polling; authors must honor
it and use revision-bound storage APIs for mutations. Cancellation cannot roll back
an already completed mutation, nor does a UI click grant history/generation rights.

An action with `draftText` never invokes the callback. It opens a trusted review
showing the exact text and source; confirmation appends to the current draft using
the composer owner, only while the same selection and attachment remain valid.
Cancel changes nothing. No read/replace/clear/send API, DOM, URLs, CSS, selectors,
plugin-defined validators or automatic composer action is exposed. `dialog` can
declare controls, but callbacks are registered through `attach`; the simple pattern
above is preferred. Closing a dialog does not stop the package handler.

### Section 3 APIs and restart semantics

Installed ZIPs now support explicit `generation.generate({ ..., context: { last: 10,
card: false, persona: false, lore: false } })`. The exact materialized messages are
shown for consent; selected revisions are rechecked before dispatch and on completion.
Every selected source requires its own grant. The empty selection is refused.

`history.claimEvent(id, epoch)` is a durable once-only reservation across tabs and
server restarts. Own plugin results and stale events are refused. A reservation is
**not released on timeout**: an uncertain paid/write operation must not automatically
replay. Use a new owner-approved request ID after reconciliation. Claims are bounded
to 4,096 per package and are retained on update; quota exhaustion refuses new work.
Events themselves remain bounded in-memory with epoch/gap detection: after a restart,
reconcile a fresh history snapshot rather than assume an event replay exists.

`prompt.register({ id, priority }, value, historyRevision)` publishes a bounded static
snapshot through the canonical prompt compiler. It requires prompt.contribute and
history.read. Positions, budgets, ordering and skip diagnostics use existing prompt
contracts. Re-register after disposing the prior snapshot; edits invalidate it.
`tools.register({ id, definition, resultSchema }, handler)` runs in the sandbox with
a cancellation signal. Arguments/results are schema checked; canonical model call IDs
are deduplicated, durable reservations refuse uncertain cross-runtime replays, and
disable/revoke removes server registrations. Model output never grants capabilities.

`history.propose({ messageId, revision, text })` requires history.write and waits for
the owner's exact before/after review. The owner may cancel, insert a draft instead,
or confirm persistence. Undo is available for five minutes and refuses newer edits.
Scene key deletion, scene clearing and atomic rename migration use storage.write and
the package-wide scene CAS revision. Owner package export includes all scene data;
delete-data removes its scene file (recovery backups are deliberately retained).

`history.page({ limit: 10 })` reads the latest persisted messages, not the UI window.
Use `before` and `revision` for older pages. IDs/variant IDs enter namespaced JSONL
metadata on the first authorized history request; unrelated chats are not rewritten.
Message/chat revisions are SHA-256 fingerprints. Pages reject output over 12 KiB
instead of truncating it. `history.countTokens(text)` is an estimate, not a provider
tokenizer. Generation still includes only author-supplied instruction/messages.

`history.lore()` requires its own grant and returns activated entries with resolved
text from the application's existing scanner; inactive lore is not returned.
The same 12 KiB response budget applies. This is a selected-chat context scan, not
a guarantee of the exact next provider prompt (model budget/macros may differ).

Closing a document slot releases its runtime. Reopening resumes it only while the
owner's enable intent remains current. Explicit disable, safe mode, package update,
permission changes and faults clear that intent. This does not keep a document
handler running while its panel is closed; background separation remains pending.

`history.events(after, epoch?)` returns post-save metadata without chat text. Retain
the returned epoch with the cursor: an epoch mismatch reports a gap and restarts
the page at the new journal's beginning. An ahead cursor also reports a gap.
Identity-only migration and metadata-only saves do not publish message edits.
Its bounded server-memory journal is lost on restart: reread history on activation
and cursor gaps. New branch persistence emits `branch.created`; canonical main-chat
generation emits `generation.started/completed/cancelled/failed`, with completion
after persistence. Events contain no output text. Claim each event before automatic
work; polling alone does not confer ownership. Reconcile history after epoch gaps.

`history.sceneRead(key)` / `sceneWrite(key, value, expectedRevision)` share a package
namespace separated by selected chat. CAS conflicts never retry automatically.
Limits: 100 scenes, 32 keys/scene, 8 KiB/value, 2 MiB/envelope. The disk/restart/
export/restore load test covers 100 scenes × 100 compact items. `sceneExport(before)`
pages selected-scene keys within 10 KiB; compare revisions across pages and restart
on any change. `sceneRestore(values, revision)` replaces only the selected scene,
not other chats. RPC's 16 KiB request bound still applies; larger scenes must be
restored with individually checked `sceneWrite` operations. Management export includes
the complete scene envelope; delete-data removes the scene file, retaining backups.

Generation accepts `structured: { mode: 'validate-text', schema }` using the bounded
tool JSON-schema subset (2 KiB schema). This explicitly validates plain JSON text;
it does not automatically instruct the model. Invalid JSON, extra fields, coercion,
fenced JSON and truncated output fail with `PLUGIN_GENERATION_SCHEMA_INVALID`.
No paid retry occurs. `native` rejects before sending: this transport does not
advertise native schema support. Partial/failed tasks never authorize data updates.

While a task is retained (five minutes), its `requestId` is package-wide: a second
runtime using the same ID is denied rather than making another paid call or reading
the first runtime's output. Dispatch additionally uses the durable package reservation
ledger: reusing the request ID after restart is refused even after the task expires.

Prompt/tool server registrations expire after 15 seconds without a live host heartbeat.
An explicitly enabled runtime renews them every five seconds. Tab closure therefore
does not leave permanent model tools behind. Ordinary disable/revoke removes them
immediately. The two independent RP acceptance packages remain deferred by the owner.

### Context and Stop

Selected-chat reads return `{ selectionRevision, chat }`; `chat` is null or
`{ cardId, chatFile, loading, isGenerating }`. Stop uses the separate Stop permission;
neither operation reads messages or starts independent generation.

### Selected-message actions and independent generation

Installed worker and document packages can register up to eight actions:
`await api.messageActions.register({ id: 'summarize', label: 'Summarize message' }, handler)`.
The returned asynchronous function unregisters the action. The handler receives
only `{ id, role, text, variantId, revision }` and `{ id, signal }` for the invocation.
Return a string (at most 12 KiB UTF-8); the host presents it adjacent to the original
message as plain text, never writes history or replaces its text. Use the invocation
ID for request deduplication and pass its signal to independent generation.

`api.generation.generate({ requestId, instruction, messages, maxTokens, stream,
temperature?, stop?, connectionId?, modelId? }, { invocationId?, signal?, onChunk?, automatic? })`
returns `{ id, text, status: 'completed', finishReason, tokenUsage }`. Messages have
only `role` (system/user/assistant) and `content`. Explicit profile/model IDs are
opaque Hub IDs, not URLs. Omitting them proposes the current Hub profile/model;
the owner reviews the exact instruction/messages and selects a destination before
dispatch. No main history, card, memory, tools, system prompt or preset is added.
Global model/preset selection is unchanged. Unsupported parameters fail explicitly.

Streaming callbacks receive `(text, zeroBasedIndex)` in order. A rejected promise
may follow partial callbacks; never treat those fragments as a successful answer.
Use `signal` to cancel while awaiting consent or streaming; `generation.cancel(id)`
also cancels a known task. Neither stops chat generation or another plugin.
Errors have fixed codes `PLUGIN_GENERATION_NO_CONNECTION`, `DENIED`, `CONTEXT`,
`LIMIT`, `PROVIDER_LIMIT`, `TIMEOUT`, `INTERRUPTED`, `CANCELLED` (all prefixed
`PLUGIN_GENERATION_`). Unknown fields and invalid parameters return `INVALID`;
unsupported model parameters return `UNSUPPORTED`. Diagnostics contain no prompt,
provider URLs, headers or credentials.

Automatic calls require both generation permissions AND an owner approval of the
exact destination using the consent dialog. Approval lasts only for that runtime.
Revoke, disable, removal or target-chat changes cancel tasks; message edit/variant
changes cancel invocation-linked calls and reject late results. Repeat clicks while
an action is pending reuse its invocation. Repeating a request ID with changed
parameters is invalid. Retry deliberately with a new ID after a terminal failure.
Cancellation cannot refund already sent requests.

Limits: 32 messages, 12 KiB UTF-8 total instruction/content, 1–4096 output tokens,
temperature 0–2 subject to model support, four nonempty stop strings of at most 128
characters, 12 KiB output, two simultaneous calls/plugin and eight globally,
six dispatches/minute/plugin, conservative hourly reservation 32,768 tokens/plugin
(input UTF-8 bytes plus requested output tokens; no speculative refund).
Each runtime retains at most 64 request IDs for deduplication; restart the disabled
runtime after exhausting this session quota. The server retains at most 128 tasks
for five minutes, and keeps unsettled cancelled provider work charged to concurrency.
The server checks these before network dispatch. Owner tasks show source and Cancel.
Message identities are opaque **session-local** owner-issued values, not persisted
history keys. Reload, unloading a paginated message, branch/window replacement or
chat switch invalidates the snapshot; do not store it as a permanent reference.
The document dev fixture does not simulate independent providers or chat actions;
test the installed ZIP path. No complete translator plugin is shipped.

### Selected-chat subscription details

Selected-chat reads return `{ selectionRevision, chat }`; `chat` is null or
`{ cardId, chatFile, loading, isGenerating }`. A delivered snapshot may become stale.
Events are payload-free invalidations, not an initial event or event history.
Read again after subscribing and on each invalidation. Each RPC client currently
supports one selected-chat subscription and one theme subscription. The UI mount
helper owns the theme subscription; `usePluginTheme()` observes its document state
without requesting a second subscription.

Stop takes exactly `{ target: { cardId, chatFile }, selectionRevision }`. Read a
fresh snapshot for an explicit user action; the host also rejects stale/loading
targets and checks the separate Stop grant. `stopRequested` acknowledges admission,
**not persistence or rollback**. The chat owner handles its existing generation.

### Storage

Read and write resolve `{ revision, value }`. Missing key: `{ revision, value: null }`.
The revision covers the **whole plugin namespace**, not one key. Writes require
the last read revision; parallel/stale writes fail with `PLUGIN_STORAGE_CONFLICT`.
Read again/reconcile before retry, never silently overwrite. Keep an explicit
application schema version inside the value. Corrupt files fail closed, never
become empty notes.

For installer-managed changes, put `bookbound-package.json` at the ZIP root.
`dataVersion` starts at 1. When increasing it, supply a complete `migrations`
chain of consecutive steps using only `rename`, `remove` and `default`.
Each step may also contain `sceneOperations` using the same operation vocabulary.
These operations apply independently to every saved scene. Omission preserves its
keys. Code, grants, global data, scene data and `dataVersion` switch in one atomic
package envelope; a collision, incomplete chain, quota or write failure preserves
the prior envelope. Legacy separate scene files are imported on the first successful
scene write or package update and left untouched as recovery copies; once the
envelope contains scenes, those copies are never re-imported (including after delete).
The installer applies these operations without running plugin code. A failed
migration keeps the previous package and data intact.

Current limits: 8 KiB UTF-8 per JSON value, 64 KiB per namespace, 32 keys, depth 12,
4096 visited nodes, keys `[a-z][a-z0-9.-]{0,63}` with unsafe reserved names rejected.
JSON values must be finite and detached: no functions, getters, symbols, cycles,
Dates, sparse arrays, custom prototypes or paths. Fixture storage uses the existing
single-process file-mutation queue, required backups and atomic-write primitive.

Dev data is deliberately separate: an OS temporary synthetic directory keyed by
the project, or the explicit **trusted local test** environment variable
`NEXUSTAVERN_PLUGIN_FIXTURE_DATA`. Never point it at owner/application data. It
persists across panel/process restart. The HTTP fixture validates Host/Origin and
the one package identity; opaque documents cannot call it directly. This is not
production HTTP authorization: in-flight HTTP writes can finish after a local
grant revoke. For installed packages the server checks owner access, policy and
the runtime token before admitting storage writes.

### UI, theme and ownership

`@nexustavern/plugin-sdk/ui` exports only `Button`, `Input`, `Textarea`, `Switch`,
`Badge`, `Checkbox`, `mountPluginPanel` and `usePluginTheme`. These reuse existing
atoms, not an internal barrel. Import `ui.css` explicitly for the supported style
subset. Examples: `<Button emphasis="filled">`, `<Textarea id="note" label="Note">`,
`<Switch label="Compact layout" checked={value} onChange={setValue}>`.

`mountPluginPanel` owns exactly one root in the supplied document element, one
theme subscription and an error boundary. It transfers allowlisted current M3
colors, light/dark mode and reduced-motion state; it does not copy host CSS, fonts,
user settings or private customization. System font and SDK CSS are bundled.
Native DOM/custom CSS/hooks/portals are permitted **only in the plugin document**.
Overlays/dialogs cannot escape the iframe or cover the host. Use labels, visible
focus, keyboard navigation and native modal focus management; restore the trigger
on close. The host owns panel placement/outer size, not the plugin.

## Diagnostics and validation

- `PLUGIN_MANIFEST_INVALID`: check the reported field, JSON syntax, dotted ID and unique grants.
- `PLUGIN_PACKAGE_UNSUPPORTED`: remove unsupported required permissions; a type is not a grant.
- `PLUGIN_PACKAGE_SOURCE`: export `activate` and bundle all imports into the entry.
- `PLUGIN_IMPORT_UNRESOLVED`: check relative paths and install missing dependencies.
- `PLUGIN_PACKAGE_MIGRATION`: check each step from version 1 and storage quotas.
- `PLUGIN_ZIP_EXISTS`: move `plugin.zip` to your releases folder before trying again.

Errors have stable `code`; wire failures never contain raw source, parser details,
owner settings, provider secrets, stack or filesystem paths. The RPC client uses a
generic message and exposes the stable code. Handle rejected reads/writes/actions
and unsubscribe on disposal; ignore late UI results after unmount.

- `PLUGIN_PERMISSION_DENIED` / `PLUGIN_PERMISSION_REVOKED`: request/grant was not
  admitted or was revoked. Do not retry with another identity.
- `PLUGIN_CONTEXT_STALE` / `PLUGIN_COMMAND_TARGET_UNAVAILABLE`: read current selected target again.
- `PLUGIN_STORAGE_CONFLICT`: read/reconcile the newer namespace revision.
- `PLUGIN_STORAGE_INVALID`: preserve data; do not replace it with defaults.
- `PLUGIN_STORAGE_QUOTA` / `PLUGIN_STORAGE_REQUEST_INVALID`: reduce/repair the request.
- `PLUGIN_RPC_CLOSED`: this instance is no longer usable; explicitly re-enable.
- `PLUGIN_DOCUMENT_OPT_IN_REQUIRED`: only trusted host code can accept the risks.

`build` runs Vite in production mode, bundles dependencies and validates the result.
`validate` bounds manifest/assets, rejects symlinks and dependencies, parses ESM
in a subprocess **without evaluating it or loading dependencies**, and checks the
actual `activate` export name (not text in a comment/string). It links metadata
only for a module with no dependencies; it never reads/evaluates export values.
It reports `execution: "not-performed"`. A successful check is not a
security audit; dynamic-import detection is conservative and can reject code text
in strings/comments. The installer also checks ZIP structure, paths, size limits
and required capabilities against the selected runtime.

## Compact instructions for an AI author

1. Use only `react`, `react-dom` and public SDK entries; no application aliases or paths.
2. Start from Scene Notes, update the manifest ID/name and declare minimal permissions.
3. Keep one document React root and register cleanup; do not read parent DOM/storage.
4. Use explicit user actions, fresh target reads, namespace CAS and versioned JSON.
5. Build, run unit tests, validate, then test the actual fixture; repair reported codes.
6. Test scene switch after await, disable/restart, errors, themes, mobile, keyboard,
   focus and reduced motion. A build alone does not prove correct runtime behavior.
7. Ship only a self-contained prebuilt package. Never ask the installer to execute npm.

## PL5 contribution contracts (trusted host only)

The SDK declarations include `TrustedPluginContributionApi`, text stages,
provider-neutral prompt contributions and the bounded tool schema subset. They
describe an **explicitly injected trusted host adapter**, not extra methods on
the document/worker `PluginApi`. `definePlugin()` and isolated RPC do not supply
`api.text`, `api.prompt` or `api.tools`; declaring permissions does not make these
methods available. No contribution host, registry or grant API is exported by the SDK.
PL6 adds a fixed-operation server broker, not arbitrary server code execution.
Installed ZIP uses the restricted integrations API described below; installation never approves a connection.

At the trusted boundary, `text.register(stage, options, handler)`,
`prompt.register(options, handler)` and `tools.register(options, handler)` return
idempotent synchronous unregister functions owned by the instance lifecycle.
Handlers receive detached inputs plus `{ signal }`, never provider credentials
or a raw payload. Stage permissions are `text.display` (presentation only),
`text.permanent` (permanent and explicit edit), `prompt.contribute` (prompt text
and contributions), and `tools.execute` (tools). Grant replacement, revoke,
disable/safe mode and shutdown invalidate pending work and registrations.

Registration IDs match `[a-z][a-z0-9_-]{0,31}`; priorities are integers −1000…1000,
default 0. Execution is descending priority then lexical identity. Text/prompt
errors default to `skip`, or `fail` closes the operation with a fixed safe code.
Defaults are 64 registrations, 250 ms per handler, 2 seconds total, 256 KiB text
and 4096 contributed tokens. Trusted code is cooperative; these deadlines do not
preempt synchronous runaway code or roll back side effects.

Prompt results have `content`, `role`, `position`, `tokenBudget` and optional
model/mode filters and `conflictKey`; `depth` is required only at position `depth`
(0…100). Roles are system/user/assistant; positions are before-history,
after-history and depth. Content is at most 64 KiB, the individual token budget
is 1…4096, and the host estimator and available native context budget are binding.
Conflict keys use the registration-ID grammar; first accepted matching key wins.
Prompt compilation stays synchronous for existing callers. The shared async
preparation boundary evaluates native inputs once and feeds the canonical buckets
before history selection; preview is a separate inspection request, not a promise
that nondeterministic handlers produce the same text on a later generation.

Tools provide only a description and object-root `parameters`; names are generated
from plugin/registration identity and must fit 64 provider-safe characters.
Schemas allow object/array/string/number/integer/boolean, bounded enum/descriptions,
length/range limits and closed objects with explicit `required` arrays. Arrays
need `maxItems` ≤256. No refs, patterns, unknown keywords, coercion or executable
validators. Limits: depth 8, 256 nodes, 32 KiB schema, 64 KiB arguments/results;
the existing executor limits calls and rounds. Tools require the global switch
and live grants before transport, batch dispatch and replay. Tool failures use
the existing sanitized executor result, not arbitrary plugin exception text.

The repository's `tools/plugin-examples/memory-contribution` is a trusted host
example, not an installable extension.

## PL6 fixed server integrations

The owner approved constrained fixed operations **without arbitrary third-party
Node.js execution**. Installed worker/document ZIP exposes
`integrations.start({ operation, requestId })`, `poll(id)` and `cancel(id)`.
No connection reference or approval authority enters the sandbox. The host displays
the plugin ID, fixed operation, logical request ID and configured connections.
The owner approves every read; ComfyUI submission additionally requires owner-entered
prompts and the explicit **Confirm job submission** action. The configured workflow
and credentials remain server-owned. Status includes awaiting-consent/running/completed/
failed/cancelled and bounded results. No automatic approval or network retry occurs.

Trusted server composition may inject `ServerPluginIntegrationApi`:
`execute({ connection, operation, requestId })` and `cancel(requestId)`. The public
SDK exports shared operation vocabulary, request validation and safe diagnostics,
never runtime construction, grants, connection creation or approval.

Operations: `service.health`, `api-hub.models`, `comfyui.status`, `comfyui.submit`.
The server checks separate external read/local read/local submit grants and an
exact approved connection for the actual plugin version/instance. Connection
references are opaque and server credentials never enter the plugin API. Requests
cannot choose URLs, headers, workflow, plugin ID, chat or arbitrary parameters.
The owner-configured ComfyUI submission requires separate exact one-shot consent;
a tool call is **not consent**. Concurrent duplicate request identities share work;
conflicting operations/instances fail. Side-effect tombstones prevent automatic
replay after restart; errors/Stop/timeout never imply remote rollback.

Supported ZIP adapters are direct OpenAI-compatible API Hub model reads and the
configured local ComfyUI status/workflow submission. `service.health` remains
trusted-composition only. No URL, headers, workflow, or chat context arguments exist.
Disable, grant replacement/revocation, runtime closure and safe mode cancel bindings;
server guards recheck package authorization every 100 ms during work. Approval and
dispatch recheck it synchronously. Restart requires fresh consent. Runtime budgets
include 128 review tasks globally, 32 browser tasks per instance, 16 pending
executor operations globally, 4 per plugin and 30 operations/minute per plugin.
Completed browser tasks remain visible until dismissed; reviews expire after five minutes.
Read/submission grants do not authorize arbitrary networking. Runtime budgets
and durable side-effect tombstones apply; a submitted job may survive cancellation.

The repository's `tools/plugin-examples/service-integration`
is a trusted server example, not an installable extension. See
`server/services/pluginIntegrationREADME.md` for transport limits and test scope.

## Security limitations

The iframe uses an opaque origin, `sandbox="allow-scripts"`, fixed hashed bootstrap,
private bounded MessagePorts, restrictive CSP and Permissions Policy. It does not
have host DOM/storage, credentials, raw HTTP APIs or same-origin privileges. Normal
network/resource/form/worker paths are denied; a second document load terminates
the host channel. **Self-navigation can still send an initial outbound request
before detection.** CSP is not a complete navigation firewall. Arbitrary DOM code
may exhaust browser resources or stall a shared renderer thread; a parent watchdog
cannot reliably preempt it. Heartbeats are liveness hints, not authority or CPU quotas.

Do not expose secrets/history to document panels or advertise them as equivalent
to the worker-only boundary. Only the owner can approve document risks and enable
installed code; paired clients cannot. Chromium tests and emulation do not establish
other browser engines, OSs, physical phones/LAN/tunnel or manual acceptance.
