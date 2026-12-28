# Selected Chat Status — local trusted read-only starter (PL1.12)

Copy this entire directory to your own development directory. It is a small private
native ESM project with **no dependencies, no npm install and no build**. Supported
Node.js is **24.24.0+ in 24.x**, matching the application. It is not a published SDK,
React/Vite starter, installable plugin package or external plugin loader. There is no
UI, storage, network, generation command or automatic application registration.

## Files and editing

- `index.js` is an **editable copy** of the trusted Selected Chat Status reference.
  The application repository tests keep this initial template aligned with that
  reference; your copied source is yours to change. It imports no application files,
  dev host, SDK or reference source. No shared runtime/lifecycle/grant implementation
  is copied. It only consumes the existing read/event/cleanup activation context.
- `manifest.json` requests only required `context.chat.read`; change the ID, name and
  plugin version for your project. Requests are not grants. `entry.client` is data for
  the read-only checker, not an execution instruction for these tests.
- `tests/status.test.js` contains eight offline unit tests with tiny API doubles.
  Doubles test the adapter only; they do not replace or prove real host grants,
  admission epochs, stale reads or lifecycle limits.
- `tests/host.test.js` contains six integration tests using the real existing synthetic
  fixture, explicit consent, reads/status/switch/clear, revoke/regrant/restart,
  observer drain and safe activation failure. It explicitly imports `../index.js`;
  it never imports code selected by `manifest.entry.client`.
- `package.json` is private and contains only the two explicit test scripts. There
  are no install/build hooks, package downloads, lockfile or publication exports.

The factory's injected `onUpdate` observer is a trusted dev seam, not a supported
application UI contribution. It emits `{ state: 'ready', snapshot }` or a fixed
`{ state: 'unavailable', snapshot: null }`; snapshots contain only selection epoch,
chat identity and loading/generation booleans. It retains independent work per
activation, serializes initial/event reads and drains observer work via a disposer.
Subscribe alone does not promise an initial event. Regrant does not revive a closed
subscription: disable then explicitly enable again.

## 1. Copy and run offline unit tests

Example for this checkout, with an explicit destination you own:

```powershell
Copy-Item -LiteralPath 'C:\AI\bookbound-app\tools\plugin-starter\selected-chat-status' -Destination 'C:\AI\my-status-plugin' -Recurse
Set-Location -LiteralPath 'C:\AI\my-status-plugin'
npm.cmd test
```

Choose a fresh destination, not an existing project to overwrite. On Linux/macOS use
your usual directory-copy command and `npm test`. Native Node is also sufficient:
`node --test tests/status.test.js`. This first command needs no application checkout
or environment variable and executes all eight tests, with no skipped host test.

## 2. Run against an explicit trusted local synthetic host

Keep a supported application checkout available separately. Configure the exact
local **trusted** dev entrypoint, never downloaded/arbitrary code:

```powershell
$env:NEXUSTAVERN_PLUGIN_DEV_URL = 'file:///C:/AI/bookbound-app/tools/plugin-dev/authoring.js'
npm.cmd run test:host
```

Native equivalent: `node --test tests/host.test.js`. On Linux/macOS, use a local
`file:///absolute/checkout/tools/plugin-dev/authoring.js` URL and `npm run test:host`.
URL-encode spaces and reserved path characters. This is an explicit import chosen by
the trusted test composer, not package discovery, a manifest loader or a sandbox.
The test accepts a local `file:` URL ending in `/authoring.js`, with no host, query
or fragment. Missing/bad configuration fails with a fixed message; it does not scan
for a checkout or silently skip tests. URL shape is **not authentication of content**.
You are responsible for trusting the file and its imports before execution.

Only the test composer imports the dev module and retains fixture/host/grant/commit
authority. The adapter receives existing lifecycle-bound APIs, never those objects.
The fixture uses synthetic data and local consent, not your application library.
Use explicit test filenames above: `node --test` without filenames also discovers
the host tests, so it requires the environment variable.

## 3. Validate the local manifest separately

From any directory, pass an absolute copied project directory to the read-only checker:

```powershell
node C:\AI\bookbound-app\tools\plugin-dev\validate.js C:\AI\my-status-plugin
```

This checks the current manifest rules, dev capability availability and local entry
presence. It reports `execution: "not-performed"`; it does not read/import entry
source, run scripts, grant access or test JavaScript syntax/exports. A passing checker
is not evidence of safe execution. The two test commands above are separate explicit
execution of your trusted local source. They do not write files or call paid APIs.

## Trust and scope

Native Node execution is **not a sandbox**. The local dev module, plugin and observer
have ambient Node authority; arbitrary synchronous work cannot be preempted. Local
URL filtering does not isolate code or prevent exfiltration. Running tests/validation
does not install or enable a plugin in the normal application, publish an SDK, prove
third-party security or complete the future independent React/Vite/Scene Notes workflow.
No automatic refresh/HMR, archiving or application UI is provided in this step.

The original trusted reference and host documentation remain in the application
checkout under `tools/plugin-examples/selected-chat-status/` and
`tools/plugin-dev/README.md`. This template is a starting point for your own tests,
not a second application chat owner or an alternate registry/access implementation.

Local Windows / Node.js 24.24.0 validation passed all eight offline tests and all six
real-host tests, including native runs from another cwd and both offline npm scripts
in a copied project. The repository also checks an edited manifest and a deliberately
broken copied source: tests fail, then pass after restoration. No install/build or
project file changes occurred during those commands. Hosted CI and other operating
systems are not confirmed by this local validation.
