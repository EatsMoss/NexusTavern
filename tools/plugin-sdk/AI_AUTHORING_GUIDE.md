# Bookbound plugin authoring guide

## Transparent chat overlay

Declare `runtime: "document"`, an independent `handler`, `surfaces: ["chat.overlay"]`
and `ui.panel`. The overlay mounts automatically on chat screens; do not add an
Open button. In the document entry, check `api.ui.surface === "chat.overlay"`
before rendering effects. The root fills a transparent viewport-sized iframe.
Pointer events pass through until `await api.ui.setOverlayInteractive(true)`;
restore `false` when the interaction ends. Host cleanup resets this state on
surface closure, owning runtime shutdown, channel closure or permission revocation.
Use the existing document-risk opt-in; no new permission is needed.

Source of truth: `types/index.d.ts`, `types/ui.d.ts`, the capability catalog and
the full starter. `LLMS.txt` is generated at SDK build from this guide and both
complete declaration files. Do not invent methods or use trusted-host APIs in RPC plugins.

## Message widgets

Register `api.messages.registerRenderer({ id }, handler)` with `text.display`.
Return `{ html, css, mode: 'append' }` or `mode: 'prepend'` to keep native Markdown
and add a widget below or above it; omitted mode means `replace`. Shorthands
`{ appendHtml, css }` / `{ prependHtml, css }` normalize to those modes. Do not
combine aliases with html, each other or a conflicting mode. Message text and HTML support 256 KiB UTF-8, CSS 64 KiB; saved history and native copy/edit stay intact.
Multiple `append` / `prepend` renderers from different plugins compose together cleanly.
Call `await api.messages.invalidate()` when async data (such as a background translation)
finishes so visible messages refresh immediately.
Use scoped classes, child selectors, first/last/nth-child, gradients, shadows,
grid, transforms, transitions, typography (`letter-spacing`, `text-transform`,
quoted `font-family`). Position supports literal static/relative/absolute/sticky,
not fixed or variables. External CSS resources, at-rules and executable HTML are denied.
Actions use `data-plugin-action` with JSON `data-plugin-payload` and require `ui.panel`.
Return `island: true` only with a document client, independent handler and risk opt-in.

## Background translation and message subscriptions

Use `const unsubscribe = api.chat.onMessage(async message => { ... });` in the
independent handler and register `api.onDispose(unsubscribe)`. Requires both
`events.chat.read` and `history.read`. The callback receives id, role, text,
variantId, revision, chatFile and cardId for final persisted active-chat messages,
not streaming chunks. Existing history is skipped on subscription/chat switch;
own plugin edits are excluded unless `{ includeOwn: true }` is supplied. Do not
poll `history.events` yourself. One subscription per RPC client is supported.

The endpoint review defaults to “Always allow this connection for this plugin”.
Saved consent permits later requests to that connection/connector without another
modal, but never replaces grants or server destination/secret checks. Automatic
generation additionally requires `generation.automatic` and saved owner approval
of the exact connection/model. Approvals survive runtime and server restarts.
History review can save “Always allow background message edits from this plugin”;
later `history.propose` commits quietly with the same revision checks and Undo.
Use a current full-history page revision for proposals, not the message revision.
No automatic retries; use independent deterministic request IDs. Owner consent
can be inspected/revoked via owner-only GET/PATCH `/api/plugins/packages/:id/consents`.

## Package construction

Use `nexustavern-plugin create <directory>` (defaults to `--template full`; also `init`) from any
directory. The installed CLI copies its SDK into `sdk/` with a `file:./sdk`
dependency; no archive is required in the working directory. Install dependencies
in the created project and keep `sdk/` with it for portability.
Use one `manifest.json`: runtime `document`, entry.client `dist/plugin.js`,
handler `dist/handler.js`, dataVersion 1, explicit permissions and surfaces.
Export `activate(api, element)` from the UI and `activate(api)` from the handler.
Vite bundles the entries independently. No unresolved/external imports in shipped JS.
`build`, `validate`, `zip` inspect packages without evaluating downloaded code.
Use JSON CLI diagnostics: code, file, field/import/location when available, hint.
SDK requires Node 24.24.0. UI uses React 19 and bundled SDK UI/CSS.

## Independent clients

Background registrations belong in the handler: `chat.onBeforeSend`,
`prompt.registerDynamic`, `tools.register`, `messages.registerRenderer`.
Settings and each chat surface/island are independent document clients. Closing one
must not stop the handler. Mount React with `mountPluginPanel`; dispose listeners
and work through `api.onDispose` / `api.signal`. Never import plugin code in the shell.
Read `api.ui.surface` and optional immutable `api.ui.message` in a Message Island.
Communicate using `runtime.sendMessage/onMessage`, and subscribe to storage changes.

## Permissions and ownership

Selected chat identity: context.chat.read; full message pages: history.read;
card/persona/lore: context.card.read/context.persona.read/context.lore.read;
history edits: history.write with explicit owner review and revision;
private global/scene storage: storage.read/storage.write with revision CAS;
Send interception: messages.send.intercept; prompts: prompt.contribute plus history.read;
tools: tools.execute; display renderer: text.display; UI/islands: ui.panel;
generation: generation.request (generation.automatic requires separate approval);
endpoints: connections.endpoint.invoke or network.configured, always owner-approved.
All supported capability literals are included in the declarations below in LLMS.txt.
Grants, tokens and consent authority are host-owned, never plugin-supplied.
Respect AbortSignal, chat changes, package update, revoke, disable and safe mode.

## Working patterns

Read a storage snapshot; write using its revision, not a guessed revision. Scene
storage follows the selected chat. Prefer `storage.update(key, updater)` or
`history.sceneUpdate(key, updater)` for read/modify/write: the helper reads fresh
state and retries only CAS conflicts up to four times after the initial attempt.
Return undefined for no write. Updaters may run again, so keep them free of
network/UI side effects. These helpers do not retry endpoint or history edits.
Prompt callbacks return provider-neutral
`{content, role, position, tokenBudget}`; position is before-history/after-history/depth.
Tool schemas use the bounded JSON Schema subset: object properties, required array,
additionalProperties false; arrays require maxItems. Validate both arguments and result.
Before-send callbacks return null, changed text, promptInjections, or cancellation
with optional clearComposer. They run before upload/save; never mutate history directly.
Renderers return null for native fallback, or `{html, css, island:true}`. HTML/CSS are
sanitized/scoped. Islands run the packaged UI in an opaque allow-scripts iframe,
require independent handler and document-risk opt-in. No arbitrary custom HTML tags.
PluginModelPicker consumes generation.listTargets; no provider secrets in UI.
Native buttons use `await api.ui.registerButton(descriptor, onClick)` and `ui.panel`.
Register shared buttons in the independent document handler, not every surface.
Locations: composer.toolbar, chat.header, message.actions, character.header,
navigation.rail, floating.fab. Message clicks also require messages.selected.read;
other clicks receive location/selection. Use the asynchronous disposer or
unregisterButton(id); respect the callback signal and lifecycle cleanup.

## Copy/paste recipes

Each recipe is a complete entry, not an entire package. Keep the generated build
scripts. Document recipes need `runtime: "document"`, an independent handler and
the listed surfaces/permissions. Register background work once in the handler.

### 1. Notes: native toolbar button, named modal and scene state

Declare `surfaces: ["chat.modal"]`, `ui.panel`, `storage.read`, `storage.write`.
Use this entry for both client and handler; its surface guard separates them.

```js
export async function activate(api, element) {
  if (!element) {
    const remove = await api.ui.registerButton({
      id: 'notes', location: 'composer.toolbar', label: 'Notes', icon: 'book',
    }, async () => { await api.ui.openModal({ id: 'notes', title: 'Scene notes', size: 'md' }); });
    api.onDispose(remove);
    return;
  }
  if (api.ui.surface !== 'chat.modal' || api.ui.modalId !== 'notes') return;
  const label = document.createElement('label'); label.textContent = 'Scene note';
  const input = document.createElement('textarea'); label.append(input);
  const save = document.createElement('button'); save.textContent = 'Save';
  const close = document.createElement('button'); close.textContent = 'Close';
  const status = document.createElement('p'); status.setAttribute('role', 'status');
  element.replaceChildren(label, save, close, status);
  const snapshot = await api.history.sceneRead('notes');
  if (api.signal.aborted) return;
  input.value = typeof snapshot.value === 'string' ? snapshot.value : '';
  save.onclick = async () => {
    save.disabled = true;
    try { await api.history.sceneUpdate('notes', () => input.value); status.textContent = 'Saved'; }
    catch { status.textContent = 'Could not save in the selected scene'; }
    finally { save.disabled = false; }
  };
  close.onclick = () => { void api.ui.closeModal(); };
  api.onDispose(() => { save.onclick = null; close.onclick = null; });
}
```

### 2. Background translation and an appended message badge

Handler entry; permissions: `events.chat.read`, `history.read`, `text.display`,
`connections.endpoint.invoke`. The owner configures a connection. Its `/translate`
endpoint must accept `{text, target}` and return JSON `{translation: string}`.
`onMessage` warms the cache; the renderer also starts missing translations on
visible messages, including existing history, so it never relies on timing a
projection refresh. Requests use the host signal and saved connection consent.

```js
export async function activate(api) {
  const targets = await api.connections.listTargets();
  if (!targets.length) return;
  const cache = new Map();
  const escape = text => text.replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);
  const translate = message => {
    const key = JSON.stringify([message.id, message.variantId, message.text]);
    if (!cache.has(key)) cache.set(key, api.connections.request({
      connectionId: targets[0].connectionId, requestId: crypto.randomUUID(),
      method: 'POST', path: '/translate', bodyType: 'json', responseType: 'json',
      body: { text: message.text, target: 'ru' },
    }, { signal: api.signal }).then(result => {
      if (typeof result.data?.translation !== 'string') return null;
      void api.messages.invalidate().catch(() => {});
      return result.data.translation;
    }).catch(() => null));
    return cache.get(key);
  };
  api.onDispose(api.chat.onMessage(message => {
    if (message.role === 'assistant') void translate(message);
  }));
  const remove = await api.messages.registerRenderer({ id: 'translation' }, async (message, { signal }) => {
    if (message.role !== 'assistant') return null;
    const text = await translate(message); signal.throwIfAborted();
    return text ? { mode: 'append', html: `<p class="translation">${escape(text)}</p>`,
      css: '.translation { opacity: 0.8; padding: 8px; border-radius: 8px; }' } : null;
  });
  api.onDispose(remove); api.onDispose(() => cache.clear());
}
```

When a slow endpoint exceeds the renderer timeout, calling `api.messages.invalidate()`
once the translation resolves refreshes the visible message projection from cache
without mutating persisted history.

### 3. Gradient message card with a native message action

Handler entry; permissions: `text.display`, `ui.panel`. It appends an item card
to assistant messages containing `[item]`; the button shows a notification.

```js
export async function activate(api) {
  const remove = await api.messages.registerRenderer({ id: 'item-card' }, (message, { signal }) => {
    signal.throwIfAborted();
    if (message.role !== 'assistant' || !message.text.includes('[item]')) return null;
    return {
      mode: 'append',
      html: '<section class="item-card"><strong>Moonstone</strong>'
        + '<p>A luminous keepsake</p><button data-plugin-action="inspect" '
        + 'data-plugin-payload="{&quot;item&quot;:&quot;moonstone&quot;}">Inspect</button></section>',
      css: '.item-card { padding: 16px; border-radius: 12px; position: relative; '
        + 'background: linear-gradient(135deg, #35466b, #665080); color: #ffffff; '
        + 'box-shadow: 0 4px 12px #222222; } '
        + '.item-card > strong { font-size: 18px; } '
        + '.item-card > button { padding: 8px; border-radius: 8px; '
        + 'background: #ffffff; color: #222222; }',
    };
  });
  const off = api.messages.onMessageActionClick(async (event, { signal }) => {
    signal.throwIfAborted();
    if (event.rendererId !== 'item-card' || event.action !== 'inspect') return;
    if (event.payload?.item !== 'moonstone') return;
    await api.ui.notify({ id: 'inspect-item', label: 'Moonstone',
      text: 'The stone glows softly. No history was changed.' });
  });
  api.onDispose(remove);
  api.onDispose(off);
}
```

### 4. Transparent 2D dice overlay

Declare `surfaces: ["chat.overlay"]` and `ui.panel`. Use this entry for client
and handler. The native button broadcasts a roll to the independent overlay;
it stays click-through by default, with a short interactive window after a roll.

```js
export async function activate(api, element) {
  if (!element) {
    const remove = await api.ui.registerButton({ id: 'roll', label: 'Roll dice',
      location: 'chat.header', icon: 'dice' }, () => api.runtime.sendMessage({ roll: true }));
    api.onDispose(remove); return;
  }
  if (api.ui.surface !== 'chat.overlay') return;
  const die = document.createElement('div'); die.textContent = '⚄';
  Object.assign(die.style, { position: 'absolute', left: '45%', top: '35%',
    fontSize: '64px', color: '#ffffff', textShadow: '0 2px 6px #222222' });
  element.replaceChildren(die);
  let animation; let timer;
  const roll = () => {
    animation?.cancel(); die.textContent = String(1 + Math.floor(Math.random() * 6));
    animation = die.animate([{ transform: 'translateY(-80px) rotate(0deg)' },
      { transform: 'translateY(0) rotate(720deg)' }], { duration: 650, easing: 'ease-out' });
  };
  const release = () => { void api.ui.setOverlayInteractive(false); };
  const off = api.runtime.onMessage(async message => {
    if (message?.roll !== true) return;
    roll(); await api.ui.setOverlayInteractive(true);
    clearTimeout(timer); timer = setTimeout(release, 700);
  });
  die.onpointerdown = release;
  die.onpointerup = release; die.onpointercancel = release;
  api.onDispose(off);
  api.onDispose(() => {
    clearTimeout(timer); animation?.cancel(); die.onpointerdown = null; die.onpointerup = null;
    die.onpointercancel = null; release();
  });
  await api.ui.setOverlayInteractive(false);
}
```

For a deliberately interactive roll, call `setOverlayInteractive(true)` from
the runtime-message callback and return to `false` on pointerup/cancel or a short
timer. The entire iframe receives input while true, so never leave it enabled.
The host also resets interaction on Escape and runtime cleanup.

## Dev simulator boundaries

`dev` watches both entries; `preview` uses built files. The browser fixture runs the
installed package host/RPC/sandbox with synthetic history, scene storage, prompts,
tool invocation, Send, surfaces/modal and islands. Global fixture storage is separate
from application data. Generation/integration/endpoint approval returns synthetic data:
no provider, backend, credential or external request. Synthetic success does not prove
provider parity, lore activation, real persistence/migrations or upstream streaming.
Use installed-runtime integration/security tests before shipping.