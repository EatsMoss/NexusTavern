# Rich message renderers (installed runtime)

## Native buttons

Independent document handlers and active document clients can register host-rendered buttons
(installed worker-only packages do not currently admit `ui.panel`):

```js
const remove = await api.ui.registerButton({
  id: 'inventory', location: 'chat.header', icon: 'sparkles',
  label: 'Inventory', tooltip: 'Open inventory', badge: 3, order: 10,
}, async (context, { signal }) => {
  signal.throwIfAborted();
  await api.ui.openModal({ id: 'inventory', title: 'Inventory', size: 'lg' });
});
api.onDispose(remove);
```

Locations: `composer.toolbar`, `chat.header`, `message.actions`, `character.header`,
`navigation.rail`, `floating.fab`. Buttons follow native actions, sorted by ascending
`order`, then stable plugin/button ID. Icons accept native icon names or short text/emoji.
IDs match `[a-z0-9_-]{1,64}`; labels are up to 80 characters, tooltips 256, icons 32,
badge strings 16; order is an integer from −1000 to 1000. Up to 16 registrations per
plugin, 128 globally, and 64 outstanding clicks prevent unbounded resources.

Requires `ui.panel`. A message click additionally requires `messages.selected.read`
and supplies only `{ message: { id, role, text, variantId, revision } }` (256 KiB text
safeguard). Other clicks supply `{ location, selection }`, with the current selection
or `null`. Clicks are delivered directly over the lifecycle-owned queue, without an
intermediate dialog or polling while idle. Duplicate pending clicks are rejected.
Chat/source changes invalidate pending clicks; the callback's signal reports cancellation.
Use `await api.ui.unregisterButton(id)` or the returned asynchronous idempotent disposer.
Disable, revoke and document-surface closure remove registrations automatically.
Register shared buttons in the independent handler rather than every document surface;
duplicate IDs across surfaces are rejected. Installed document modals still require a
declared `chat.modal` surface and an independent handler.

## Message Islands

A document package with an independent handler can return `{ html, css, island: true }`
from its handler's renderer. The host keeps the sanitized HTML visible and mounts the
installed client entry in a separate opaque iframe alongside it. No script from message
HTML is executed. `text.display`, current `ui.panel`, and explicit document-risk opt-in
are required; worker-only packages cannot mount islands.

```js
// Installed document client entry (the handler registers the renderer).
export function activate(api, root) {
  if (api.ui.surface !== 'message.island') return;
  const button = document.createElement('button');
  button.textContent = `Inspect ${api.ui.message.role}`;
  button.onclick = () => {
    button.textContent = api.ui.message.text;
  };
  root.append(button);
  api.onDispose(() => { button.onclick = null; });
}
```

`api.ui.message` is a frozen projection of `{ id, role, text, variantId, revision,
rendererId }`; IDs are opaque, not internal card IDs. Each view owns at most one iframe.
Unmount, source/chat changes, renderer removal, permission revocation, disable and safe
mode abort and remove it, including startup races. Failures leave the sanitized HTML
fallback intact. Supply non-empty sanitized HTML as the required fallback; an empty
sanitized result retains native rendering instead of mounting an island.
Island height is bounded to 32–240 px, with internal scrolling.
The existing document CSP, RPC budgets and document-mode risk limitations apply;
this is not worker-grade protection from main-thread runaway or self-navigation.

The SDK dev-host includes an editable **Synthetic message preview** using the installed
package host, independent handler, renderer queue, sanitizer, scoped CSS, action RPC
and isolated Message Islands. No real chat/history data is used by this preview.

Worker clients and independent document handlers can register presentation-only renderers:

```js
const unregister = await api.messages.registerRenderer({ id: 'dice', priority: 10 }, (message, { signal }) => {
  signal.throwIfAborted();
  if (!message.text.startsWith('/roll')) return null;
  return {
    html: '<p class="roll">Dice result</p><button data-plugin-action="roll" data-plugin-payload=\'{"sides":20}\'>Roll again</button>',
    css: '.roll { color:var(--text); padding:4px; }',
  };
});
const unsubscribe = api.messages.onMessageActionClick(async ({ messageId, rendererId, action, payload }, { signal }) => {
  signal.throwIfAborted();
  if (rendererId === 'dice' && action === 'roll') {
    await api.ui.notify({ id: 'roll', label: 'Dice', text: `${messageId}: d${payload.sides}` });
  }
});
api.onDispose(() => { unsubscribe(); return unregister(); });
```

Requires `text.display`; action dispatch additionally requires current `ui.panel`. The host
supplies only `{ id, role, text, variantId, revision }` from a visible native message (up to 256 KiB
text), not attachments, metadata, reasoning or history. Streaming, image and plugin messages
retain native rendering. Source text, copy/export/edit and saved history are not modified.
The existing string `text.display` pipeline remains the fallback.

Renderers run by descending priority (−1000…1000), then stable plugin/renderer ID;
first non-null result wins. Failure, cancellation, timeout (1500 ms per renderer), invalid
markup/CSS or empty sanitized output falls back to native rendering. The private queue is
bounded to 128 tasks, with 64 registrations globally and 8 per plugin. Views hold their
result until unmount/source change/revocation; actions are serialized per view and time out
after 1500 ms. Action callbacks cannot perform generation under a message-action invocation.
Asynchronous callbacks must observe `signal`; no provider request is implicitly authorized.

Return `{ html, mode: 'append' }` to add a widget below the native Markdown, or
`mode: 'prepend'` to place it above. Omitted mode defaults to `replace`, retaining
the existing replacement behavior. `{ appendHtml, css?, island? }` and
`{ prependHtml, css?, island? }` are shorthand forms; do not combine aliases with
`html`, with each other or with a conflicting mode. Native content remains outside
the widget's CSS/action scope. The first successful renderer still wins; modes do
not combine multiple plugins' results.

HTML ≤256 KiB, CSS ≤64 KiB, ≤2048 DOM nodes. Safe HTML and limited inline SVG are sanitized
with DOMPurify; scripts, URLs, images, form controls, inline styles, IDs and owner attributes
are removed. Use buttons with `data-plugin-action` and JSON `data-plugin-payload` (≤4 KiB,
depth ≤8, no prototype keys). CSS supports tag/class descendant and child (`>`) selectors,
hover/focus/active, first/last/nth-child states, local positioning and z-index, gradients,
shadows, filters, grid fractions, transforms and transitions, plus local custom properties.
No at-rules, URL functions, escapes, arbitrary selectors or fixed positioning are allowed.
Use literal `static`, `relative`, `absolute` or `sticky` for position, not a variable.
Every rule is scoped
to both plugin identity and the particular view token. Invalid CSS fails closed.

SDK dev also supports chat surfaces/modal, Send interception, prompt compilation,
tool calls and scene storage. Generation and endpoint approval produce synthetic
responses only; real provider/network integration still needs installed-runtime tests.

## Full starter and AI authoring

Run `nexustavern-plugin create my-plugin --template full` (or `init my-plugin --template full`)
beside the versioned SDK archive. The template contains independent UI/handler entries,
scene-note tools, dynamic prompts, a local Send command, a model picker and Message Islands.
Run its unit tests and use the simulator's Send, Compile prompt, Invoke tool and Approve
synthetic requests controls. `build`, `validate` and `zip` never evaluate plugin code.
CLI errors include field/import details and repair hints when available.
`AI_AUTHORING_GUIDE.md` explains safe patterns; generated `LLMS.txt` includes that guide
and complete current API/UI declarations in one file.

Synthetic scene data is in memory and follows the selected fixture chat; reloading the
dev host resets it. Global fixture storage remains separate and persistent. History,
lore/events and provider results are synthetic, not proof of server/provider parity.
The shared RPC client's background polls are spaced at 150 ms so combined prompt/tool/
before-send/renderer registrations stay within the unchanged broker request budget.

# NexusTavern plugin SDK (experimental)

## Document surfaces

Document manifests may declare a unique `surfaces` list containing `settings`,
`chat.sidebar`, `chat.drawer`, `chat.composer.bar`, `chat.header.hud`, `chat.modal`, `chat.overlay`.
Omitted or empty lists default to `settings`. Declare `ui.panel` in required or
optional permissions; declarations do not grant it or enable the plugin.
Non-settings locations require an independent `handler` (also supported in a
matching legacy package descriptor). Worker packages cannot declare surfaces.

The installed package host supports independent document sessions per location,
with the same bundled client entry and one background handler. Document entries
can read `api.ui.surface` to select their local component. Closing one location
aborts only its session and removes its runtime subscriptions; disable, revoke,
package replacement and safe mode stop all sessions. The UI's existing settings
slot remains compatible. AppShell mounts `chat.header.hud` above the chat and
`chat.composer.bar` above the composer. These compact locations auto-resize within
32–240 px; larger content scrolls inside the iframe. The resize observer is
throttled and its messages are bounded and validated by the host.

`chat.sidebar` / `chat.drawer` expose owner-controlled Open/Close buttons beside
the chat on desktop and below the feed on narrow screens. `chat.modal` opens only
on a plugin request using the host's accessible Modal, including Escape
and mobile back handling. Open locations share storage/runtime messages with the
independent handler; a closed location has no running document session.
`chat.overlay` mounts immediately while the document plugin is active on a chat screen,
without an Open button. Its transparent iframe fills the viewport above panels and
below system modals. Pointer events pass through by default; use
`await api.ui.setOverlayInteractive(true)` to receive clicks, then restore `false`
when the interaction ends. This requires the existing `ui.panel` grant and a declared
`chat.overlay` surface. Closing the surface, stopping its owning runtime, closing its
RPC channel or revoking the grant clears interactive mode. Document runtime risks
and the existing explicit opt-in still apply; the overlay is not a worker sandbox.

`await api.ui.openModal()` opens your declared `chat.modal` with the installed
document entry. It requires the current `ui.panel` grant and an independent handler;
it accepts an optional `{ id, title, size }` descriptor (`size`: `sm`, `md`, `lg`, `xl`).
Defaults are `default`, the package name and `md`. No HTML or target package is accepted.
Repeated identical calls are idempotent; another package's open modal returns `PLUGIN_UI_SURFACE_BUSY`.
`api.ui.modalId` identifies the current named window. Document modal runtimes initialize
it before activation; `api.ui.subscribeModal(listener)` observes subsequent changes.
`await api.ui.closeModal()` closes only this package's modal.
The owner closes it with Escape, mobile back or the existing close button.
Closing stops only that document session; disable, grant revocation, replacement
and safe mode close it and prevent stale callers reopening it. The returned promise
acknowledges the request, not document readiness or the eventual owner close.
The modal is mounted when the chat surface UI is present. The synthetic SDK dev
host uses these same programmatic modal, rich renderer and Message Island contracts.
Document-mode security limitations apply to every location.

## UI ↔ background handler synchronization

`api.events.onStorageChanged(listener)` subscribes to successful local storage
mutations of this package and requires `storage.read`. It returns an async
unsubscribe function. Events contain `{ scope: 'global' | 'scene', key, revision }`,
never stored values. Scene events also contain `target: { cardId, chatFile }`;
`key` is `null` for whole-scene restore, clear or migration. Failed CAS writes,
stale selected-chat requests and reads do not emit events. Read current state
again using `storage.read` or `history.sceneRead`; revisions support deduplication.

`api.runtime.onMessage(listener)` returns an async unsubscribe function.
`await api.runtime.sendMessage(payload)` broadcasts detached JSON to other active
runtime instances of the same package, excluding the sender. There is no reply,
queue, replay, network access or delivery to another plugin. Use an application
request ID in your payload when implementing request/reply. JSON uses the same
8 MiB safeguard as storage values. Multiple listeners are supported and isolated.

Subscriptions are removed when their worker/panel closes, permissions are revoked
(storage events), the package is disabled/replaced or safe mode stops execution.
Closing a document panel leaves its independent handler running; reopening creates
a fresh message endpoint. Notifications are local to this host/tab, not cross-tab
or server-originated changes. The synthetic SDK document host supports global
storage notifications; it does not simulate an independent background handler.

Use this **React + ESM SDK** to build extensions for NexusTavern. **Installing
or updating a package does not run its code.** The owner enables it separately
in **Plugins → Manage extensions**.

Both `worker` and `document` can read selected-chat status (not messages),
subscribe to changes and request Stop with the corresponding grants. With separate
permissions they can register user-selected-message actions and request independent
API Hub generation after exact data/destination consent. Only
`document` supports React panels, custom CSS and plugin storage. Its panel runs
while open and requires separate risk acceptance (see Security limitations).

## Plugin-local model selection

`await api.generation.listTargets()` requires `generation.request` and returns
`{ connectionId, connectionName, protocol, modelId, modelName, isCurrent }[]`.
The read-only catalog contains no API keys, URLs or connection configuration;
an empty hub returns `[]`. Runtime closure, safe mode and grant revocation deny
access, including late responses. Listing does not need a selected chat, create
a generation task, dispatch a provider request or change the active chat model.
The standalone SDK dev fixture does not yet simulate generation targets.

Import `PluginModelPicker` from `@nexustavern/plugin-sdk/ui`. It is controlled:
pass `targets`, `value` (`{ connectionId, modelId } | null`) and `onChange`.
It groups models by connection, marks the active target and disables itself for
an empty catalog. Refresh the catalog when reopening your panel; a removed
selection displays the placeholder without silently selecting another model.

```jsx
import React, { useState } from 'react';
import { mountPluginPanel, PluginModelPicker, Button } from '@nexustavern/plugin-sdk/ui';
import '@nexustavern/plugin-sdk/ui.css';

export async function activate(api, root) {
  const targets = await api.generation.listTargets();
  function Panel() {
    const [selection, setSelection] = useState(null);
    const [busy, setBusy] = useState(false);
    const [output, setOutput] = useState('');
    const generate = async () => {
      if (!selection || busy) return;
      setBusy(true);
      try {
        const result = await api.generation.generate({
          requestId: crypto.randomUUID(), instruction: 'Summarize the supplied text.',
          messages: [{ role: 'user', content: 'Text to summarize' }],
          maxTokens: 256, stream: true, target: selection,
        });
        setOutput(result.text);
      } catch (error) { setOutput(error.message); }
      finally { setBusy(false); }
    };
    return <section>
      <PluginModelPicker targets={targets} value={selection} onChange={setSelection} disabled={busy} />
      <Button disabled={!selection || busy} onClick={generate}>Summarize</Button>
      <output>{output}</output>
    </section>;
  }
  await mountPluginPanel(api, root, Panel);
}
```

Do not dispatch until your plugin has an explicit selection (or deliberately
omit both IDs to use the active target). `generation.request` still requires
owner consent before a paid request. `automatic: true` additionally requires
`generation.automatic` and prior owner approval of the exact package destination;
listing and choosing a model do not grant that approval.

Use `target: { connectionId, modelId }` or `target: 'active'` in generation requests.
`'active'` resolves on the server when the task is first reviewed; retrying the
same `requestId` does not retarget an existing task after the active model changes.
The object requires both nonempty IDs (at most 256 characters each). Do not mix
`target` with top-level `connectionId` / `modelId`: ambiguous requests are rejected,
even if the values agree. The legacy top-level fields remain supported. Missing
or removed targets fail before provider dispatch; owner consent still governs
the final destination. The alias is normalized to legacy fields for idempotency,
so equivalent alias/legacy requests with the same `requestId` reuse the same task.

## Quick start

### Read/modify/write helpers

`await api.storage.update(key, updater)` and
`await api.history.sceneUpdate(key, updater)` read the current snapshot, await
`updater(value)` and write using its revision. Returning `undefined` skips the
write and returns the original snapshot. Only CAS conflicts are retried (four
retries after the initial attempt); permission, transport and callback errors
propagate. Keep updaters free of external side effects because they may run again.
Both helpers require the existing storage read/write grants. Scene storage follows
the selected chat; these helpers add no new RPC authority or server operation.

Target: NexusTavern 0.7.0-beta, manifest 1, Plugin API 1.0, SDK 0.1.0-experimental.2.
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

The CLI itself works from any directory; only the npm command above needs the
correct path to the archive used to install/execute the CLI. `create` and `init`
copy the installed SDK into `sdk/` and use `file:./sdk`, without searching the cwd
for an archive. Keep `sdk/` and the generated lockfile in the project; use `npm.cmd ci` on
subsequent machines. The template pins React/React DOM 19.3.1 and Vite 6.4.6.
Maintainers only: after `npm ci` at the application root, run
`npm pack ./tools/plugin-sdk --pack-destination .` to produce the archive.

### Minimal document project

Keep the generated `package.json` and `sdk/`. Replace `src/index.jsx` with the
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
For dual-entry packages, `dev` cleans `dist` once at startup, then independently
watches UI and handler without deleting the other bundle. Either entry rebuild
updates the fixture version; shared imports rebuild both entries. The package
endpoint returns `503 PLUGIN_FIXTURE_BUILDING` while a watched build is active.

### Distribution

Run `npm.cmd run zip` to rebuild, validate and write `plugin.zip` in the project
root. Re-running `zip` atomically replaces an ordinary project-local `plugin.zip`
only after the new package validates; symlinks/directories are refused. `validate` checks the
last build without rebuilding. The same installer parser checks both commands,
including required permissions. Migrations are tried on an empty namespace;
only the actual update can check conflicts with existing data.

Limits: 100 MiB ZIP, 250 MiB unpacked, 2048 entries, 32 MiB per file/bundle
(worker/handler JS, document JS and CSS). Standard ZIP ut/ux metadata is accepted;
ZIP64, links, encryption and path overrides are rejected. Without an explicit descriptor,
required `ui.panel` selects document; otherwise the installer selects worker.
Workers export `activate(api)` without an element or CSS. The React dev fixture
is for document panels, not a worker emulator.

Distribute a ready ZIP with `manifest.json` at its root and the bundled entry
at the path declared in the manifest (Scene Notes uses `dist/plugin.js`).
Include `dist/plugin.css` beside that entry for the starter's document panel.
The generated ESM includes one plugin-owned React/React DOM copy and dependencies;
it has no bare/dynamic imports and requires no SDK source, Vite server or end-user
build. CSS is local to the document.
Declare `runtime`, `handler`, `dataVersion` and `migrations` directly in `manifest.json`.
Legacy `bookbound-package.json` (packageVersion 1) remains readable; duplicate fields
must agree, otherwise validation refuses the package. `surfaces` and `connections`
are reserved empty arrays until their APIs are implemented, not silently accepted features.
Document ZIPs may declare `handler: "dist/handler.js"` with `runtime: "document"`. Bundle that entry
as self-contained ESM exporting `activate(api)`, with no CSS/imports and at most
32 MiB. The CLI builds `src/index.{jsx,tsx,js,ts,mjs}` and, when declared,
`src/handler.{jsx,tsx,js,ts,mjs}` independently to the declared files directly under
`dist/`; no shared chunks or external imports. The packer includes both and installation validates them without evaluation.
Passive image/font/audio/video/JSON/WASM/binary files under `dist/assets/**` are
included recursively, with path/link/size checks. Executable JS/HTML assets remain
rejected. Vite library imports inline assets; explicit quoted package-relative
image/font references and CSS `url()` values are embedded as data URLs in document
panels. This does not expose fetch, filesystem, script loading or a network proxy;
JSON/WASM/binary assets are retained but do not introduce a new loader API.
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
| `connections.listTargets` | yes | yes | ZIP | `connections.endpoint.invoke` | Safe API Hub connection IDs and labels; no configuration or keys |
| `connections.request` | yes | yes | ZIP | `connections.endpoint.invoke` | Owner review with persistent per-plugin connection consent; bounded response and SSE fragments |
| `connections.cancel` | yes | yes | ZIP | `connections.endpoint.invoke` | Own endpoint task cancellation; no rollback |
| `http.listTargets` | yes | yes | ZIP | `network.configured` | Configured plugin connector IDs and labels only |
| `http.request` | yes | yes | ZIP | `network.configured` | Owner-configured connector with persistent per-plugin consent |
| `http.cancel` | yes | yes | ZIP | `network.configured` | Own configured endpoint task cancellation; no rollback |
| `context.getSelectedChat` | yes | yes | ZIP | `context.chat.read` | Selection revision, identity and status; no messages |
| `events.subscribeSelectedChat` | yes | yes | ZIP | `context.chat.read` | Registers a payload-free invalidation listener |
| `chat.onBeforeSend` | yes | yes | ZIP | `messages.send.intercept` | Transform/cancel Send before attachment upload/save; return `promptInjections` (also requires `prompt.contribute`) for server-authorized one-shot prompt contributions; one listener per runtime |
| `chat.onMessage` | yes | yes | ZIP | `events.chat.read` + `history.read` | Final persisted active-chat messages via push; own edits excluded by default; synchronous disposer |
| `events.onStorageChanged` | yes | yes | ZIP | `storage.read` | Successful local own-package storage mutations; metadata only |
| `runtime.sendMessage` | yes | yes | ZIP | — | Detached JSON to other active own-package endpoints, excluding sender |
| `runtime.onMessage` | yes | yes | ZIP | — | Lifecycle-bound listener for own-package messages |
| `commands.stopSelectedChatGeneration` | yes | yes | ZIP | `commands.chat.generation.stop` | Target + revision; requests cancellation of the main generation |
| `storage.read` | yes | yes | ZIP | `storage.read` | Own key → JSON and namespace revision |
| `storage.write` | yes | yes | ZIP | `storage.write` | Key, JSON and revision; persists an atomic update |
| `storage.update` | yes | yes | ZIP | `storage.read + storage.write` | Client CAS helper, fresh reads and up to four conflict retries |
| `ui.getTheme` | no | yes | ZIP | `ui.panel` | Panel theme tokens, mode and reduced motion |
| `ui.registerButton` | no | yes | ZIP | `ui.panel` | Registers a native button in six slots; message clicks also require messages.selected.read |
| `ui.unregisterButton` | no | yes | ZIP | `ui.panel` | Removes own native button and cancels its queued clicks |
| `ui.openModal` | no | yes | ZIP | `ui.panel` | Opens the package's declared named chat.modal; installed independent document handler required |
| `ui.closeModal` | no | yes | ZIP | `ui.panel` | Closes only this package's modal |
| `ui.setOverlayInteractive` | no | yes | ZIP | `ui.panel` | Toggles pointer events for the declared transparent chat.overlay; false by default |
| `ui.modalId` | no | yes | ZIP | `ui.panel` | Read-only current named modal identity |
| `ui.subscribeModal` | no | yes | ZIP | `ui.panel` | Observes named modal changes and closure |
| `ui.subscribeTheme` | no | yes | ZIP | `ui.panel` | Registers a theme invalidation listener |
| `ui.attach` | no | yes | ZIP | `ui.panel` | Registers or replaces bounded host-rendered text, fields and actions at panel/message/composer/settings |
| `ui.detach` | no | yes | ZIP | `ui.panel` | Removes own attachment by ID |
| `ui.dialog` | no | yes | ZIP | `ui.panel` | Opens a bounded host dialog with source attribution |
| `ui.notify` | no | yes | ZIP | `ui.panel` | Publishes an own dismissible text notification |
| `text.register:display` | no | no | core | `text.display` | Changes rendered text only |
| `text.register:permanent` | no | no | core | `text.permanent` | Transforms text before persistence |
| `text.register:edit` | no | no | core | `text.permanent` | Transforms an explicit edit before saving |
| `text.register:prompt` | yes | yes | core | `prompt.contribute` | Trusted host transformation; not ZIP text RPC |
| `prompt.register` | yes | yes | ZIP | `prompt.contribute` | Bounded chat-bound text; optional strict revision; additionally requires history.read |
| `prompt.registerDynamic` | yes | yes | ZIP | `prompt.contribute` | Sandbox callback at prompt preparation; additionally requires history.read |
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
| `messages.registerRenderer` | yes | yes | ZIP | `text.display` | Visible native message presentation only; bounded sanitized HTML/CSS, no history mutation |
| `messages.invalidate` | yes | yes | ZIP | `text.display` | Re-project visible messages after async cache or state updates |
| `messages.onMessageActionClick` | no | yes | ZIP | `ui.panel` | Only own current rich view; also requires its renderer text.display lease |
| `generation.generate` | yes | yes | ZIP | `generation.request` | Independent approved model request; stream, status and usage |
| `generation.listTargets` | yes | yes | ZIP | `generation.request` | Read-only safe connection/model catalog; no provider dispatch or global selection changes |
| `generation.cancel` | yes | yes | ZIP | `generation.request` | Cancels only own independent task; no cost rollback |
| `generation.generate:automatic` | yes | yes | ZIP | `generation.automatic` | Additional permission AND persistent owner-approved exact profile/model for this package |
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
| `history.sceneUpdate` | yes | yes | ZIP | `storage.read + storage.write` | Client selected-scene CAS helper, up to four conflict retries |
| `history.sceneExport` | yes | yes | ZIP | `storage.read` | Bounded selected-scene export page with revision and forward cursor |
| `history.sceneRestore` | yes | yes | ZIP | `storage.write` | Replace selected-scene keys with revision checking |
| `history.sceneDelete` | yes | yes | ZIP | `storage.write` | Delete one selected-scene key with CAS |
| `history.sceneClear` | yes | yes | ZIP | `storage.write` | Delete selected-scene data with CAS |
| `history.sceneMigrate` | yes | yes | ZIP | `storage.write` | Atomic key rename batch with collision rejection |

Manifest required/optional declarations are requests, not grants. The synthetic
fixture issues declared grants only after explicit risk acceptance. In the real
application grants and persistent owner consents remain separate controls.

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
(also subject to the 16 MiB RPC envelope). Only `composer` supports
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

`prompt.register({ id, priority, strictRevision? }, value, historyRevision?)` publishes a bounded static
contribution through the canonical prompt compiler. It requires prompt.contribute and
history.read. Positions, budgets, ordering and skip diagnostics use existing prompt
contracts. By default it is bound to the selected chat, not its message count: Send and
history edits do not invalidate it, even when a revision is supplied. Set
`strictRevision: true` and supply a history revision for an exact snapshot; any history
change then skips that contribution. Re-register after disposing the prior contribution
to update its value. Missing chats, revocation and runtime closure still prevent use.

`prompt.registerDynamic({ id, priority?, errorPolicy? }, async (ctx, { signal }) => valueOrNull)`
registers a sandbox callback invoked during canonical prompt preparation. It requires
both prompt.contribute and history.read and is bound to the chat selected at registration.
`ctx` contains target, model, mode, contextTokens and `history: { revision, messages }`;
messages contain only role/content from the persisted chat, including the newly saved
user message. It does not expose credentials, provider payloads, card or lore data.
Return a positioned contribution (the same validation/budgets as static registration),
or null to contribute nothing. The callback is a preparation hook, not an event or an
exactly-once side-effect handler: preview, retry or another model can invoke it again.
Keep it fast and observe signal; existing per-hook and total preparation deadlines apply.
Errors/timeouts appear in pluginTrace (skip by default; errorPolicy: 'fail' stops preparation).
Dispose the returned async function to unregister; disposal/timeout/Stop/runtime closure
cancel queued work and late results cannot affect the prompt. The current RPC size guard
still applies to the history snapshot; the quota update is a separate foundation step.

```js
const remove = await api.prompt.registerDynamic({ id: 'turn-memory' }, async (ctx, { signal }) => {
  signal.throwIfAborted();
  const lastUser = ctx.history.messages.findLast((message) => message.role === 'user');
  if (!lastUser) return null;
  const inventory = await api.history.sceneRead('inventory');
  signal.throwIfAborted();
  return { content: `Party inventory: ${JSON.stringify(inventory.value)}`, role: 'system',
    position: 'before-history', tokenBudget: 200 };
});
api.onDispose(() => remove());
```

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
Message/chat revisions are SHA-256 fingerprints. Pages accept up to 500 messages
and reject output over 8 MiB
instead of truncating it. `history.countTokens(text)` is an estimate, not a provider
tokenizer. Generation still includes only author-supplied instruction/messages.

`history.lore()` requires its own grant and returns activated entries with resolved
text from the application's existing scanner; inactive lore is not returned.
The same 8 MiB response safeguard applies. This is a selected-chat context scan, not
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
Limits: 100 scenes, no key-count quota, 8 MiB/value, 32 MiB/scene and
256 MiB/envelope. The disk/restart/
export/restore load test covers 100 scenes × 100 compact items. `sceneExport(before)`
pages selected-scene keys within 8 MiB; compare revisions across pages and restart
on any change. `sceneRestore(values, revision)` replaces only the selected scene,
not other chats. RPC's 16 MiB request bound still applies; larger scenes must be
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
exact destination using the consent dialog. Approval is saved per package and survives
runtime/server restart. It does not authorize a different profile/model or replace grants.
Revoke, disable, removal or target-chat changes cancel tasks; message edit/variant
changes cancel invocation-linked calls and reject late results. Repeat clicks while
an action is pending reuse its invocation. Repeating a request ID with changed
parameters is invalid. Retry deliberately with a new ID after a terminal failure.
Cancellation cannot refund already sent requests.

Technical safeguards: 4096 messages, 8 MiB UTF-8 total instruction/content,
32 MiB output, 128 MiB retained request/output bytes across the server service,
and four actual simultaneous provider calls globally (including across plugins/tabs).
`maxTokens` accepts any positive safe integer; the chosen provider/model remains
authoritative. There is no minute throttling or hourly usage reservation.
Temperature is 0–2 subject to model support; four nonempty stop strings of at most
128 characters remain supported. Polling pages contain up to eight Unicode-safe
chunks of at most 32,768 characters, with at most 262,144 chunks per task.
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

For installer-managed changes, put `dataVersion` and `migrations` in `manifest.json`.
The legacy ZIP-root `bookbound-package.json` form below remains compatible.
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

Current safeguards: 8 MiB UTF-8 per JSON value, 64 MiB per namespace, no key-count
quota, depth 64, 1,048,576 visited nodes, keys `[a-z][a-z0-9.-]{0,63}` with unsafe reserved names rejected.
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

## Message push and background edits

`const unsubscribe = api.chat.onMessage(handler, { includeOwn: false })` requires
`events.chat.read` and `history.read`. It skips existing history on subscription
and chat switch, then pushes final persisted user/assistant messages, not streaming
chunks. The callback receives id, role, text, variantId, revision, chatFile, cardId
and sourcePluginId. Own edits are excluded by default. One listener per RPC client
is supported. Register the synchronous idempotent disposer with `api.onDispose`.
The host reads bounded journal pages internally; plugin authors need not poll.
Revocation and runtime/channel closure release subscriptions. Journal gaps reset
the cursor rather than replaying stale messages.

History review can save “Always allow background message edits from this plugin”.
Later `history.propose` commits without a diff modal, with unchanged revision checks
and Undo. Read a fresh `history.page` full-history revision before proposing an edit;
the callback's message revision is not a full-history revision.

## Universal API Hub endpoints and configured connectors (stage 2)

Both installed worker and document runtimes support `connections.endpoint.invoke`
and `network.configured`. They are separate permissions: neither generation nor
fixed integration grants authorize arbitrary endpoint calls. Installing/granting
does not approve a connection or a network send. The first request presents its
destination, query, headers and complete body for owner review. The default-enabled
“Always allow this connection for this plugin” saves the connection/connector ID;
later requests run in the background without another modal. Uncheck it for a
one-shot approval. Saved consents survive restart, never replace grants, and can
be inspected or revoked through owner-only GET/PATCH `/api/plugins/packages/:id/consents`.
No selected chat/history is added. Cancelling does not roll back a sent operation.

```js
const targets = await api.connections.listTargets(); // IDs/labels only, no keys/URLs
const response = await api.connections.request({
  requestId: 'rerank-user-action-1', connectionId: targets[0].connectionId,
  method: 'POST', path: '/rerank', query: { top: 3 },
  body: { model: 'reranker', query: 'question', documents: ['one', 'two'] },
  responseType: 'json',
}, { signal });
// response: { status, contentType, responseType, data }
```

Paths append to the saved base prefix: base `https://provider.test/v1` + `/rerank`
means `/v1/rerank`, not `/rerank` at the origin root. Paths must start with `/`;
absolute URLs, percent escapes, dot segments, double slashes, query/fragment
delimiters, whitespace and backslashes are rejected. Query allows at most 64
string/finite-number/boolean fields and is serialized safely. GET/POST/PUT/DELETE
are supported; GET cannot carry a body. Optional `bodyType` is `json` (default),
`text` or `base64`; JSON cannot contain accessors, functions, sparse arrays or cycles.
Input is bounded to 8 MiB. Uint8Array bodies are automatically encoded as base64
before RPC (maximum 6 MiB decoded); the wire remains JSON, not transferable binary.

`responseType` is `json`, `text`, `bytes` (base64 data), or `sse` (raw UTF-8 SSE
text). `{ signal, onChunk }` is an optional second argument; chunks are text wire
fragments, not parsed events or complete JSON objects. SSE invokes onChunk before
completion; do not treat partial fragments as a successful response. Responses
use bounded polling internally (8 × 32 KiB fragments per RPC), maximum 32 MiB
upstream response, 128 MiB server retained data and at most 16 sends globally/4
per plugin. Request deadline is 120 seconds including consent dispatch preparation,
with a 30-second actual transport deadline. There is no minute quota or retry.
Resource exhaustion fails closed; server retained tasks/tombstones are not silently
evicted to permit replay. Restart does not resubmit previously reserved request IDs.
Use a new requestId only for a genuinely independent user action.

For a service outside API Hub, add up to 16 declarations to the manifest:

```json
"connections": [
  { "id": "voice", "label": "Voice engine", "defaultUrl": "http://localhost:8020",
    "requiresSecret": true, "localAllowed": true }
]
```

The owner opens **Manage plugins → plugin → Server connectors**, saves the URL,
explicit local/LAN approval and key. Declarations/defaults alone send nothing.
Keys are stored in the server vault, outside plugin global/scene storage and
exports. Settings are package-digest bound; an update requires configuring again.
Old vault generations are retained for recovery, not exposed to plugins or securely
erased by package removal. Empty key input in UI keeps the current key.

`await api.http.listTargets()` returns configured `{ connectorId, label }` only.
`api.http.request({ connectorId: 'voice', requestId: 'speech-user-action-1',
method: 'POST', path: '/speak', body: { text: 'hello' }, responseType: 'bytes' },
{ signal })` uses the same owner-consent flow and response format. Connector
keys use Bearer auth; API Hub uses its current server-selected key and provider
Bearer/x-api-key/x-goog-api-key auth, without failover or active-model changes.
No raw key, approval method or runtime token enters RPC.

Fresh DNS validates **all** answers and pins an approved IP to the socket. Local
access requires exact reviewed/configured IPs; metadata/link-local and rebinding
are denied. Redirects, cookie jars, proxy environment, pooled sockets and compressed
responses are denied. User auth/cookie/Host/forwarding/framing/encoding headers
are rejected. No upstream headers except content-type reach the plugin. Literal
credential echoes in JSON/text/decoded bytes and across SSE fragments are denied;
this cannot sanitize a malicious approved service encoding a key in another form.
Configuration/key changes, disable/revoke/safe mode/runtime close abort pending
work and reject stale output. The standalone SDK dev host does **not** simulate
these network APIs; installed synthetic browser fixtures test the actual path.

### Fixed-operation compatibility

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
executor operations globally and 4 per plugin, with no minute throttling.
Upstream JSON responses (including configured ComfyUI object definitions) have a
32 MiB technical safeguard; only the fixed operation's selected fields are returned.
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
