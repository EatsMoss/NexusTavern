# Section 3 implementation and validation — incomplete

## Latest continuation — implementation expanded, not full acceptance

### Infrastructure follow-up (2026-12-28)

The scene-version/update limitation listed in earlier entries is now resolved:
installed packages store scenes in the same atomic envelope as executable code,
grants, global storage, operation claims and dataVersion. Each migration step can
provide bounded declarative sceneOperations (rename/remove/default), applied to
each saved scene. Missing sceneOperations preserves keys while advancing the
package data version. Review and commit validate the complete chain; commit
recomputes against the latest scene state under the package mutation lock.

Legacy scene files are imported on the first successful scene mutation or update.
They remain untouched as recovery copies. An explicit scenes field, even empty,
is authoritative, so deletion/reinstallation cannot resurrect legacy data.
Package retain/delete now covers scenes atomically. Runtime scene writes use the
same lock as global storage and durable claims, rechecking runtime grants and the
router's safe-mode guard before every atomic retry.

New regressions verify all-scene/global migration, two competing scene writes,
restart, retain/delete, legacy import, collision and ENOSPC preservation, revoked
runtime retry, heartbeat renewal/expiry, grant cleanup, duplicate registrations,
and durable generation dispatch across two service instances/restart. The existing
installed ZIP browser test now compiles its prompt contribution and executes its
sandbox tool over real RPC, rather than stopping at successful registration.
This is synthetic-provider acceptance, not paid-provider or independent RP acceptance.

Initial full Node follow-up: 1880/1880. The strengthened browser test initially
failed because its server fixture used a different card ID from the selected chat;
fixing that fixture target made the actual ZIP execution check pass. Final complete
rerun logs: C:/AI/section3-next-node-verified.log and
C:/AI/section3-next-browser-verified.log (results recorded after inspection).

Verified follow-up results:
- Browser regression **30/30**, no retries, including actual installed ZIP prompt
  compilation and sandbox tool RPC execution; C:/AI/section3-next-browser-verified.log.
- Focused package/completion regression **50/50**, including safe-mode retry and
  preserving the larger per-scene quota instead of imposing global-storage limits.
- Full Node final rerun **1882/1882**, zero failures and empty stderr, after
  safe-mode and scene-quota regressions; C:/AI/section3-next-node-complete.log.
- ESLint, SDK build and git diff --check passed. App build exit code **0** via
  Start-Process -Wait (C:/AI/section3-next-build-verified.log), existing chunk warning.
  Direct PowerShell redirection of native stderr interrupted earlier build commands;
  those were not treated as successful validation.
- No extension projects, commits or pushes; unrelated existing changes preserved.
  §4 remains unstarted. Full §3 RP/two-tab ordinary-app acceptance remains open;
  the atomic scene-version infrastructure gap is closed.

The historical sections below describe earlier states, not the current API surface.
Added durable package operation claims (4,096, fail-closed on uncertain replay),
own-event loop rejection and revision/epoch checks; explicit generation context with
separate source grants and content fingerprint; ZIP static prompt snapshots through
the canonical compiler; sandbox tool queue with argument/result schemas, call and
generation identity, selected-chat scope, cancellation and heartbeat expiry.

Added history.write owner review, draft alternative, CAS persistence and five-minute
conflict-safe undo. JSONL retries recheck permission. Added scene key/scene deletion,
atomic selected-scene rename batches, management export including scenes, and package
delete-data cleanup with recovery backups. No new extension projects were created.

Current limitations preventing a full §3 completion claim:
- Two independent RP ZIP acceptance projects remain owner-deferred.
- Scene schema migration is now atomic with package updates (see follow-up above).
- Durable claims are once-only reservations, not expiring retry leases. Uncertain work
  requires reconciliation and a new owner-approved operation ID; 4,096 is a hard quota.
- Event journal remains in-memory; epoch gaps require history reconciliation.
- Full ordinary-app/two-tab paid automation acceptance is not performed. No real
  provider, GitHub release or physical phone was used.
- Model tools use the existing cycle/time budgets; ZIP queue timeouts cancel the handler,
  but cannot roll back a side effect that already completed in package code.

Observed verification before final recheck: focused completion tests 10/10;
history/package browser checks 14/14 twice, including real installed ZIP prompt/tool
RPC registration, owner consent, draft and undo. Full Node intermediate run 1873/1873;
later new-test run exposed an incomplete mocked lease (cancel missing), fixed and
focused test rerun passed. Final logs are recorded below once inspected.

Final observed checks (2026-12-28):
- Full Node suite after final tool-advertisement scope filter: **1876/1876**,
  `C:/AI/section3-final-node-current.log`; zero failures, stderr empty.
- Browser regression: **30/30**, no retries, existing contribution, installed ZIP
  history/package and message-action suites; `C:/AI/section3-final-browser.log`.
  The earlier missing Package connection fixture failure did not reproduce here.
- Focused post-JSONL authorization checks: **24/24**.
- Final completion/contribution checks: **23/23**, including selected-chat tool
  advertisement filtering and late-result cancellation.
- Full ESLint, SDK build and git diff --check passed. App build passed with the
  existing large-chunk warning; latest build log: `C:/AI/section3-final-build-current.log`.
- No commits/pushes or new extension projects. §4 was not started. §3 remains
  unchecked because the acceptance/lifecycle limitations above are real, not tests
  that can be silently waived.

Date: 2026-12-28. App 0.6.0-beta, SDK 0.1.0-experimental.2. Windows,
local Node/Vite/Playwright environment. No paid/provider requests, commits or pushes.

## Implemented foundation

- Selected persisted history pages with backward cursor, chat/message fingerprints,
  persistent message and variant IDs; separate card/persona/event permissions.
- Lazy identity opt-in inside the canonical JSONL mutation lock. Unrelated chats
  retain their original data shape. Authorized history reads may perform this
  metadata migration; actual message text is unchanged.
- Fixed history diagnostics, runtime token/grant checks, safe mode/owner-only routes,
  owner-selected target bridge and stale-selection/revocation rejection.
- Worker/document RPC and SDK history APIs; worker package-owned storage enabled.
- Bounded in-memory post-save event journal, no message text in payloads.
- Selected-chat scene storage: CAS, 100 scenes, 32 keys/scene, 8 KiB/value,
  2 MiB/package scene envelope. Test stores 100 scenes × 100 compact items,
  restarts, exports/restores, rejects scene overflow, competing stale writes,
  oversized values, ENOSPC and revoked permissions; package namespaces isolated.
- Explicit structured generation text validation using bounded tool schema subset.
  Native mode fails before dispatch; invalid/truncated/fenced JSON and extra fields
  fail without a paid retry. No plugin data mutation is implied by validation.

## Verification

- Full Node suite: **1853/1853**, zero failures. Log:
  `C:/AI/section3-node-final.log`.
- Installed ZIP history browsers: **6/6**, worker and document × three,
  `--repeat-each=3 --retries=0 --max-failures=1`. Covers history pages/identity,
  card, events, token estimate, worker storage and scene storage; document API
  bootstrap and panel-close runtime cleanup. Log: `C:/AI/section3-history-final.log`.
- Full three-repeat plugin regression attempted: **43 passed, 1 failed,
  22 not run** (66 cases before adding the document history case). Failure:
  existing Scene Notes reopening assertion `aria-checked=true` received false,
  `tests/browser/pluginPackages.spec.js:215`. Unlike the earlier §2 failure, the
  package-refresh scenario passed in both reached repetitions. Root cause of the
  Scene Notes reopen failure remains unknown; no claim of regression acceptance.
  Log: `C:/AI/section3-browser-final.log`.
- lint passed. App build and SDK build passed; app retains large-chunk warning.
- `git diff --check` passed (existing LF/CRLF advisory warnings only).
- New focused actual-host denial/revocation and scene load tests passed.

Initial implementation triggered existing JSONL exact-shape regressions by eagerly
adding metadata. Lazy per-chat identity opt-in fixed them; catalog order preserved.
First installed-worker history check exposed missing access capability allowlist;
fixed in actual host access controller and covered by host + ZIP browser tests.

## Not implemented / not accepted

### Continuation (same date; no new extensions)

- Added `context.lore.read` and `history.lore` across server, capability leases,
  worker/document RPC, SDK and guide matrix. Uses the existing application scanner;
  resolved content is opt-in so ordinary prompt trace behavior is unchanged.
- Added journal epochs and ahead-cursor gap detection. Identity-only migration no
  longer emits a false edit. Canonical new forks emit `branch.created`.
- Added main-chat generation lifecycle observer: started/completed/cancelled/failed,
  with successful completion after canonical persistence; no prompt/output text.
- Added selected-scene bounded export pages and atomic CAS restore through RPC.
  Whole-envelope management export/migration/delete still remain pending.
- Generation request IDs now deduplicate across runtime tokens for the same package
  during the task retention window; other runtimes cannot read the original result.
  This is not a persistent ownership/billing ledger.
- Fixed Scene Notes reopen: document UI closure retains owner enable intent;
  explicit disable, safe mode, update, grant change and faults clear it. Background
  execution while closed is still not implemented.
- Final full Node run after keyword-lore/semantic-event refinement: **1864/1864**,
  zero failures, `C:/AI/section3-continuation-node-verified.log`.
- Expanded existing worker/document history scenarios: **6/6**, three repeats,
  no retries, including lore and selected-scene RPC export/restore.
- Scene Notes reopen regression: **3/3**, no retries.
- Combined regression: **16 passed, 1 failed, 52 not run**; failure occurs before
  fixture mount (`Package connection` element missing), not a switch assertion.
  Log: `C:/AI/section3-continuation-browser.log`. Full acceptance remains blocked
  by this unresolved browser fixture failure.
- Lint, app build, SDK build passed; app retains its large-chunk warning.
  Final app build log: `C:/AI/section3-continuation-build-final.log`.
  Focused history/generation-events/scene/package-host checks: **22/22**.
  `git diff --check` passed with existing LF/CRLF advisories.

Section 3 is **not complete** and its checklist must remain unchecked:

1. Full generation context selection contract and exact next-prompt lore parity.
2. Saved/edit/delete/variant event differentiation is currently coarse, not a complete
   transactional semantic event contract. Own-result loop prevention, cross-tab
   automation ownership and persistent claims remain unimplemented.
   Event journal is bounded memory only; server restart resets sequences.
3. Independent handler/panel browser acceptance and restart/tab-close tests.
   Optional document descriptor `handler` now starts an isolated worker separately
   from panel transport. Legacy document packages still stop when their slot closes.
4. Installed ZIP prompt insertions/tools bridging to server-owned compiler/tool
   execution. Existing trusted contribution APIs are not ZIP APIs.
5. Confirmed history writes, revision preview, draft insertion and undo.
6. Whole scene envelope export/restore currently service-only; package update/migration,
   management export/delete/retention are not integrated for scene files. Do not
   use them as accepted lifecycle-managed production state yet.
7. Two independent Scene Memory/Inventory acceptance ZIPs (deferred by owner) and simultaneous
   two-tab, branch/restart/security tests.
8. Ordinary-app manual acceptance, real authorized provider, physical phone and
   GitHub release validation remain unperformed. Synthetic ZIP tests are not these.

The author guide lists the same limitations. No new acceptance checkbox was marked.

### Independent handler continuation

- Added optional document-only `handler` ESM file validation, packing, integrity
  digest, restart projection and runtime delivery. Existing package digests remain
  compatible when no handler is declared.
- Package host retains the worker/runtime token when its panel closes; reopening
  recreates only the panel transport. Explicit disable stops both.
- Focused Node validation: **84/84**, including installed-envelope restart,
  invalid handler paths/imports, closed-panel execution lifecycle and compatibility.
- Targeted ESLint and `git diff --check` passed (existing LF/CRLF warnings).
- Added a browser regression using a synthetic ZIP in the existing test fixture,
  not a new acceptance extension. Final history/package browser run: **12/12**,
  including worker action with panel closed and shared storage on reopening.
  Log: `C:/AI/section3-background-browser-final.log`.
- Previous `Package connection` failure did not reproduce in this focused combined
  run; its intermittent cause is not established, so the older broader regression
  is not retroactively accepted.
- Full Node suite: **1866/1866**, `C:/AI/section3-background-node.log`.
  Expanded final lifecycle/packer tests: **39/39**. SDK build passed; final app
  build passed with the existing large-chunk warning.
  Build log: `C:/AI/section3-background-build-final.log`.
- §3 remains incomplete; §4 has not started.