# Experimental local plugin development tools (PL1.9–PL1.12)

The PL1.9 **read-only Node validator** checks the current trusted read-only preset.
It is not a loader, installer, published SDK, sandbox, production admission check,
signature validator or authorization decision. The validator executes no plugin code;
PL1.10's separate opt-in smoke explicitly executes only the fixed trusted reference.
The app never imports this validator. PL7 loads approved client packages through
a separate installer. For installable ZIPs use the [SDK guide](../plugin-sdk/README.md),
not the trusted PL1 examples below.

From `C:\AI\bookbound-app`, with supported Node.js **24.24.0+ in 24.x**:

```powershell
node tools/plugin-dev/validate.js tools/plugin-examples/selected-chat-status
node tools/plugin-dev/validate.js --help
node --import ./tests/setupAliases.js --test tests/pluginDev.test.js
```

Use an absolute directory path if your working directory is elsewhere. Exactly one
directory argument is required. There is no automatic directory scan, default owner
data path, network access, npm lifecycle execution or filesystem output. The CLI emits
one JSON line to stdout and exits **0** for success/help, **1** for a failed check or
invalid arguments. Diagnostic messages do not echo supplied directories, submitted
manifest text, unknown permissions, raw exceptions or stack traces.

## Checks and output

`C:\AI\bookbound-app\tools\plugin-dev\check.js` exports:

- `checkPluginDirectory(directory)`: a detached JSON-safe check result.
- `getPluginDevCapabilityCatalog()`: detached availability for this dev preset.

The CLI at `C:\AI\bookbound-app\tools\plugin-dev\validate.js` uses the same checker.

The checker reads only `manifest.json`, at most the core **64 KiB** manifest limit plus
one overflow byte. It rejects invalid UTF-8/BOM JSON, then calls the existing core
JSON parser, semantic manifest validator and actual host API compatibility check.
It does not replace those rules or accept a caller-supplied API/grants override.

It walks the validated client entry path, checks directories and a regular final file,
rejects symbolic links/junctions inside the chosen root and checks canonical containment.
The supplied plugin root itself must be a non-linked directory; its parent path is
resolved canonically. A valid entry path ends in `.js` or `.mjs` according to the core
manifest contract. The entry's bytes, syntax, imports, exports and runtime behavior are
**not checked**. An empty file or invalid JavaScript can pass this presence check.
Run the plugin's own build and tests separately. No code is imported from `entry.client`.

Availability is explicitly separate from the experimental declarations catalog:

| Capability | Current trusted dev operations | Check behavior |
| --- | --- | --- |
| `context.chat.read` | `context.getSelectedChat`, `events.subscribeSelectedChat` | Experimental implemented; still needs explicit host consent |
| `storage.read` | None | Required: failure; optional: warning |
| `storage.write` | None | Required: failure; optional: warning |
| `ui.panel` | None | Required: failure; optional: warning |
| `commands.chat.generation.stop` | None in this read-only preset | Required: failure; optional: warning |

PL1.13 implements Stop only when the real host is explicitly composed with a command
owner. This preset has no such owner and intentionally remains read-only. The separate
trusted command reference and its repository/browser tests live at
`C:\AI\bookbound-app\tools\plugin-examples\selected-chat-stop\`; they are not
executed by this checker or added to the copyable read-only starter.

Required unimplemented capabilities fail with `PLUGIN_DEV_REQUIRED_UNAVAILABLE`.
Optional unimplemented capabilities produce `PLUGIN_DEV_OPTIONAL_UNAVAILABLE` warnings
on an otherwise successful check. Unknown capabilities fail core manifest validation;
they are never reflected into diagnostics. Availability does not prove an
installed package or a running lifecycle has a grant. Successful reports include the
validated plugin ID/version, real host API version, capability availability and:

```json
{
  "ok": true,
  "code": "PLUGIN_DEV_CHECK_PASSED",
  "checks": { "manifest": "valid", "entry": "present-local-file" },
  "execution": "not-performed"
}
```

This is the common portion of a full report; the CLI also includes plugin/api,
requested capabilities and warnings. Every result states `execution: "not-performed"`.

## Safe diagnostics

| Code | Meaning |
| --- | --- |
| `PLUGIN_DEV_ARGUMENTS_INVALID` | Supply exactly one directory, or `--help` |
| `PLUGIN_DEV_DIRECTORY_INVALID` | Missing, inaccessible, linked or non-directory root |
| `PLUGIN_DEV_MANIFEST_UNAVAILABLE` | Missing, unreadable or non-regular manifest |
| `PLUGIN_DEV_MANIFEST_TOO_LARGE` | Raw manifest exceeds the core byte limit |
| `PLUGIN_MANIFEST_INVALID` / `PLUGIN_MANIFEST_VERSION_UNSUPPORTED` | Existing core shape/JSON/semantic/version error |
| `PLUGIN_API_INCOMPATIBLE` | Existing core API compatibility error |
| `PLUGIN_DEV_ENTRY_UNAVAILABLE` | Missing entry or file/directory mismatch |
| `PLUGIN_DEV_PATH_UNSAFE` | Linked path component or canonical containment failure |
| `PLUGIN_DEV_REQUIRED_UNAVAILABLE` | Required capability has no dev host operation |
| `PLUGIN_DEV_CHECK_FAILED` | Fixed fallback for an unexpected local check failure |

Core errors preserve their existing status and allowlisted field. Dev file diagnostics
use only fixed `manifest` / `entry.client` fields; capability failures include only
validated catalog IDs. A failure returns the first relevant diagnostic, not a full
untrusted manifest or filesystem inventory.

## Limits

Use a stable local source/build directory. Filesystem checks are subject to concurrent
replacement (TOCTOU), platform-specific reparse behavior and hard links; this is **not**
a hostile filesystem security boundary. Hard links are not detected. The checker has
no independent deadline for a blocked filesystem. It does not stage assets, verify
integrity/author identity, validate the complete import graph, enforce sandbox/CSP or
make any package safe to execute. This check neither installs packages nor grants access.

## Trusted synthetic fixture and reference smoke (PL1.10)

This is a **separate, opt-in execution path**, not an execution option on the read-only
validator. `C:\AI\bookbound-app\tools\plugin-dev\smoke.js` accepts **no arguments**
except `--help` and explicitly imports only the bundled trusted Selected Chat Status
reference. It never selects/imports a plugin from manifest entry data, a supplied path,
an owner library, an extension directory or a network address.

```powershell
node tools/plugin-dev/smoke.js
node tools/plugin-dev/smoke.js --help
node --test tests/pluginDevFixture.test.js
```

The smoke emits one JSON line and exits **0** on success/help, **1** on failure/invalid
arguments. Successful reports have `code: "PLUGIN_DEV_SMOKE_PASSED"`, ten named passed
steps, seven reference observations, `cleanup: { graceful: true, subscriptions: 0 }`
and `execution: "trusted-reference-only"`. Help/argument rejection instead report
`execution: "not-performed"`. Failure uses only fixed stage names and diagnostics,
never raw errors, machine paths or snapshot content. No report file is written.

The smoke checks real host default-deny before consent, explicit initial read, status
invalidation, chat switch/empty selection, revoke, inert regrant, explicit reactivation,
disable and shutdown. Synthetic grants are issued **inside this dev scenario only**.
Revoke does not retract the last observation or stop arbitrary active code; regrant
does not restore a subscription. Explicit disable/enable remains necessary. Cleanup
is awaited even on a failed assertion; failure does not prove arbitrary work terminated.

`C:\AI\bookbound-app\tools\plugin-dev\fixture.js` exports
`createPluginDevFixture({ timeoutMs?, registryOptions?, accessOptions? })` for trusted
Node development tests. The returned frozen fixture contains:

- `host`: the real existing host, initially empty, with no grants. This is host-only
  authority, **never an object to pass to a plugin**. Register only explicitly imported
  trusted adapters, never arbitrary downloaded/manifest-selected JavaScript.
- `commit({ cardId, chatFile, loading, isGenerating })`: replace synthetic selection
  or change its status. Supply exactly four own enumerable data properties, a pair of
  trimmed nonblank bounded identity strings or both `null`, and two booleans. Unknown
  fields/getters are rejected. This mutates fixture data only, not an application chat.
- `snapshot()`: detached synthetic selection, two status flags, read counters, current
  source subscription count and closed status; never a plugin context or grant token.
  Source count zero means listeners detached, not proof that arbitrary async work ended.
- `shutdown()`: synchronously close admission/source subscriptions and await the real
  registry's lifecycle drain. Repeated calls share a promise; non-graceful cleanup is
  not automatically retried or cleared.

For a trusted development test, keep composition authority outside the adapter:

```javascript
import { createPluginDevFixture } from 'file:///C:/AI/bookbound-app/tools/plugin-dev/authoring.js';
import { createSelectedChatStatusPlugin } from 'file:///C:/AI/bookbound-app/tools/plugin-examples/selected-chat-status/index.js';

const fixture = createPluginDevFixture();
const manifest = {
  manifestVersion: 1, id: 'example.local-status', name: 'Local status', version: '1.0.0',
  api: { major: 1, minMinor: 0 }, entry: { client: 'index.js' },
  permissions: { required: ['context.chat.read'] },
};
try {
  fixture.host.register(manifest, createSelectedChatStatusPlugin({ onUpdate(value) {
    console.log(value.state); // Trusted dev observation, not a production UI slot.
  } }));
  fixture.host.setGrants(manifest.id, ['context.chat.read']); // Explicit synthetic consent.
  await fixture.host.enable(manifest.id);
  fixture.commit({ cardId: 'Fixture.json', chatFile: 'second.jsonl', loading: false, isGenerating: false });
  await new Promise((resolve) => setImmediate(resolve));
} finally {
  const result = await fixture.shutdown();
  if (!result.graceful) throw new Error('Synthetic fixture cleanup was not graceful.');
}
```

The example uses native Windows `file:///C:/...` ESM URLs and can run in a `.mjs`
development script from another cwd. The smoke CLI is the ready-to-run equivalent.

The fixture uses the existing `createSelectedChatAdapter`,
`createSelectedChatNotifications` and `createPluginHost`; it does not implement another
lifecycle, access controller or event scheduler. Its tiny synthetic state is the sole
owner **inside the fixture**, not a second application store. Changed identity advances
the existing admission epoch; status-only commits do not. It deliberately models only
committed identity/status: no React commit/StrictMode semantics, real workspace loading,
pagination, messages, provider generation, Stop/retry or persistence. Existing Chromium
workspace tests cover those application paths separately.

The smoke runner at `C:\AI\bookbound-app\tools\plugin-dev\smokeStatus.js` exports
`runSelectedChatStatusSmoke()` and retains only a count/latest observation during a run,
not an unbounded snapshot history. It uses the actual reference manifest/core parser.
The fixed reference and fixture have no network or filesystem mutation operations.
The Node process is **not a sandbox**: arbitrary trusted adapters can access ambient
Node APIs, block the event loop or ignore cancellation. Existing deadlines cannot
preempt synchronous infinite loops. This fixture is not production enablement, an
external runtime, a public SDK or a way to safely run untrusted plugins.

## Local author-test entrypoint and JSDoc (PL1.11)

`C:\AI\bookbound-app\tools\plugin-dev\authoring.js` is the **local experimental
host-side dev entrypoint**, not a plugin runtime import, versioned public package,
published SDK or external package loader. A trusted test can import one file instead
of reaching into multiple internal `src` modules. The entry is an explicit reexport
list: functions/classes are the exact existing implementations, not copied contracts,
wrappers or another host. Importing it does not create a host, read a manifest, import
a reference entry, execute scripts, grant permissions or write files.

| Exports | Existing responsibility |
| --- | --- |
| `PLUGIN_API_VERSION`, `isPluginApiCompatible` | Actual frozen host API version and compatibility rules |
| `parsePluginManifest`, `validatePluginManifest`, `getPluginManifestSchema` | Existing bounded JSON/semantic validation and detached schema |
| `getPluginCapabilityCatalog` | Experimental declarations, not implemented operations or grants |
| `PluginContractError`, `PluginRuntimeError`, `PluginAccessError` | Exact core safe error class identities |
| `checkPluginDirectory`, `getPluginDevCapabilityCatalog` | Read-only PL1.9 check and explicit dev availability |
| `createPluginDevFixture` | PL1.10 synthetic host-side composition, initially empty/default-deny |

No wildcard exports, unbound registry/access/context constructors, grant tokens,
loader functions, smoke runner or reference adapters are exported. A fixture's `host`
still contains authority for a **trusted test composer only**; do not pass the fixture,
its `host` or the authoring namespace to a plugin. The adapter receives only the
existing bound activation context. The normal application imports none of this tooling.

For editor assistance, the same file aliases JSDoc typedefs from their core owner:
`PluginManifest`, `PluginSelectedChat`, `PluginSelectedChatSnapshot`,
`PluginCleanupCallback`, `PluginSelectedChatListener`, `PluginReadContext`,
`PluginReadEvents`, `PluginActivationContext`, and `TrustedPluginAdapter`.
For example, the executable sample annotates its trusted adapter with:
`@type {import('../authoring.js').TrustedPluginAdapter}` (relative to the sample file).
These are **comment-only types**, not runtime exports. `PluginManifest` describes the
normalized result (both permission arrays); raw input remains checked at runtime.

`C:\AI\bookbound-app\src\core\plugins\authorContracts.js` owns the new read-only
context/adapter typedefs. Actual host/context/events functions reference those types
in comments. Contract-shape tests check the real frozen context keys, allowlisted
snapshot, payload-free listener, argument rejection, cancellation and same-context
deactivation. This is JSDoc/editor documentation, **not a TypeScript compiler run or
proof of static type correctness**. No compiler/dependency or TypeScript migration is
introduced. Integer/string limits, exact runtime arguments and safe diagnostics remain
enforced by the existing core implementations; comments cannot grant authority.

### Complete executable author-test example

`C:\AI\bookbound-app\tools\plugin-dev\examples\authorStatus.test.js` is a complete
two-test example using the entrypoint and an explicitly imported trusted reference.
It checks availability separately from consent, default-deny, initial/switch/status
reads, revoke, explicit reactivation after consent and awaited graceful cleanup.
It uses no internal source imports, alias loader, real chat files, provider/network,
package installation, generated project or production registration.

```powershell
node --test C:\AI\bookbound-app\tools\plugin-dev\examples\authorStatus.test.js
node --test C:\AI\bookbound-app\tests\pluginAuthoring.test.js
```

Both commands work from another cwd with supported native Node. The ordinary root
Node suite includes `pluginAuthoring.test.js`, which also runs the sample in a separate
native child runner and verifies no files are written to its temporary cwd. The sample
is intentionally not a standalone installable starter: it imports this checkout's
local dev entry/reference. Do not represent it as an independent SDK consumer or a
package safe for external execution. Use the existing read-only checker and smoke
separately; PL1.11 changes neither of their execution boundaries.

The 18 native authoring tests verify the exact 12-export list and implementation
identity, manifest/API/error behavior, detached catalogs, default-deny, actual bound
context/read/event shapes, argument rejection and real cleanup. Static import checks
ignore comment-only JSDoc type imports while still rejecting executable dynamic imports.
Windows / Node.js 24.24.0 validation passed: **18/18** authoring tests, **2/2** sample
tests, **213/213** plugin tests, **1571/1571** full Node tests, **43/43** Chromium,
lint/build and the existing reference smoke. Hosted CI and other operating systems
are not established by those local results.

## Copyable trusted read-only starter (PL1.12)

`C:\AI\bookbound-app\tools\plugin-starter\selected-chat-status\` is a separate
copyable private native ESM project: a manifest, an editable copy of the trusted
reference source, package scripts, eight offline unit tests and six real-host tests.
Copy it to your own directory; no application changes, dependencies, installation or
build are needed. The plugin itself imports neither this tooling nor application
source. The repository checks that the initial template source stays aligned with the
reference; a copied project can be edited independently.

Run `npm.cmd test` in the copy for offline adapter tests. For the separate
`npm.cmd run test:host`, explicitly set `NEXUSTAVERN_PLUGIN_DEV_URL` to the trusted
checkout's local `file:///C:/AI/bookbound-app/tools/plugin-dev/authoring.js` URL. Only
the host test imports that module and owns fixture/grant/commit authority; the adapter
receives only the real lifecycle-bound read/event APIs. Missing/bad configuration
fails rather than silently skipping tests or discovering a checkout. URL shape does
not authenticate the module or isolate Node execution. Never use an untrusted file.

The checker can inspect the copied directory separately and still reports
`execution: "not-performed"`. Test scripts explicitly import the fixed local
`../index.js`, not a manifest-selected entry; there is no external plugin loader.
The root Node suite includes `C:\AI\bookbound-app\tests\pluginStarter.test.js`,
which copies the project into a temporary path with spaces, runs both suites from
another cwd, checks edited local manifests/source regressions, configuration failures,
no writes and the template/reference/import boundaries. Native commands and complete copy steps are
in `C:\AI\bookbound-app\tools\plugin-starter\selected-chat-status\README.md`.

This is a limited **local trusted read-only starter**, not a published SDK, isolated
third-party runtime, React/Vite starter, Scene Notes implementation, HMR or an
installable application plugin. Neither the normal app nor the server imports it.

Windows / Node.js 24.24.0 validation passed: **15/15** starter repository tests,
**8/8** offline adapter tests, **6/6** real-host tests, **228/228** plugin tests and
**1586/1586** full Node tests (repeated), **43/43** Chromium, lint and application build.
The existing reference smoke also passed. Both npm scripts ran
offline in a copied project without an install or project file changes. These local
results do not establish hosted CI, another operating system or third-party isolation.
