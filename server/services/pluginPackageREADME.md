# Installed extension packages (PL7)

## Owner workflow

Open **Plugins → Manage extensions**. The existing built-in cards/settings remain
unchanged; management opens in the shared M3 modal (bottom sheet on narrow screens).
Paste a public GitHub repository/release/ZIP-asset link or choose **Local ZIP**.
Review version, permissions and document risks, then install. Installation never
enables code. Open the installed extension and enable it explicitly. Results/errors
use host toast; explanations and diagnostic details live behind `?` controls.

Use **Check update** for saved GitHub sources; installed/available versions and new
permissions are shown before confirmation. A local update uses Local ZIP again.
There is no background updater, automatic downgrade, ID change, source change or
repository clone/build. Private repositories and GitHub tokens are not supported.
Updates remain disabled, and changing permissions stops code rather than restarting it.

## Ready ZIP format

No new archive dependency: a strict bounded reader uses Node's existing `zlib` and
CRC32. The generic native-data ZIP importer is unchanged and is **not** used for
executable packages. Only ZIP STORE/DEFLATE, ordinary files/directories, UTF-8/ASCII
portable paths and matching local/central headers are accepted. ZIP64, descriptors,
encryption, unsupported extra fields, links, traversal, reserved names, case/prefix collisions,
overlapping/trailing streams and CRC damage are rejected. Maximum archive/unpacked
size is 100 MiB ZIP / 250 MiB unpacked, 2048 entries and 32 MiB per file.
Validated ut/ux timestamp and Unix identity metadata is ignored. Expansion is
bounded by declared output size and the actual inflater output, not compression ratio.

At ZIP root:

- `manifest.json`: existing Plugin API v1 manifest, including bundled client path.
- The single self-contained ESM entry, for example `dist/plugin.js`; static and
  dynamic imports are rejected. It must export `activate`.
- Optional `plugin.css` beside the entry, up to 32 MiB, document mode only.
- Optional `README.md`, `LICENSE`, and `bookbound-package.json`.
- Passive assets under `dist/assets/**` (images, fonts, audio/video, JSON, WASM, binary data)
  are retained with content integrity; no JS/HTML assets, native executables, package.json or npm scripts.
- Execution metadata (`runtime`, `handler`, `dataVersion`, `migrations`) may be declared
  directly in `manifest.json`. Legacy `bookbound-package.json` remains supported;
  overlapping declarations must agree. Nonempty `surfaces`/`connections` are not yet supported.
  Images/fonts needed by a document panel must be bundled as permitted data/blob URLs.

If descriptor is omitted, runtime is `document` when required `ui.panel` is requested,
otherwise `worker`; dataVersion defaults to 1. Explicit descriptor example:

```json
{
  "packageVersion": 1,
  "runtime": "document",
  "dataVersion": 2,
  "migrations": [{
    "from": 1,
    "to": 2,
    "operations": [{ "op": "rename", "key": "old-notes", "to": "notes" }]
  }]
}
```

Migration operations are bounded **non-executable** `rename`, `remove`, and `default`
(`key`, `value`). Consecutive versions and an explicit complete chain are required;
rename collisions, quotas and corruption fail without changing live data. Plugins
may additionally version their own JSON values, but their runtime migrations do not
gain arbitrary filesystem/code execution or a promise of rollback of side effects.

In a [generated SDK project](../../tools/plugin-sdk/README.md), `npm run zip`
builds and writes `plugin.zip`. For maintainers packaging existing built files
from the application checkout:

```powershell
node tools/plugin-dev/package.js ./my-extension ./my-extension-1.0.0.zip
```

The packer preserves nested paths, validates through the same installer without
evaluation and writes exclusively (no overwrite). It does not build the project.
The SDK CLI's `zip` command instead builds both declared entries and atomically
replaces only an ordinary project-local `plugin.zip` after successful validation.
Upload the generated ZIP as a GitHub release asset; GitHub source-code archives are
not plugin packages. The end user's standalone installation requires no Vite, SDK
checkout, npm install or build on the phone/host.

## Storage, switching and recovery

The private root is derived from the existing portable data-root mechanism:
`.nexustavern/plugins/packages/<plugin-id>.json`. One atomic versioned envelope owns
package text, manifest, SHA-256 archive/content digests, source/release/asset identity, grants,
document-risk approval and the plugin's global key/value namespace. Namespace
safeguards are 8 MiB/value, 64 MiB/namespace, no key-count quota with revision CAS.

Every install/update/permission/remove transition makes a **forced verified backup**
of the complete previous envelope before writing; ordinary storage writes use the
existing throttled backups. Canonical per-file locks serialize operations and
authorization is checked before every atomic retry. Failed validation, migration,
backup or atomic write keeps the old envelope. There is no split code/data pointer
or partially committed schema to repair after restart; an interrupted pre-commit
review expires in memory. Successful commit is definitive even if HTTP delivery is
interrupted: refresh the manager before retrying. Rollback of arbitrary runtime
writes, external side effects or already returned data is not promised.
Reads verify the stored content digest and package/grant structure before delivering
executable text. This detects accidental modification, not an attacker who can rewrite
both the private data and checksum; it is not a package signature or trust guarantee.
Pre-release records written before `contentDigest` existed fail closed rather than
silently blessing executable text with a new checksum. Automatic legacy migration
is not implemented. Preserve such a record and backups for manual recovery; do not
delete a user's data to make the manager reconnect. Normal current records survive
restart, and modifying or omitting the checksum never rewrites the stored envelope.

The server blocks new runtime/storage admission while switching and waits up to
8 seconds for **all tab runtime leases** to acknowledge cleanup. Installed tabs poll
at 2-second intervals and stop a blocked instance. A suspended/crashed tab which
never acknowledges is not silently declared clean: the operation fails, preserving
the installed envelope; close/disable the tab gracefully or restart the server to
discard process-local leases. Worker instances persist across manager navigation;
document panels are stopped when their detail slot closes. Nothing auto-enables
after update, restart, reload, reconnect, failure or safe-mode exit.
Failed package synchronization closes local admission rather than retaining executable
authority from a stale projection. Old sandbox fault callbacks cannot stop replacements.

Uninstall can retain or delete only this plugin's live global data; export downloads
a portable JSON record. Tombstones retain package revision to reject stale reviews.
Other plugin namespaces and native library fields are untouched. Safety backups
remain even with delete-data: **this is not secure erasure**. Export is owner-only;
import/merge of arbitrary exported records and chat/scenario-specific filesystem
namespaces are not introduced by PL7.

## Network and trust

Download is an owner-only platform action, never a plugin network capability or
generic URL proxy. Each hop permits HTTPS on `github.com`, `api.github.com`,
`release-assets.githubusercontent.com`, `objects.githubusercontent.com` only.
Fresh DNS rejects mixed/private/reserved addresses and pins an approved address to
a nonpooled TLS socket. At most 4 redirects, 20-second deadline per metadata/download
request, bounded body, identity encoding, cancellation and fixed diagnostics. No
cookies, Authorization, proxy environment or user secrets. Signed redirect query
parameters stay internal and never become saved source or diagnostics. GitHub asset
SHA-256, when present, is checked; checksum/author/source is **not a trust proof**.

Server never evaluates plugin code. Syntax/export inspection runs in a 3-second
child VM parser with no evaluation. Installed text is delivered as authenticated
JSON through the existing E2EE client, never a same-origin script/static user-data
asset. Host passes it only to the existing opaque worker/document sandbox.

Worker supports selected-chat read/events and selected-owner Stop (32 MiB source).
Document additionally supports panel/theme and own storage (1 MiB source). Optional
unimplemented capabilities cannot be granted; required unsupported capabilities
are rejected. PL5 contribution hooks/tools and PL6 integration operations are not
opened to installed isolated packages by an unrestricted fallback. Arbitrary server
entries, shell, native code and generic network access remain unsupported.

Document installation requires separate explicit approval: self-navigation may send
a request before detection, main-thread runaway may block the shared renderer,
hard memory quotas/covert channels are unsolved. Do not treat document mode as
worker-grade isolation or use untrusted code with sensitive context. Existing
pairing/Origin/CORS policy is unchanged. Paired clients inspect installed packages
but cannot install/update/change permissions/remove/export, request executable bytes,
access package storage or enable external code. Runtime/storage admission is checked
on the server; storage writes recheck owner/policy/token before atomic retries.

## Validation status

Node fixtures cover ZIP/ESM/path/integrity/permissions, portable restart, CAS,
quiescence, migration/backup/write failures, retain/delete/export and owner-only HTTP.
Synthetic transport tests exercise redirect/DNS pinning, rate-limit, size/deadline
and cancellation. Chromium exercises actual local package install, worker/document
execution, own storage, update/remove and modal focus/mobile/no-inline-alert UI.
Actual public GitHub metadata request succeeded via the new transport; no third-party
live plugin install is claimed. Manual owner/physical phone acceptance, other engines,
supported Node 24/other OS and hosted CI remain separate gates. This environment's
available Node is 25.8.1; no engine requirement was changed to make tests pass.

Recorded final Node run: **1819/1819**, exit 0; lint/build exit 0 (existing large-chunk
warning retained). Full Chromium runs: **118/118**, then **118/119** after adding the
cancel/close test; all seven package scenarios passed in the latter run, but an
existing stale-tab lazy-import reload test failed intermittently. Overall browser
stability is not closed. A scoped manager/loading/package/stale-tab repeat ×3 was
**83/84**, exit 1: one document-package reload lost the entire fixture DOM; the cause
was not established. Per-test server namespaces fix unrelated repeated same-version
fixture conflicts, while text/transport attachments now capture future package failures.
The subsequent package-only diagnostic repeat ×3 passed **21/21**, exit 0, retries 0;
it does not erase the earlier missing-DOM reload failure or close overall stability.
Logs and preserved failure artifacts:
`C:\Users\lejeb\AppData\Local\Temp\bookbound-pl7`.
