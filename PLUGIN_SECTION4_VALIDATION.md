# Section 4 — UI attachments and restricted installed-ZIP integrations

Date: 2026-12-28. App: 0.6.0-beta. Windows; Node tests and Chromium fixture.

## Implemented

- Generic lifecycle-bound host text attachments at panel/message/composer/settings.
- Source-attributed dialogs and dismissible notifications through installed ZIP RPC.
- Ordering by numeric order, then namespaced ID; bounded text and instance quotas.
- Literal text only; no host DOM access, history writes or composer input disclosure.
  Declarative controls now dispatch bounded panel events to a lifecycle-bound ZIP handler.
- Existing document panel preserved; independent document handler keeps attachments
  available when its isolated panel closes. Worker UI grants were not widened;
  fixed integration capabilities are now explicitly supported in both runtimes.
- Disable/revoke/safe-mode cleanup, detached projections and two-package isolation.
- Installed worker/document ZIP fixed integration review/start/poll/cancel, owner
  connection selection, separate read consent and explicit confirmed job submission.
- Existing server executor, credentials, configured workflow, local IP pinning,
  response limits and durable submission journal reused. No arbitrary HTTP API.
- Token-bound server sessions; synchronous authorization on approval/result reads,
  100 ms authorization guard during work, immediate close on permission changes,
  safe mode and runtime close; late approvals cannot revive cancelled tasks.

## Follow-up validation (2026-12-28)

Scene Notes failure diagnosed: the test closed installation immediately after the
asynchronous Install click, triggering cancellation before commit/reconnect could
finish. The success scenario now waits for the installed-success toast; cancellation
remains independently tested. Focused Scene Notes: **5/5**, retries=0. Expanded
UI/history/packages/owner/integrations: **63/63**, repeat-each=3, retries=0, 2.4 min.
Log: `C:/AI/section4-final-browser.log`. This supersedes the earlier 58/2 run below.

Integration browser evidence: installed document ZIP independent handler calls
status then submit through actual RPC/routes; zero approvals before read consent,
one read approval, disabled submit until owner enters prompt, separate confirmation,
two completed notifications. Synthetic transport only, not real ComfyUI acceptance.
Initial integration browser run failed because the synthetic notification ID used
a dot, forbidden by the existing UI ID contract; corrected to a hyphen before the
successful expanded run. No application authorization policy was relaxed.

Full Node: **1892/1892** (`C:/AI/section4-accepted-node.log`) before the final added
grant-replacement regression; focused final security/guide/GitHub: **32/32**
(`C:/AI/section4-last-security.log`). Lint and app build passed; SDK build reported
`PLUGIN_SDK_BUILT`, 10 contracts. Existing large-chunk build warning remains.
Obsolete package/GitHub/packer rejection fixtures were changed to still-unsupported
`text.permanent`: integration permissions are now intentionally installable.
Final full-suite rerun: **1893/1893**, zero failures/cancellations/skips,
26.7 s (`C:/AI/section4-final-1893.log`, empty `.err.log`). Final `npm.cmd run lint`,
`npm.cmd run build`, SDK build and `git diff --check` all passed. Build retains only
the existing large-chunk warning. Last security regression adds immediate grant
replacement rejection before the 100 ms guard and concurrent duplicate review tests.

## Earlier UI-only validation (historical; superseded above)

Commands use the workspace root, `C:/AI/bookbound-app`:

```text
npm.cmd test
npm.cmd run lint
npm.cmd run build
node tools/plugin-sdk/build.js
npx.cmd playwright test pluginUiAttachments.spec.js --retries=0
git diff --check
```

Verified at the earlier UI-only stage: Node 1886/1886; focused owner/package/guide/UI initial 22/22,
final UI lifecycle 4/4; new browser UI scenarios 6/6 over three consecutive
repetitions with retries=0; lint, app build and SDK build exit 0. Existing large
bundle warning remains. Final logs: `C:/AI/section4-node-complete.log`,
`C:/AI/section4-ui-three.log`, `C:/AI/section4-lint-complete.log`,
`C:/AI/section4-build-complete.log`, `C:/AI/section4-sdk-complete.log`.
A first browser run failed because the new test used
obsolete manager selectors; inspection confirmed registered surfaces and active
runtime. Selectors were corrected, not retried without changes.

Expanded browser command (UI/history/packages/owner, repeat-each=3, retries=0)
finished **58 passed / 2 failed**: existing Scene Notes scenario timed out twice
at `pluginPackages.spec.js:194`, waiting for `Toggle Scene Notes`. The captured
page had no installed third-party packages after the test closed installation.
This is not diagnosed as an application regression or as a harmless flake:
installation completion/cancellation timing needs independent investigation.
All six new UI scenario repetitions passed in that run too. Expanded logs:
`C:/AI/section4-browser-complete.log` and `.err.log`. A separate UI command
initially refused to start while the expanded run owned port 4317; after that
run finished, the three-repetition UI command passed. Earlier shell calls hit
the 30-second tool deadline; their partial logs were not used as full evidence.

Browser evidence: two installed synthetic document ZIP handlers, four slots,
ordering, manager closure, literal HTML-looking text, keyboard open/Escape and
focus return, notification dismissal, individual disable preserving neighbor,
390px viewport, light/dark theme setting and reduced motion. No screenshots.

## Not accepted / next

- Full §4 remains open for ordinary-app/real-service acceptance. Restricted installed
  ZIP connection selection/consent/RPC and synthetic status + confirmed job acceptance
  are implemented. No arbitrary HTTP or real ComfyUI support claim.
- UI bodies are host-rendered text and bounded declarations, not arbitrary React/document
  mounts. Text fields and buttons can appear in dialogs; composer additionally supports
  an inline inventory-like panel. No product inventory extension was created.
- Attachment callbacks receive only submitted panel values, not selected-message/composer
  contents. Use separate messageActions permission/API for actual message processing.
- Real phone, real-provider ordinary-app two-tab/lifecycle acceptance and independent
  RP ZIP acceptance remain unverified/deferred. §3 is not marked complete.
- No new extension projects, commit or push; pre-existing changes preserved.

## Declarative interactive contract follow-up

Implemented in `C:/AI/bookbound-app/src/core/plugins/uiAttachments.js` and the host
React renderer, wired through the existing broker/client and AppShell owner:

- `ui.attach(options, handler)` supports eight text fields and eight named actions;
  inline presentation is restricted to the composer slot. All content is literal.
- Field values are dispatched only on explicit button activation. No input typing
  events, DOM/URL/CSS access, message data or composer draft read API is exposed.
- Host owns the event queue and instance identity. One pending event per attachment,
  64 total; replacements, revocation and selection changes invalidate pending work.
  Callback cancellation is polled; completed mutations are not rolled back automatically.
- `draftText` actions show trusted exact-text/source review and append via the existing
  composer owner only after confirmation. They do not call plugin handlers, replace
  the draft or send messages. Selection and declaration version are rechecked.
- Types, SDK example/limits and the support-plan status matrix were updated. The
  independent memory/inventory products remain deferred by the owner.

Earlier logs were independently inspected: `C:/AI/section4-final-1893.log` ends with
1893 tests/pass and zero failures/cancellations/skips; `C:/AI/section4-final-browser.log`
ends with 63 passed. Those totals predate this contract and are not new validation.

Current focused Node UI/guide/SDK: 17/17. Lint, application build, SDK build (10
contracts) and diff check passed. Existing large-chunk warning remains. These
commands used the system Node 25.8.1, not the declared supported Node 24.24.0;
supported-version rerun remains a separate acceptance limitation.

Final current run: **1896/1896 Node**, 56 suites, zero failures/cancellations/skips/todo,
27.1 s (`C:/AI/ui-contract-node.log`, empty `C:/AI/ui-contract-node.err.log`).
Installed-ZIP UI Chromium: **9/9**, three scenarios × three repetitions, retries=0,
44.9 s (`C:/AI/ui-contract-browser.log`, empty `C:/AI/ui-contract-browser.err.log`).
The new scenario checks literal inventory-like inline text, keyboard activation,
explicit panel field dispatch, no typing event, draft review/cancel/confirm,
selection-change rejection, narrow viewport and disable cleanup. Existing scenarios
retain two-package ordering/isolation, light/dark themes and focus-return checks.
The earlier expanded 63-case browser run was not rerun for this follow-up; the new
nine-case run is focused UI fixture evidence, not real-service/ordinary-app acceptance.