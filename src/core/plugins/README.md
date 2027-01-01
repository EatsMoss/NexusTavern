# Experimental plugin contracts, lifecycle and access

These pure ESM modules define contracts, registry and grants. The separate
[package host](../../app/plugins/packageHost.js) registers installed packages
disabled. The owner enables them separately. See the [author guide](../../../tools/plugin-sdk/README.md)
for the worker/document API. Installed packages cannot use trusted contributions
or server integrations. PL1–PL4 below describe the layers before PL7 connected them.
PL1.8 adds a standalone trusted read-only development reference outside `src`; isolated
tests and PL1.10's explicit opt-in synthetic dev smoke register/activate it, not AppShell.
PL1.9 adds an opt-in local Node author check under `tools`, without executing entries,
installing files or changing this runtime's contracts.
PL1.10 adds a synthetic trusted fixture/smoke using the existing host, owner adapter and
notifications. It is not a manifest-entry loader or a sandbox and has no production consumers.
PL1.11 adds comment-only author context/adapter contracts and a local dev-test
entrypoint outside `src`; it does not publish a runtime SDK or add operations.
PL1.12 adds a copyable local read-only starter outside `src`, with separate offline
adapter and explicit trusted synthetic-host tests. It adds no application consumers.
PL1.13 completes the technical PL1 scope with selected-target Stop through the existing
generation owner and an isolated trusted command reference; the read-only starter/dev
preset is deliberately unchanged. This is not full plugin support (PL2–PL8).

PL2 adds an explicit **worker-only isolated client composition** under
`C:\AI\bookbound-app\src\app\plugins\`, using these pure `rpcProtocol.js`,
`rpcBroker.js`, `rpcClient.js` and `rpcErrors.js` modules with existing bound PL1
operations. PL7 uses it for installed workers. Execution policy,
limits, recovery and unresolved browser-resource limitations are documented in
`C:\AI\bookbound-app\src\app\plugins\README.md`. No storage/network/server
operation, SDK/UI manager or install/discovery mechanism is introduced.

PL3 adds pure `documentContracts`, `storageContracts`, `themeContracts`, fixed
`extensionErrors` and an explicit `createPluginExtensionHost` factory. Existing
host composition accepts this factory/providers only when supplied by the host.
Storage is plugin-ID-bound CAS
with separate read/write grants, detached JSON and quotas; provider authorize is
checked inside its commit lock. Theme tokens are allowlisted presentation data.
RPC extension methods require broker opt-in. The independently packable SDK,
full React document mode and synthetic persistent development host are documented
in the SDK guide. PL7 adds storage and local/GitHub installs and updates,
not complete document navigation protection.

PL4 adds app-owned Plugins hub projections and registration-bound lifecycle/permission
review through `src/app/plugins/manager.js`, with existing built-in feature settings.
Pure `managerContracts.js` contains only fixed diagnostics and a versioned safe-mode
policy contract. The server owns that policy with canonical atomic/CAS storage;
paired clients cannot mutate it. PL7 reconciles packages and grants with the server.

Installed plugins use isolated client runtimes. Arbitrary server-side code is not
accepted by this manifest format. A future explicitly trusted mode requires a
separate host-controlled decision; a manifest cannot declare itself trusted.

## Example manifest

```json
{
  "manifestVersion": 1,
  "id": "example.scene-notes",
  "name": "Scene Notes",
  "version": "1.0.0",
  "description": "Private notes for the selected scene.",
  "author": "Example",
  "license": "MIT",
  "api": { "major": 1, "minMinor": 0 },
  "entry": { "client": "dist/index.js" },
  "permissions": {
    "required": ["context.chat.read", "storage.read", "storage.write", "ui.panel", "commands.chat.generation.stop"],
    "optional": []
  }
}
```

This example is manifest data only, not an executable plugin. Entry existence,
package integrity, origin, author identity, and filesystem containment are not
proved by manifest validation. Those checks belong to installation and runtime.

## Modules

- `manifest.js`: `parsePluginManifest(text, hostApi?)` and
  `validatePluginManifest(raw, hostApi?)` return detached validated data.
- `manifestSchema.js`: `getPluginManifestSchema()` returns a detached JSON Schema.
  The runtime uses the same fixed schema and adds documented semantic checks.
- `apiVersion.js`: `PLUGIN_API_VERSION`, `isPluginApiCompatible()` and
  `assertPluginApiCompatible()` implement an explicit major/minimum-minor contract.
- `capabilities.js`: `getPluginCapabilityCatalog()` returns experimental permission
  declarations. It is not a list of available host operations or current grants.
- `errors.js`: `PluginContractError` supplies safe diagnostics using the existing
  `{ ok: false, code, error }` API envelope, with an allowlisted `field`.
- `registry.js`: `createPluginRegistry()` owns registration, activation, cleanup,
  detached status snapshots, subscriptions, and shutdown for host-supplied adapters.
- `lifecycle.js`: internal single-instance cancellation and cleanup; not an SDK entry point.
- `adapter.js`: internal shared validation of trusted lifecycle adapter functions.
- `access.js`: host-only `createPluginAccessController()` owns ephemeral grants and
  bounded, cancellable request leases for the current real lifecycle instance.
- `context.js`: `createPluginContextHost()` composes the single implemented operation,
  `getSelectedChat()`, with explicit host selection/status adapters.
- `chatAdapter.js`: host-only `createSelectedChatAdapter()` projects existing owner
  identity/admission refs and status without creating a chat store or granting access.
- `selection.js`: shared detached identity/admission validation for context and commands.
- `commands.js`: one named lifecycle/permission-bound selected-chat Stop operation.
- `host.js`: host-only `createPluginHost()` composes registry, grants and the owner's
  context/command port with required-grant admission and bound contexts for trusted adapters.

These source modules are internal until SDK exports are designed. External plugins
must not depend on source aliases or paths into the application.

## Validation rules

- Required fields: `manifestVersion`, `id`, `name`, `version`, `api`, `entry`,
  `permissions`. Optional metadata: `description`, `author`, `license`.
- Unknown fields fail closed, including `trusted`, `grants`, server entries,
  dependencies, arbitrary settings schemas, and network destinations.
- `id` is a lowercase namespaced identifier with at least two dot-separated
  segments. Reserved Windows device names and prototype-related segments are rejected.
- `version` uses SemVer syntax. Numeric core components must be safe integers;
  numeric prerelease identifiers cannot have leading zeros. This version is
  independent of `manifestVersion`, Plugin API, and the application version.
- `api` requires positive integer `major` and nonnegative integer `minMinor`.
  The host must have the same major and a minor at least as high. No range strings
  or coercion are supported. The host version is supplied by the host, not the plugin.
- `entry.client` is an ASCII, package-relative `.js` or `.mjs` path using `/`.
  URLs, drive paths, traversal, query/fragment strings, percent encoding, empty
  segments, reserved device names, and trailing-dot segments are rejected.
- Metadata is bounded, nonblank, trimmed, and free of control characters. String
  limits count Unicode code points; IDs, versions, and entry paths are ASCII.
- `permissions.required` is mandatory; `optional` defaults to an empty array.
  Lists must contain unique known IDs and must not overlap. Write does not imply
  read, and declaring a permission does not grant it.
- Raw JSON input is limited to 64 KiB in UTF-8, including whitespace. Package and
  asset limits are separate. Syntax errors never expose the supplied JSON text.
- The object validator accepts ordinary JSON-like records with own enumerable
  data properties, and plain arrays. It rejects getters, symbols, extra array
  properties, sparse arrays, and custom prototypes. It copies validated data
  instead of returning caller-owned objects.

Use `parsePluginManifest()` at the untrusted JSON boundary. The object validator
is not a JavaScript sandbox and cannot prevent a Proxy from executing traps.
Schema-only tooling must also run runtime semantic validation and API compatibility
checks; accepting the shape alone does not mean a plugin is installable or safe.

## Diagnostics

| Code | Status | Meaning |
| --- | --- | --- |
| `PLUGIN_MANIFEST_INVALID` | 400 | Invalid shape or semantic field |
| `PLUGIN_MANIFEST_VERSION_UNSUPPORTED` | 400 | Unsupported integer manifest format |
| `PLUGIN_API_INCOMPATIBLE` | 409 | Valid API requirement incompatible with the host |

Diagnostics include no submitted values, untrusted property names, secret text,
or stack trace in their JSON representation. Error messages and fields are stable
enough for author tooling; the overall API remains experimental.

## Host registry contract

Only trusted host code may call `register(manifest, { activate, deactivate? })`.
The adapter is supplied as functions, not imported from `entry.client`. The
isolated runtime supplies an adapter controlling its sandbox and broker, but
arbitrary third-party functions must never be passed into this host lifecycle.

### Operations and snapshots

- `register()` validates the manifest and adapter, rejects duplicate IDs, and starts
  disabled. It does not install a package or execute activation.
- `get(id)` returns a detached snapshot or `null`; `list()` returns detached snapshots.
  Snapshots contain `id`, `registrationId`, `manifest`, `state`, `instanceId`, `error`, and
  `recoveryRequired`, never adapters, instance controllers, or raw exceptions.
- `enable(id)` and `disable(id)` return promises. Concurrent calls of the same
  in-flight operation share the same promise. Enabling an active plugin does not
  activate twice. Enable while stopping fails with `PLUGIN_BUSY`.
- `unregister(id)` is synchronous and requires a safely stopped instance. Package
  removal and storage retention are outside its responsibility.
- `getInstance(context)` validates object identity against the currently activating
  or active lifecycle. Copies, strings and foreign registry contexts return `null`.
  `closed` is true from the beginning of shutdown. These are host-only boundaries.
- `subscribe(listener)` returns an unsubscribe function. Notifications are synchronous
  invalidations: read `get()`/`list()` for current state, not an event history.
  Reentrant invalidations are coalesced. Observer errors/rejections are isolated;
  unsubscribing does not cancel an observer's already-running async work.
- `shutdown()` closes admission, immediately aborts current instances, drains them
  independently, clears listeners, and returns `{ graceful, plugins }`. Repeated
  shutdown calls share one promise. Recovery-required plugins make `graceful: false`.

States are `disabled`, `activating`, `active`, `deactivating`, and `failed`.
`disabled` means registered but inactive, not uninstalled. Each new instance has a
different registry-local ID. It is not a persistent identity or an authorization
credential. Enable/disable preferences and grants are not persisted by this registry.
Every registration also has a registry-local `registrationId`, which changes when
the same plugin ID is unregistered and registered again. Neither ID alone grants access.

### Resource ownership and errors

`activate(context)` receives the frozen `{ pluginId, instanceId, signal, onDispose }`
context. It does not receive manifest permissions, application controllers, or APIs.
Register owned cleanup callbacks through `context.onDispose(callback)`. The same
function is registered once per instance; callbacks may be async and run independently,
at most once. Registration during stopping invokes cleanup immediately; registration
after finished cleanup is rejected. Callbacks registered by cleanup are drained too.

Disable aborts immediately. It invokes optional `deactivate(context)` once if activation
started, disposes registered resources, and waits for activation settlement. Disabling
before activation's first microtask skips both adapter callbacks. Late activation
settlement cannot publish `active`, and late resource registration cannot escape cleanup.

Activation failure with successful cleanup is `failed` but retryable. Cleanup errors,
timeouts, and activation timeout quarantine the instance with `recoveryRequired: true`.
The registry refuses reactivation/unregister instead of creating an overlapping instance.
Late completion does not automatically remove quarantine. Restarting the responsible
host runtime is currently required; no force-clear or pretend rollback API is provided.

`PluginRuntimeError` uses fixed messages and an allowlisted `operation`. The registry
stores a separate diagnostic snapshot, so callers cannot mutate it through a rejected
Error object. Original adapter errors and secret values are not serialized. Important
codes include `PLUGIN_ACTIVATION_FAILED`, `PLUGIN_ACTIVATION_TIMEOUT`,
`PLUGIN_OPERATION_CANCELLED`, `PLUGIN_CLEANUP_FAILED`, `PLUGIN_CLEANUP_TIMEOUT`,
`PLUGIN_RECOVERY_REQUIRED`, and `PLUGIN_REGISTRY_CLOSED`. If cleanup times out after
activation has already timed out, the returned diagnostic is `PLUGIN_CLEANUP_TIMEOUT`.

Default limits are 5 seconds for activation, 2 seconds for cleanup, 128 registrations,
and 128 unique cleanup callbacks per instance. These are host policy defaults,
not performance guarantees; validated options can adjust them. Timer-based deadlines
cannot interrupt a synchronous infinite loop or prevent arbitrary host-code side
effects. Unregistered resources and late fire-and-forget work are not magically owned.
This lifecycle is not a security sandbox, grants broker, multi-tab coordinator,
or replacement for the existing server HTTP lifecycle.

## Host grants and selected-chat context

### Ownership and limitations

`createPluginAccessController({ registry, maxPendingRequests?, maxPendingPerInstance? })`
is owned by trusted host composition. Do not hand it, the registry, or an unbound
host object to a plugin. It exposes:

- `setGrants(id, capabilities)`: replace the decision for this registration with a
  detached, unique subset of requested required/optional capability IDs.
- `getGrants(id)`: detached current grants; default is empty, not implicit consent.
- `revoke(id)`: revoke all current grants and cancel their waiting requests.
- `dispose()`: idempotently close access, cancel requests, clear decisions and unsubscribe.
- `bind(context)`: internal host request-lease binding, not the plugin-facing API.

Replacing a decision invalidates all its outstanding leases even if the new list
is identical. Publish the new decision before aborting the old one. Invalid lists
leave the previous decision intact. Grants are registration-bound, not transferable
between plugins or inherited after unregister/re-register. Grants survive a safe
disable/re-enable of the same registration, but old instance bindings do not.

The controller checks **actual lifecycle context identity**, not caller-supplied
`pluginId`, `instanceId`, grant arrays, or forged snapshots. Stop and shutdown invalidate
operations immediately. A sandbox adapter must authenticate its RPC channel
and retain this context at the host; this object-reference contract is not a wire token.

The access controller alone does not enforce required grants before registry activation.
The composed host described below adds admission. Neither component implements
storage/UI grants as operations, persists decisions, authenticates the administrator,
or provides a permission-review UI. PL7 supplies owner checks and cross-tab policy
outside these components.

### Selection adapter and read operation

`createPluginContextHost({ access, getSelection, readStatus, timeoutMs? }).bind(context)`
returns a frozen object with only `getSelectedChat()`. It accepts **no arguments**,
including explicit `undefined`; a plugin cannot select another target or submit rights.

`getSelection()` is a synchronous host adapter returning
`{ revision, cardId, chatFile }`. The pair is two nonblank, trimmed, bounded strings,
or both `null` when no supported chat is selected. Never substitute display names,
URLs, or absolute paths for native identities. Extra fields are ignored without
enumerating them. Own enumerable data properties are required; getters are rejected.

`revision` is a nonnegative safe-integer **host selection/admission epoch**, not a
persisted data revision. The owning adapter must advance it for every selection,
reset, deletion/replacement, and relevant load admission, including A → B → A.
The plugin cannot advance it; read requests cannot supply it, while commands compare a captured epoch. The context host does not poll the workspace,
create a second selection store, or subscribe to React internals. The read-only workspace
port below provides the first owner adapter. Group selection mapping, app registry
composition and sandbox authentication remain separate work.

`readStatus({ selection, signal })` receives only a detached target and cancellation
signal and returns `{ loading, isGenerating }`, synchronously or asynchronously.
The actual chat owner supplies these booleans. Do not pass whole controllers, messages,
prompt/settings objects or API clients as this adapter's parameters/results.

Grants and instance validity are checked before touching selection, again before
status admission, and immediately before returning data. Selection identity/epoch
must match across the operation. A different, cleared or revisited selection causes
`PLUGIN_CONTEXT_STALE`; the operation never silently switches its target.

The only successful results are detached data:

```javascript
{ selectionRevision: 1,
  chat: { cardId: 'Fixture.json', chatFile: 'first.jsonl', loading: false, isGenerating: false } }
// Or, with permission but no selected supported chat:
{ selectionRevision: 2, chat: null }
```

There are no messages, history, title, attachments, prompt, full character card,
credentials, storage, or capability declarations in these results. A returned
snapshot can become stale after delivery; it is not authorization for a mutation
or a guarantee that a caller will consume it before selection changes again.

### Cancellation, bounds and diagnostics

Revocation, stopping, or access disposal aborts pending status signals and rejects
waiting reads even if the status adapter ignores cancellation. Late settlements
are observed and never delivered. A selection change is checked at boundaries and
completion, not actively cancelled in this step; there is no new polling/event bus.

Defaults: 2-second status deadline, 128 total outstanding requests, 32 per instance.
Invalid options fail closed. Timed-out/cancelled requests whose status task still
runs continue counting toward the global budget until actual settlement. Restarting
the host, not repeated retries or regranting, is required to reclaim a permanently
stuck task's budget. Cancellation does not roll back an arbitrary side effect, and timer deadlines
cannot interrupt a synchronous infinite loop. Adapters should remain read-only.
Active requests share one cancellation listener per lifecycle/grant signal across
bindings. Completion removes listener ownership; disposal also removes the registry
subscription. Retaining an unfinished task's budget does not retain those listeners.

`PluginAccessError` uses the existing safe API envelope plus an allowlisted operation.
Codes include `PLUGIN_PERMISSION_DENIED`, `PLUGIN_PERMISSION_REVOKED`,
`PLUGIN_ACCESS_INSTANCE_INVALID`, `PLUGIN_ACCESS_CLOSED`, `PLUGIN_REQUEST_LIMIT`,
`PLUGIN_CONTEXT_REQUEST_INVALID`, `PLUGIN_CONTEXT_STALE`, `PLUGIN_CONTEXT_INVALID`,
`PLUGIN_CONTEXT_FAILED`, and `PLUGIN_CONTEXT_TIMEOUT`. Diagnostics contain no submitted
IDs, capability text, host adapter values, credentials, raw exception, or stack.
JSON parsing remains the untrusted manifest boundary; object validation and host
adapters are not a JavaScript sandbox and cannot prevent Proxy traps from executing.

## Selected-chat owner port (PL1.4)

`createSelectedChatAdapter({ getState })` in `chatAdapter.js` projects an existing
host owner into `getSelection()` / `readStatus({ selection, signal })`. It keeps only
an admission signature and monotonic safe-integer revision, not a chat store.
The trusted `getState()` supplies `selectedCardId`, a `session` identity object with
`cardId` / `chatFile`, `windowRevision`, `cardRevision`, `loading`, and `isGenerating`.
Status and result objects are detached and allowlisted. Do not expose this unbound
adapter or its state reader to a plugin; it does not check permissions itself.

`useChatWorkspace().pluginContext` is the actual host-only port, composed through
`useChatContextPort` without importing another feature. It reads the owner's existing
`loadedSessionRef`, `chatWindowSeqRef`, `cardLoadSeqRef` and app-supplied selected-card
ref. The loading flag combines chat and character/catalog loading; generation follows
the rendered stream state. No React setters, messages or stream controller are returned.
The port refuses retained reads after owner unmount. It uses existing ref-update
conventions; this is not a transactional React/concurrent-render snapshot guarantee.

The admission signature changes on native identity replacement (even the same pair),
identity changes, selected-card changes and window/card admission increments. Every
owner render observes it, including A → demo/empty → A without an intervening read.
A → B → A session replacement is rejected even when only the final session is read.
Existing mutation commands also increment the window admission counter, so a message
edit may invalidate a pending read; the revision is **not** a message/content version.
Status changes and ordinary pagination do not advance it. Native identity objects
must continue to be replaced on session commits/reset; this is an owner invariant.

Only a real selected character matching a committed, nonempty chat-file identity is
exposed. Empty selection, demo cards, an unloaded/different character and greeting-only
sessions return `chat: null` through the permitted context API. Group mapping is not
implemented. During an in-flight file switch the port describes the still-committed
chat with `loading: true`; it never guesses the pending file. A read started before
load admission is rejected. Selection changes reject at request boundaries/completion,
not via a new active selection-cancellation subscription.

The PL1.5 host below packages the permission-bound context/event composition. PL1.7
originally passed the existing port to an empty AppShell-owned host. Synthetic grants
remain confined to tests and trusted dev fixtures, not installed packages.

## Trusted host composition (PL1.5, extended in PL1.6)

`createPluginHost({ chatContext, timeoutMs?, registryOptions?, accessOptions? })`
owns one registry, one access controller, one context boundary and one named-event
boundary and one named-command boundary. `chatContext` is the existing owner's
`{ getSelection, readStatus, subscribe?, stopGeneration? }` port; the real workspace
provides it as `chatWorkspace.pluginContext`. Limits retain their existing validation
and defaults. Access options cannot substitute another registry. There is no new
selection/session store, event bus, polling, UI, persistence, or external runtime.

Only trusted application composition may retain this frozen host. Its operations are
`register`, `get`, `list`, `subscribe`, `enable`, `disable`, `unregister`, `setGrants`,
`getGrants`, `revoke`, `shutdown`, and the `closed` getter. Do not expose the host,
its grant methods or an unbound owner port to an adapter or an RPC peer. It does not
export the underlying registry/access objects or accept caller-supplied lifecycle IDs.
Registration still uses validated manifests and trusted `{ activate, deactivate? }`
functions, never a manifest entry import. Returned registration/status/grant values
are detached; resources, error isolation and recovery quarantine remain registry-owned.

`enable(id)` checks that **all required manifest capabilities** are explicitly granted
before starting an instance. Missing consent rejects with `PLUGIN_PERMISSION_DENIED`
and operation `enable`, leaving an inactive entry inactive without reading the chat
owner. Optional capabilities do not block activation and do not imply permission.
Required permission declarations are not promises that storage/UI operations exist.
The decision is rechecked inside activation, after the registry's microtask and before
invoking trusted code. If consent disappears in that gap, the lifecycle fails safely
with its existing sanitized `PLUGIN_ACTIVATION_FAILED`; the trusted adapter is not
called, including its deactivation. No new permission epoch or grant transaction is
promised for activation. The raw registry remains a lower-level primitive without
this admission policy.

Trusted `activate(context)` receives a frozen object with exactly
`{ pluginId, instanceId, signal, onDispose, context, events, commands }` (`events`
was added in PL1.6, `commands` in PL1.13). Its nested `context` is the
frozen plugin-facing API containing only `getSelectedChat()`, bound to the **actual
registry lifecycle context kept at the host**. It is usable during activation, checks
grants on every read and rejects after stop/shutdown. A copy of this adapter context
does not authenticate anything; the closure-held lifecycle identity does. Trusted
`deactivate(context)` receives the same object if activation reached trusted code.
Late cleanup, concurrent enable/disable, instance replacement and resource limits
use the existing lifecycle, not a second runtime.

`setGrants`/`revoke` invalidate old pending reads immediately. They do not automatically
disable an already-active adapter or rerun its activation. Regrant permits new reads
but cannot revive an old lease. Required grants remain an activation gate, not a
promise to forcibly preempt arbitrary trusted JavaScript. The package manager
stops execution on permission changes and requires explicit reactivation.

`shutdown()` publishes one reentrant-safe promise, synchronously closes admission and
aborts lifecycle/read access, disposes grants/subscriptions, then drains registry-owned
cleanup within existing limits. One failing adapter does not prevent others stopping;
`graceful: false` preserves recovery quarantine. Uncooperative status tasks can settle
later; shutdown cannot forcibly terminate arbitrary host JavaScript.

The isolated workspace probe is the minimal trusted reference adapter: it takes only
the bound read context, named invalidations and owned cleanup. Its read permission is optional
so the existing default-deny scenario can run with an active adapter. Dedicated Node
and native-browser tests also check required-grant activation. Neither this reference
nor the PL1.13 command reference is the installable Scene Notes starter.

## Selected-chat Stop command (PL1.13)

The frozen `commands` API exposes exactly `stopSelectedChatGeneration(request)`.
Permission `commands.chat.generation.stop` is separate from `context.chat.read`;
neither implies the other. Supply exactly one plain data record:

```javascript
const snapshot = await context.getSelectedChat();
if (snapshot.chat) {
  const result = await commands.stopSelectedChatGeneration({
    target: { cardId: snapshot.chat.cardId, chatFile: snapshot.chat.chatFile },
    selectionRevision: snapshot.selectionRevision,
  });
  // result.stopRequested is Stop admission, NOT saved-history acknowledgement.
}
```

Both request and target require exactly their documented own enumerable data fields.
No getters, custom prototypes, extra fields, IDs, origin, grants, signal or arbitrary
command names are accepted. Validation detaches caller data. The host checks the real
lifecycle/grants and selected identity/epoch before and after an admission microtask,
then dispatches synchronously through the owner. It uses the existing shared pending
budget; there is no second command registry, queue, event bus, or chat store.

The trusted owner port receives `{ selection, signal, assertCurrent, origin }`.
It must recheck admission immediately before synchronous dispatch and return a boolean,
never defer an unchecked mutation. The actual workspace adapter refuses loading/null
targets and checks its existing admission refs. The generation owner also requires
matching current selection **and** active stream card/file/request before calling the
same Stop used by ordinary chat UI. No direct messages/JSONL writes or alternative
HTTP API exist. The command stops the current local generation of the selected chat,
not a snapshot-specific generation attempt or another tab's work.

Result is detached `{ command: 'chat.generation.stop', target, selectionRevision,
origin: { type: 'plugin', pluginId, instanceId }, stopRequested }`. Origin is created
from the real host instance and passed to the trusted port; it is not caller authority
or a persisted audit record. Existing events remain payload-free invalidations, not
mutation notifications; no origin event/deduplication protocol is invented here.

True means Stop was requested. False means no matching local generation. Existing
Stop keeps SSE alive for the saved partial answer; neither result acknowledges that
save, and neither cancellation nor error guarantees rollback. Revoke/disable/shutdown
before dispatch prevents it; already-dispatched Stop is irreversible. Structural
mutations, switches, resets and same-identity replacement invalidate old selection
epochs; pagination alone does not. Retained bindings cannot survive instance replacement.

Fixed command diagnostics include `PLUGIN_COMMAND_REQUEST_INVALID` (400),
`PLUGIN_COMMAND_UNAVAILABLE` (503), `PLUGIN_COMMAND_TARGET_UNAVAILABLE` (409),
`PLUGIN_COMMAND_FAILED` (500), `PLUGIN_COMMAND_CANCELLED` (409), and the existing
stale/access/permission/limit codes with operation `commands.chat.generation.stop`.
The dispatch has no asynchronous owner task/deadline: synchronous trusted code cannot
be preempted. A faulty async adapter is rejected and its rejection observed; this is
not a sandbox capable of undoing its ambient side effects.

`C:\AI\bookbound-app\tools\plugin-examples\selected-chat-stop\` is the independent
trusted command reference, explicitly composed only by tests. The existing read-only dev preset marks the command unavailable,
as it has no command owner; its starter/smoke remain read-only. No built-in migration
is justified for this minimal experiment. API v1 is still experimental/unpublished;
this additive operation does not change the existing read contract.

## Named selected-chat invalidations (PL1.6)

Trusted adapters additionally receive frozen `events` with exactly
`subscribeSelectedChat(listener)`. Supply **one function only**; no target, IDs,
options, event names or capabilities can be submitted. It returns an idempotent
unsubscribe function. Admission and every callback require `context.chat.read`
for the actual lifecycle-bound instance, using the existing host access controller.
Optional declarations alone grant nothing. There is no new capability or authority.

This is a **payload-free invalidation**, not a message-saved event or event history.
The callback receives zero arguments even if the host source supplies data. It tells
the adapter to request a new snapshot through `context.getSelectedChat()` if needed.
Subscribe does not implicitly read context or promise an initial notification; an
initial read remains explicit. No messages, IDs, secrets, origin fields or revisions
are broadcast. Operation origin and deduplication for mutations remain future work.
A coalesced callback may describe several changes and never authorizes a write.

`createPluginEventHost({ access, subscribe? }).bind(actualLifecycle)` implements
the same boundary as the composition. The host-only source contract is
`subscribe(onInvalidate, onClose) -> unsubscribe`, with a synchronous function result.
`onClose` is terminal for that subscription. The source must release listeners;
invalid adapters fail with fixed safe diagnostics. Missing sources do not prevent
read-only host activation, but subscribing fails with `PLUGIN_EVENTS_UNAVAILABLE`.
Source functions must be closures or bound methods; the host does not supply their
original `this`. Never expose the source or its owner to plugins or an RPC peer.

The real workspace port now supplies `subscribe`. Internal
`createSelectedChatNotifications()` owns only bounded listener records and a
`revision/loading/isGenerating` signature, no chat state, payload queue or event log.
`useChatContextPort` publishes after React commit, never from a render/read call.
Native selection/reset/load admission and rendered loading/generation status changes
invalidate context; ordinary pagination and unrelated owner renders do not. Existing
message mutations can advance the admission epoch; this is not a content version
or proof of persistence. Render-time admission observation and existing refs are
unchanged; there is still no transactional concurrent-render snapshot guarantee or
notification for ref-only changes that never cause a commit. No polling is added.

Callbacks run asynchronously and coalesce repeated invalidations. One subscription
has at most one callback in flight and one pending invalidation; different subscribers
are independent. Sync throws and async rejections are observed and stay local.
Unsubscribe, grant replacement/revoke, stop/shutdown and owner unmount synchronously
detach sources and suppress queued/future callbacks. Regrant/reactivation does not
revive old subscriptions: explicitly subscribe again using the current bound API.
Owner StrictMode effect reopening does not retain old listener records.

Defaults: **128 subscriptions per access controller, 32 per instance**, independently
of pending reads; `accessOptions.maxSubscriptions` / `maxSubscriptionsPerInstance`
accept safe integers from 1 to 1024. The real owner source also caps listeners at 128.
A closed subscription with a still-running callback retains its budget until actual
settlement, even though source/lifecycle/grant listeners are detached. A permanently
unsettled callback requires host restart to recover its slot. Already-running trusted
JavaScript cannot be preempted; unsubscribe/revoke does not stop arbitrary code,
cancel a separate read, or roll back side effects. Synchronous infinite loops remain
outside this trusted-host protection. There is no sandbox or external loader here.

Safe `events.chat.subscribe` diagnostics additionally include
`PLUGIN_EVENT_LISTENER_INVALID`, `PLUGIN_SUBSCRIPTION_LIMIT`,
`PLUGIN_EVENTS_UNAVAILABLE`, `PLUGIN_EVENT_SOURCE_INVALID` and
`PLUGIN_EVENT_SOURCE_CLOSED`. No private source exception or caller data is included.

```javascript
// Inside a trusted activate({ context, events, onDispose }):
const unsubscribe = events.subscribeSelectedChat(async () => {
  const snapshot = await context.getSelectedChat();
  // A detached status snapshot only; command admission rechecks any captured target/epoch.
  console.log(snapshot);
});
onDispose(unsubscribe); // Explicit cleanup is idempotent; the host also closes it on stop.
```

Active adapters exercise this boundary in isolated fixtures only. Builtin plugin UI,
server routes, grants persistence, package loading and write commands are unchanged.

## Original empty app-owned host lifetime (PL1.7, before PL7 package registration)

`C:\AI\bookbound-app\src\app\AppShell\AppShell.jsx` calls
`usePluginHost(chat.pluginContext)` without passing the result to features or UI.
`C:\AI\bookbound-app\src\app\AppShell\usePluginHost.js` retains one inert app-only
owner and mounts it from `useEffect`, never from render. The default composition
creates an empty host: no registration, grant, activation, context read, source
subscription, timer, global, storage access or external import is added at startup.
Ordinary chat/character/status changes reuse the existing port and host.

`C:\AI\bookbound-app\src\app\AppShell\pluginHostOwner.js` supplies the app-only
`createPluginHostOwner()` lifetime. Its frozen handle has `mount(chatContext)` returning
idempotent cleanup, `getHost()` (null until ready/while stopping/when blocked) and
`getStatus()` returning a detached `{ state, reason }`. States are `idle`, `ready`,
`stopping`, `blocked`; reasons are null, `initialization`, `cleanup`. These are fixed
owner-local diagnostics, not a public plugin API, observable UI state or raw errors.
An optional trusted `createHost` factory is only a test seam; it never reaches an
adapter. Host/grant authority stays in app composition and is not published globally.

Effect cleanup clears access to the host and calls its shutdown synchronously,
closing admission and detaching subscriptions before returning. React cannot await
effect cleanup: the owner retains a drain barrier. StrictMode effect replay and port
replacement wait for the previous **registry-owned lifecycle cleanup** before creating
a fresh empty host. Superseded pending mounts and unmount during drain never start
a replacement. A stale cleanup cannot stop the current mount. Grants/registrations
are never copied to the new host. Only the latest pending mount is retained, without
a growing promise-handler queue per port change. Source-owner cleanup remains independent.

Initialization failure and non-graceful/throwing/rejected shutdown stay local, with
no raw exception in status. They block automatic restart within this owner, including
port changes and StrictMode effect replay. Late settlement cannot remove quarantine;
there is no retry UI or reset API in this stage. A wholly new shell owner/page reload
is not a process-wide quarantine or proof that arbitrary trusted work has stopped.

This barrier does **not** preempt arbitrary JavaScript, wait for unregistered async
work, or add cancellation/rollback guarantees beyond the existing host. A running
event callback is not automatically a lifecycle disposer; adapters must register
owned cleanup explicitly. The app still activates no plugins. Sandbox authentication,
external loading, persisted grants, manager/UI, write commands, built-in migration
and a complete Scene Notes plugin remain separate stages. Live owner acceptance is
not inferred from automated checks or an instruction to continue.

The static app import includes the host's pure contract modules in the startup
bundle. Local PL1.7 build: main JS **1513.21 kB raw / 484.96 kB gzip**, versus PL1.6
**1488.96 / 476.95 kB** (**+24.25 / +8.01 kB**). This is a size measurement, not a
startup latency benchmark. The existing Vite >500 kB warning and chunk policy remain.

## Standalone read-only reference (PL1.8)

`C:\AI\bookbound-app\tools\plugin-examples\selected-chat-status\` contains a real
manifest and independent native ESM trusted adapter, with no internal imports or
production consumers. It requests only `context.chat.read`, explicitly reads on
activation, then rereads on payload-free invalidations using one serialized pump.
An invalidated in-flight result is discarded. Its owned disposer unsubscribes and
drains running read/observer work within the existing host cleanup deadlines.
Read failure produces only `{ state: 'unavailable', snapshot: null }`; there is no
polling, retry loop, persistence, chat mutation or raw exception forwarding.

`createSelectedChatStatusPlugin({ onUpdate })` injects a trusted development observer,
not a new plugin-facing UI operation, grant authority or sandbox transport. Regrant
requires explicit disable/enable to subscribe again; previously presented snapshots
are not retracted automatically on revoke because there is no grant-change event.
Already-running observers cannot be preempted; an unsettled disposer preserves
cleanup quarantine. See the example README for precise contracts and limitations.

Isolated tests and the opt-in PL1.10 trusted dev smoke import/activate this reference.
The `plugin-status` workspace
fixture uses the existing app-owned host hook, synthetic host consent and the real
workspace port. This fixture does not install packages or modify built-ins.

## Text/prompt contributions and namespaced tools (PL5)

`C:\AI\bookbound-app\src\core\plugins\contributions.js` supplies a host-only
`createPluginContributionHost()` injected into `createPluginHost({ contributions })`.
It binds registrations to real lifecycle/access leases; it is not exported through
isolated RPC or SDK runtime. PL7 loads client packages without contribution adapters.

`text.register(stage, options, handler)` distinguishes `display` (presentation only),
`permanent` (native save), `edit` (explicit native edit), and `prompt` (request-only).
Handlers get `{ text, context }` and `{ signal }`, return a string, and have no write
command or provider payload. `prompt.register(options, handler)` receives only a
projected native target/model/mode and available token budget, returning a bounded
role/position contribution or null. `tools.register(options, handler)` accepts a
description and bounded object-root schema; the host creates the provider-safe name.
Registration returns a synchronous idempotent disposer; lifecycle/grant replacement,
disable, safe mode and shutdown release registrations and reject pending results.

Deterministic order is descending integer priority (−1000…1000), then lexical
plugin/kind/ID. Text/prompt error policy is skip by default or fail with a fixed code.
Prompt conflict keys select the first accepted contribution. Defaults: 64 registrations,
250 ms per handler, 2 seconds per preparation, 256 KiB text, 64 KiB prompt content,
and 4096 contributed tokens; per-contribution tokenBudget and native context budget
are also binding. Schema and argument limits are documented in
`C:\AI\bookbound-app\tools\plugin-sdk\README.md`. Timers cannot forcibly preempt
arbitrary synchronous trusted code; cancellation is not rollback. Timed-out work
retains the existing access-resource budget until it settles.

The app-owned host supplies only a display adapter through CenterWorkspaceSheets,
ChatViewport and ChatMessageCard to MessageDecorator. The adapter is null for an
empty registry. It observes registration/revocation and checks the existing selection
epoch, request signal and owner lifetime. The display hook discards late source changes
and runs before existing macros/regex/HTML sanitization, never updating native messages.
Timeline previews and UI-kit showcases do not implicitly execute chat plugins.

`C:\AI\bookbound-app\server\services\pluginTextMutation.js` runs permanent/edit
hooks inside the existing canonical file-mutation lock. It checks file stat fingerprints
and contribution revision immediately before native commit; no stable message IDs,
cross-process lock, new data store or atomic rollback guarantee are introduced.
`C:\AI\bookbound-app\server\services\promptPreparation.js` is the shared async
boundary for HTTP preview, initial reply/swipe/continue and refusal fallback. The
synchronous compiler may return a host-only deferred finish closure, called once after
contributions; native macros/lore/regex are not compiled twice. Contributions enter
canonical pre/post-history/depth buckets before history budget selection. Prompt text
transformations preserve vision token costs and are skipped if they grow beyond budget.
Streaming retry reuses the prepared snapshot; refusal fallback prepares for its own
model. Independent previews may differ for nondeterministic hooks/native macros.

HTTP dry-run strips caller-provided prepared contributions, deferred mode and tool
definitions/instructions. Prompt Preview renders blocks and sanitized trace as text,
with cancellation and current-selection ownership, without saving or contacting a
provider. Provider conversion, role squashing and cache breakpoints remain in the
existing adapters, operating on final prepared text. The existing tool registry and
executor handle namespaced plugins alongside built-ins; global availability and leases
are rechecked before transport, entire batch admission, each handler and replay. The
per-generation ledger executes matching call-ID replays once and rejects conflicts.

The reference is documented at
`C:\AI\bookbound-app\tools\plugin-examples\memory-contribution\README.md`.
PL5 tests use synthetic providers and private temporary data only; external execution,
hosted CI, physical phones and detailed owner acceptance are not claimed.

## Check this step

The read-only CLI at `C:\AI\bookbound-app\tools\plugin-dev\validate.js` checks a
chosen stable local directory using the real core manifest/API rules, bounded UTF-8
JSON reads and entry presence/containment checks. It does not read/import entry source
or execute npm scripts. Its dev availability catalog distinguishes the implemented
`context.chat.read` operations from declared but unavailable storage/UI permissions:
required unavailable capabilities fail, optional ones warn. This is not grant admission,
an external loader, ESM syntax/export validation or a hostile-filesystem security
boundary. No production consumer imports the tool. Exact commands, safe diagnostics,
TOCTOU/hard-link limitations are in `C:\AI\bookbound-app\tools\plugin-dev\README.md`.

From `C:\AI\bookbound-app`, using the project's supported Node.js version:

```powershell
node --import ./tests/setupAliases.js --test tests/pluginContracts.test.js
node --import ./tests/setupAliases.js --test tests/pluginRegistry.test.js
node --import ./tests/setupAliases.js --test tests/pluginAccess.test.js
node --import ./tests/setupAliases.js --test tests/pluginChatAdapter.test.js
node --import ./tests/setupAliases.js --test tests/pluginHost.test.js
node --import ./tests/setupAliases.js --test tests/pluginEvents.test.js
node --import ./tests/setupAliases.js --test tests/pluginHostOwner.test.js
node --import ./tests/setupAliases.js --test tests/pluginStatusExample.test.js
node --import ./tests/setupAliases.js --test tests/pluginDev.test.js
node tools/plugin-dev/validate.js tools/plugin-examples/selected-chat-status
node --test tests/pluginDevFixture.test.js
node tools/plugin-dev/smoke.js
node --test tests/pluginAuthoring.test.js
node --test tools/plugin-dev/examples/authorStatus.test.js
node --test tests/pluginStarter.test.js
npm.cmd run lint
npm.cmd test
npm.cmd run build
npm.cmd run test:browser
```

Tests use synthetic manifests and existing isolated fixtures. No external plugin,
owner library, paid provider, or tunnel is needed. These checks do not replace
the separate PL7 installation and manager tests.

`C:\AI\bookbound-app\tests\browser\pluginRegistry.spec.js` additionally runs the
real contract/registry modules as browser ESM in the isolated Chromium harness.
It checks duplicate operations, cleanup, instance identities, and late cancellation
without connecting the registry to the owner application or loading external code.
`C:\AI\bookbound-app\tests\browser\pluginAccess.spec.js` checks the grant/context
boundary, denial/forgery, revocation/regrant and stale/disabled contexts in Chromium.
`C:\AI\bookbound-app\tests\browser\pluginWorkspace.spec.js` composes those modules
with the real chat workspace and checks load admission, A → B → A, reset/revoke,
character transitions, pagination/editing and generation/Stop, plus retained hook ports
after unmount. All HTTP is mocked; no owner data or screenshots/video/traces are used.
`C:\AI\bookbound-app\tests\browser\pluginHost.spec.js` checks composed host admission,
bound contexts, revocation before activation, reactivation and reentrant shutdown
with independent cleanup as real browser ESM. The workspace probe now uses this
composition instead of constructing registry/grants/bindings manually.
`C:\AI\bookbound-app\tests\browser\pluginEvents.spec.js` checks native event ESM,
payload stripping/coalescing, permission admission, queued revocation, owner closure
and local async listener errors. `C:\AI\bookbound-app\tests\pluginEvents.test.js`
also checks subscription budgets, unsettled callback accounting, source failures,
reentrant admission/cleanup and independent subscribers.
`C:\AI\bookbound-app\tests\pluginHostOwner.test.js` checks inert construction,
empty defaults, drain/reentrant cleanup, superseded mounts, local failure/quarantine,
real read/event cancellation and app authority boundaries.
`C:\AI\bookbound-app\tests\browser\pluginHostOwner.spec.js` runs the app hook with
React StrictMode and the real selected-chat port, checks generation/status commits,
port replacement, pending read cancellation, local initialization failure and failed
trusted cleanup quarantine without breaking normal fixture UI.
`C:\AI\bookbound-app\tests\pluginStatusExample.test.js` and
`C:\AI\bookbound-app\tests\browser\pluginStatusExample.spec.js` exercise the
standalone reference, default-deny/initial reads, serialized/coalesced work, stale
result suppression, safe failures, revoke/reactivation, draining/quarantine, real
workspace switching/generation/Stop and StrictMode/unmount without production imports.
`C:\AI\bookbound-app\tests\pluginDev.test.js` validates the opt-in local Node checker,
its safe JSON CLI/exit codes, bounded UTF-8/short/growing reads, link/entry checks,
required failures/optional warnings and absence of entry execution or production imports.
`C:\AI\bookbound-app\tests\pluginDevFixture.test.js` checks the synthetic fixture and
explicit trusted reference smoke: empty/default-deny host, detached complete commits,
existing admission epochs/events/stale reads, revoke/restart, cleanup/drain/quarantine,
independent runs and native JSON CLI. `C:\AI\bookbound-app\tools\plugin-dev\README.md`
documents the fixture's host-only authority and Node ambient-code limitations. The
read-only validator never executes entries; the separate smoke executes only the fixed
trusted local reference. No app/server module imports either tool.

`C:\AI\bookbound-app\src\core\plugins\authorContracts.js` defines JSDoc-only
snapshots/context/events/Stop command, cleanup/listener callbacks and trusted activation
adapter shapes. Actual host/context/events reference these in comments, without
runtime imports. These are descriptions of existing contracts, not a TS compilation,
new runtime boundary or manifest-selected exports. Existing validation remains binding.
`C:\AI\bookbound-app\tools\plugin-dev\authoring.js` explicitly reexports twelve
existing dev/core values and aliases typedefs for local trusted author tests. It never
imports a plugin or creates a host at import time, and does not expose unbound
registry/access constructors. Its fixture has host-only authority; plugins still receive
only a real frozen bound activation context. The complete two-test author example
and `C:\AI\bookbound-app\tests\pluginAuthoring.test.js` check export identity, real
contract shapes, safe diagnostics and independent native execution without writes.
Local dev entrypoints are not a published SDK or production/standalone package.

`C:\AI\bookbound-app\tools\plugin-starter\selected-chat-status\` contains a small
private dependency-free native ESM project that can be copied and edited separately.
Its initial plugin source intentionally copies the tested trusted reference; only its
host test imports an explicitly configured local trusted dev entrypoint. No registry,
grants, scheduler or core contracts are copied. Eight adapter unit tests use small
API doubles; six integration tests use the actual synthetic fixture/lifecycle.
`C:\AI\bookbound-app\tests\pluginStarter.test.js` validates the template and executes
both suites from a copied project/another cwd, plus configuration/privacy/no-write and
read-only checker boundaries. This is separate from the React/Vite SDK workflow.

`C:\AI\bookbound-app\tests\pluginCommands.test.js` covers exact requests, separate
permissions, current selected identity/epoch, caller mutation, owner reentrancy, shared
budgets, revoke/disable/shutdown, instance replacement, safe failures, and actual stream
owner admission. `C:\AI\bookbound-app\tests\pluginStopExample.test.js` exercises the
trusted command reference and its cleanup/recovery, import boundaries and deliberate
read-only dev-preset rejection. `C:\AI\bookbound-app\tests\browser\pluginCommands.spec.js`
uses the real React workspace/host/stream owner to check selected Stop and saved partial
answer, switch/reset/clear/demo, A → B → A, swipe/delete, pagination, revoke/reactivation
and StrictMode/unmount. No owner data, provider, screenshot, video or trace is used.
