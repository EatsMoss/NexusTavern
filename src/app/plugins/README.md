# Local package synchronization

Package workers and document panels use distinct lifecycle-bound endpoints in
`createPluginRuntimeSync`. `runtime.sendMessage` delivers detached JSON only to
other live endpoints of the same package. `events.onStorageChanged` requires a
current `storage.read` lease and carries metadata, not values. Global writes and
selected-scene mutations publish after successful transport and authorization
checks; failed CAS/stale-target operations do not publish. Whole-scene mutations
use a null key and scene notifications include the committed selected target.
Panel abort releases its subscriptions without stopping an independent handler.
This bus is local to the host/tab; it is not a durable or cross-client event log.

## Selected-chat Send interception

`messages.send.intercept` separately grants `api.chat.onBeforeSend(handler)` in
installed worker/document runtimes. AppShell owns the queue; chat receives only
a callback port, not the host. Each runtime may register one listener. Panels
and independent handlers have distinct bindings: closing a panel cancels its
pending calls without unregistering the background handler.

Send invokes listeners sequentially (plugin ID, then registration order) before
attachment upload and user-message append. Input includes text, reply/continue
mode, concrete card/chat target and attachment name/type/size only. A listener
may return `{ text }`, `{ cancel: true, clearComposer?: boolean }`, or null.
Cancellation restores the original draft unless `clearComposer` is explicitly
true. Errors/timeouts fail closed; revocation, runtime closure, chat changes and
overlapping Send cannot cause a late message save or generation. A saved message
is not rolled back and is not restored as a draft if the chat changes after append.

For a card preview, the canonical chat is created before interception to obtain
a concrete target. A cancelled command leaves that new chat but saves no user
message. Demo cards and direct swipe/continue controls do not invoke this Send
hook.

Listeners may also return `{ text?, promptInjections: PositionedPluginPromptContribution[] }`.
This additionally requires `prompt.contribute`. The app bridge obtains short-lived
server permits attributed to the package/runtime and bound to the concrete chat
and generation request ID. Only opaque permit IDs cross the generation HTTP boundary;
client-supplied prompt text or attribution is never accepted as authorization.
Permits are consumed once, checked again during preparation, and discarded on cancellation,
upload failure or owner/runtime changes. Injections are not saved in chat history or retry
parameters and do not affect later Send/swipe/continue. A fallback model within the same
admitted generation reuses the server-owned contributions, subject to model/mode scope.

# Plugin manager and isolated client runtimes (PL2 / PL3 / PL4 / PL7)

`createIsolatedPluginHost()` is an **explicit host composition**, not an installer,
public SDK or server-code runtime. PL7's app-owned `packageHost.js` now composes
installed client entries with existing opaque sandboxes. Construction stays inert;
packages are registered disabled and execute only after explicit owner enable.
No new dependency, CORS exception or owner credential is added. Full delivery,
data, migration and trust limits: `C:\AI\bookbound-app\server\services\pluginPackageREADME.md`.

## PL4 manager boundary

`manager.js` owns app composition of existing lifecycle and grants. Its frozen `view`
exposes detached status and registration-bound operations only; UI cannot register,
replace packages, set authority or access the host. Permission review stops first,
rechecks the current host/registration and saves only explicitly requested capabilities.
Revoke closes access before cleanup. Retry cannot bypass recovery quarantine.

The existing Plugins hub uses `builtInContributions.js` without rewriting Regex,
Recap, Refusal Catcher, ComfyUI or Importer. Search, metadata, permissions and diagnostics
use presentation-only M3 organisms. Built-in settings remain in their existing editors;
external settings remain inside their approved plugin-owned panel. PL7 opens management
in the shared modal and mounts approved document panels only in its detail slot;
there is no trusted execution fallback.

`usePluginManager` keeps policy/host authority above panel navigation. The server stores
only safe mode using canonical locks/backups/atomic writes and revision CAS. Paired
clients may inspect but not administer external plugins. Detected disconnect/offline
stops execution. Installed packages use 2-second polling plus focus/manual refresh;
an empty app polls policy at roughly 14 seconds. Revocation is not instantaneous.
An invalid/failed package refresh closes admission and stops stale instances until
policy and packages can both be reconciled. Runtime/storage endpoints are owner-only,
not just hidden behind disabled paired-client controls.
Leaving safe mode/reconnecting never auto-enables. Reload reconciles durable package
grants but remains disabled. PL7 installation/update/removal controls use real server
review/CAS/backup transitions, not presentation-only authority.

## Boundary and execution

Host registration accepts a validated manifest and a separately supplied, bounded
**self-contained ESM source string** (maximum 32 MiB UTF-8). It does not resolve
manifest paths, fetch entries, inspect a user's library or discover packages. The
source must export `activate(api)`; it is never evaluated/imported in the host page
or the relay document. PL7 package delivery/integrity/staging is a separate server owner.

One hidden sandboxed `srcdoc` iframe has **only `allow-scripts`**, without
`allow-same-origin`, navigation, forms, downloads or popups. Its unique opaque
origin cannot access the parent's DOM, cookies or storage. Its document contains
only a fixed trusted relay, authorized by an exact CSP SHA-256 hash. HTML newline
normalization is applied before hashing. No plugin markup or URL is interpolated.

The relay creates a Dedicated Worker from a blob. Blob workers inherit the relay's
CSP: default/connect/style/image/font/media/object/frame/base/form sources are denied;
script/worker sources allow local blobs only. Nested blob workers inherit the
same deny-connect policy, verified in Chromium. There is no eval allowance. The
Permissions Policy allow attribute denies camera, microphone, location, clipboard,
USB/serial/Bluetooth, capture, fullscreen, payment and other sensitive features.
The worker has no document, images, CSS, forms, popups, writable navigation or
host window reference. External module imports, fetch/XHR/WebSocket and network
worker creation are denied. No generic network broker is implemented in PL2.

Cryptography/MessageChannel/Worker support and a document capable of running the
policy are required. In unsupported/insecure environments startup **fails closed**;
there is no same-origin or trusted fallback. A future CSP on the main application
may further restrict the child; this runtime never relaxes a parent's policy.

## Transport and grants

Host transfers a control port to the **exact iframe contentWindow** after load.
Only its trusted relay accepts the initialization from `parent`, once. The host
does not accept window `message` RPC or trust `Origin: null`. The initial wildcard
target is necessary for opaque-origin delivery, not a public receive listener.
The relay transfers a separate MessagePort to its sole worker. Each new session
gets a host-random 256-bit channel token, independent of plugin/instance strings.

Wire v1 accepts JSON **strings only**, at most 16 MiB UTF-8. Exact envelopes have
version, channel and one known type. The ready handshake is once-only, request IDs
start at 1 and are strictly sequential. Forged identity/namespace/grant/extra
fields, transferred ports, unexpected message types, foreign channels, malformed/oversized data and
replays close the channel. Unknown methods/invalid parameters return fixed errors.
The private port selects the real lifecycle-bound PL1 API; caller IDs never select
an instance or change authority. Requests have at most 16 pending, 64/second and
100,000/session by default; trusted options have validated ceilings. The existing
PL1 global/per-instance read/command/subscription budgets still apply.
The trusted relay admits at most 16 worker control messages/second before stopping
the worker. Both channels invalidate together; neither accepts an arbitrary payload
as a host operation.

Installed worker operations (document additionally has its approved UI/storage API):

| Operation | Authority/semantics |
| --- | --- |
| `context.getSelectedChat()` | Existing `context.chat.read`, detached identity/status only |
| `commands.stopSelectedChatGeneration(request)` | Existing independent Stop grant, exact selected target/epoch, local owner only |
| `events.subscribeSelectedChat(listener)` | Existing read grant; one payload-free subscription per worker |
| `messageActions.register(options, handler)` | Separate selected-message grant; explicit menu invocation, no history, adjacent plain-text result |
| `generation.generate(request, options)` | Separate generation grant, exact owner data/destination consent and server budgets; independent from chat |
| `generation.cancel(id)` | Own independent task only; no rollback or refund |

Automatic generation additionally requires `generation.automatic` and owner approval
of the exact profile/model for the current runtime. Message/variant/chat invalidation,
revoke and runtime termination cancel related tasks. Identity is session-local, not
persisted history identity. Stream polling is bounded and ordered; missing completion
markers reject partial output. See the SDK guide for request fields, quotas and
diagnostics. Manager navigation must not stop workers; only closing document slots
stops their package. No complete translator plugin is shipped.

The worker API is frozen and has **no host/registry/grants/credentials/controller/
HTTP proxy**. Unlike a trusted PL1 adapter, it does not receive host lifecycle
callbacks: forced termination cannot guarantee execution of untrusted cleanup.
RPC errors reuse the existing safe `{ ok: false, code, error }` envelope; no raw
plugin/owner exceptions or stacks cross the boundary. Neither Stop nor a timeout
acknowledges persistence or rollback. Storage/read-write namespaces, history,
UI panels, prompt/tools, network and server/background tasks are unavailable;
required unavailable capabilities reject registration. Optional declarations
cannot make any unsupported method available.

## Stop, failure and recovery

Grant replacement/revoke, disable, safe mode and shutdown close RPC and remove
the iframe/worker **without depending on plugin cleanup**. The PL1 lifecycle
still cancels leases and owns cleanup. A new explicit enable uses a fresh lifecycle
instance, frame, worker and token. Old ports are never reconnected. Nothing
auto-enables after reconnect, grant changes, safe mode exit or a failure.
Diagnostics are detached/fixed and failures stop only their own instance.

Startup and active-heartbeat deadlines are bounded. The trusted worker heartbeat
runs separately from untrusted activation but on the same worker thread: a
synchronous loop stalls it; a timer on the parent detects this and removes the
worker context. Background browser throttling/suspension may also cause a stop;
the deadline is a fail-closed liveness heuristic, not a CPU meter. Each registered
plugin gets at most one session; registry defaults to 16 plugins. Shutdown is shared
and closes admission synchronously. Safe mode can prevent creation entirely.

## Local tabs, server authority and limitations

Each host is local to one tab and has no automatic server/background actions.
Read/status/events refer to that tab's current owner. Stop requests affect only
the matching generation initiated by that owner, and reuse its existing server
request flow. Persistence, pairing, owner-only administration and provider secrets
remain authoritative in existing server mechanisms. No client grant can confer
server administrator rights. PL6 must define authenticated server grants and task
deduplication **before** adding background/integration operations. Session IDs may
repeat across independent hosts; they are metadata, not global authority.

This PL2 composition is a worker-only client boundary, **not** the separate
experimental React/UI document runtime described below. Letting untrusted code
execute in a document reintroduces navigation/resource risks; worker-only hosts
do not opt into that mode. Network/rich HTML/user CSS and
LAN/tunnel security policies elsewhere in the application are unchanged.

Unresolved limitations are explicit:

- No hard per-worker memory quota or OS/process isolation guarantee. Allocation,
  enormous structured clones/control messages, console floods, nested **blob**
  workers or engine bugs can exhaust browser resources before the host stops it.
  RPC limits apply after the browser delivers data, not before structured cloning.
- Worker CSP permits blobs for self-contained ESM and worker startup. Nested local
  workers share restrictive CSP, but no reliable browser worker-count budget exists.
- Heartbeat can be spoofed by untrusted worker code; it does not prove honest
  activation or absence of harmful resource use. Host authority never depends on it.
- Revocation cannot retract already returned snapshots or undo an already dispatched
  Stop. Browser/OS extensions, timing/covert channels, renderer compromise and
  resource-exhaustion exfiltration are not solved by this boundary.
- Local validation is Chromium on Windows. Other engines/OS, physical paired phone,
  LAN/tunnel and manual owner acceptance are not claimed without running them.

Do not treat PL2 alone as public production-ready support. PL7 explicitly composes
this boundary for installed worker packages; PL8 and manual acceptance remain separate.

## Separate opt-in React document runtime (PL3)

`createDocumentPluginHost({ acceptDocumentRisks: true, container, storage, theme,
chatContext })` composes the same registry/grants/private RPC with a visible opaque
document. `documentSandbox.js` never imports plugin code in the parent; a fixed
hashed bootstrap imports bounded self-contained ESM (1 MiB UTF-8) and local CSS
(32 MiB) in the child. There is no same-origin, forms/popups/downloads permission,
generic HTTP client, implicit source URL or application activation. The host
supplies the slot and providers; a manifest cannot accept risks or issue grants.

The child can own React/React DOM, DOM, hooks and custom CSS. CSP permits local
script blobs, inline styles, data/blob images and data fonts, but denies network
connect/resources, forms, frames and workers. Permissions Policy is reused from
PL2. Each mount gets fresh ports; duplicate loads/navigation, invalid messages,
startup failure or grant replacement stop the local session. Disable/safe mode/
shutdown remove the child and close RPC; cleanup callbacks are best-effort, not a
promise that malicious code cooperates. Theme/storage extensions are **explicit
opt-in** and default worker brokers still reject them.

This is **not a complete network sandbox**: self-navigation can send an initial
outbound request before the load listener terminates it. Browser DOM code can
stall the shared renderer, preventing reliable parent watchdog preemption; hard
memory/clone quotas are absent. Do not claim these limitations are fixed by CSP,
hashes, heartbeats or a trusted API. An empty ordinary installation stays inert;
PL7 enables approved installed panels only in the manager's detail slot.

The standalone SDK/starter and synthetic dev fixture are under
`C:\AI\bookbound-app\tools\plugin-sdk` and
`C:\AI\bookbound-app\tools\plugin-starter\scene-notes`. PL7 supplies local/GitHub
package delivery, explicit grants/risk approval, atomic server transitions and the
detail slot. This does not confer PL6 integration grants or public/phone readiness.

## Checks

From `C:\AI\bookbound-app` with supported Node.js:

```powershell
node --import ./tests/setupAliases.js --test tests/pluginRpc.test.js tests/pluginSandbox.test.js
node --import ./tests/setupAliases.js --test tests/pluginPackages.test.js tests/pluginPackageHost.test.js tests/pluginGithubPackages.test.js tests/pluginGithubTransport.test.js
npm.cmd run test:browser -- tests/browser/pluginSandbox.spec.js
npm.cmd run test:browser -- tests/browser/pluginPackages.spec.js tests/browser/pluginManager.spec.js tests/browser/fixtureLoading.spec.js
```

Repository Node tests exercise the real PL1 broker with native MessageChannels,
including grants/replay/limits/cleanup. Chromium runs actual untrusted ESM in the
opaque worker, denied permissions/network/storage, CPU runaway, recovery and
shell usability. All checks use synthetic data, no provider, credentials or media
capture. Existing application/server security and reliability suites remain required.
