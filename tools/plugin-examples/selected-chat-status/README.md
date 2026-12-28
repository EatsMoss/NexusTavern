# Selected Chat Status — trusted read-only development example (PL1.8)

This standalone native ESM example exercises Bookbound's experimental selected-chat
context, named invalidations and lifecycle cleanup. It imports no host internals,
React, browser APIs or dependencies. It is **not** a published SDK, installable
external package, sandbox, production plugin UI or a complete Scene Notes plugin.

Files:

- `C:\AI\bookbound-app\tools\plugin-examples\selected-chat-status\manifest.json`:
  one required capability, `context.chat.read`, no optional permissions.
- `C:\AI\bookbound-app\tools\plugin-examples\selected-chat-status\index.js`:
  `createSelectedChatStatusPlugin({ onUpdate })` returns a frozen `{ activate }`
  trusted host adapter. Construction is inert; every activation owns its own work.

## How it works

The host must validate/register the manifest and explicitly grant the read permission
before enable. The adapter receives only the existing frozen activation context. It
never receives a registry, grants controller, workspace, target or authenticated fetch.

Activation registers lifecycle cleanup, subscribes with **one listener function**,
then performs the explicit initial **zero-argument** `context.getSelectedChat()`.
Invalidations receive no payload and ask for another read. One shared pump serializes
the initial read, invalidations and async `onUpdate` work; it retains one pending
invalidation, no snapshot cache, history or unbounded task queue. A result invalidated
while reading is discarded before presentation. This is not a concurrent-render
transaction or a guarantee that a presented snapshot stays current afterward.

`onUpdate(update)` is a **trusted development observation seam**, not a new Plugin API
operation or UI contribution. The fixture injects it; a future external plugin must
use approved host UI contracts instead of arbitrary callbacks. Updates are:

```javascript
{ state: 'ready', snapshot: { selectionRevision: 1, chat: {
  cardId: 'Fixture.json', chatFile: 'first.jsonl', loading: false, isGenerating: false,
} } }
// Empty/demo/uncommitted selections use chat: null.
{ state: 'unavailable', snapshot: null }
```

Read failure replaces the displayed snapshot with a fixed unavailable state, without
raw errors or automatic retry/polling. A later invalidation can recover. Observer
failures during activation fail activation; later observer failures stay local to
the host event callback and do not prevent another invalidation. Private messages,
provider settings, secrets, setters and mutation targets never cross the read API.

Disable/shutdown aborts the lifecycle, immediately closes future work and unsubscribes.
The registered disposer also waits for the running read/observer; existing host
cleanup deadlines and quarantine apply if it does not settle. Already-running
trusted observer code cannot be preempted. Stop does not roll back side effects or
prove that an unsettled observer has terminated.

Revoke closes the host subscription and cancels permission-bound pending reads.
Regrant alone does not revive the subscription; explicitly disable then enable with
the required grant to restart. Previously presented snapshots are not automatically
retracted by revoke: no grant-change event exists in this contract. The example does
not claim such a notification. Revoke never authorizes subsequent reads or writes.

## Isolated checks

From `C:\AI\bookbound-app`, with Node.js 24.24.0 in the supported 24.x range:

```powershell
node --import ./tests/setupAliases.js --test tests/pluginStatusExample.test.js
node tools/plugin-dev/validate.js tools/plugin-examples/selected-chat-status
node tools/plugin-dev/smoke.js
npm.cmd run test:browser -- pluginStatusExample.spec.js
```

`C:\AI\bookbound-app\tests\browser\pluginStatusFixture.jsx` composes the real
app-owned host hook with the real chat workspace, this adapter and a synthetic
observer. Only the isolated harness `/?fixture=plugin-status` supplies buttons for
explicit register/grant/enable/revoke/disable/unmount and output inspection. These
controls are **not** production manager UI. The browser suite mocks all HTTP and
uses no owner library, paid provider, screenshots, traces or external execution.

Neither `src` nor `server` imports this example. It is not a PL7 package.
The manifest entry is data only; no files are written to user data. The test runner and separate
PL1.10 dev smoke explicitly import trusted development source by its known local path.

PL1.9 provides a read-only local manifest/availability/entry-presence check at
`C:\AI\bookbound-app\tools\plugin-dev\validate.js`. It never imports this entry or
grants access; successful validation does not prove ESM syntax, exports or sandbox
safety. See `C:\AI\bookbound-app\tools\plugin-dev\README.md` for exact limits.

PL1.10 adds an opt-in native Node smoke at
`C:\AI\bookbound-app\tools\plugin-dev\smoke.js`. Unlike the read-only validator,
it explicitly imports this trusted reference and runs ten lifecycle/read/event checks
with the real host and a synthetic owner, without paths/options for external code.
It reports `execution: "trusted-reference-only"`, not sandboxed execution. Synthetic
grants and registration exist only in that dev run; production is still unchanged.

PL1.11's local trusted author-test entrypoint is
`C:\AI\bookbound-app\tools\plugin-dev\authoring.js`. The complete two-test example at
`C:\AI\bookbound-app\tools\plugin-dev\examples\authorStatus.test.js` composes this
explicitly imported reference with the existing synthetic fixture and consent/cleanup
contracts, using no internal `src` imports or alias loader. It is a checkout-local dev
test, not an independently published SDK/starter or manifest-entry loader:

```powershell
node --test C:\AI\bookbound-app\tools\plugin-dev\examples\authorStatus.test.js
```

PL1.12 adds the copyable local trusted read-only project at
`C:\AI\bookbound-app\tools\plugin-starter\selected-chat-status\`. Its initial
source is an intentional editable copy of this reference, checked for alignment by
the repository; the copied plugin has no reference/internal imports. Its offline
unit tests and separately configured real-host tests execute outside this checkout
without dependencies or builds. Only the host test explicitly imports a trusted local
dev entrypoint. This is not a published SDK or an external runtime; see the starter's
README for copy/native/npm commands and ambient Node limitations.
