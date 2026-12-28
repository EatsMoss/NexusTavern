# Selected-message actions and independent generation validation

Environment: Windows, Node 24, Chromium via Playwright; application 0.6.0-beta,
experimental SDK 0.1.0-experimental.2. No product translator, commits or pushes.

## Implemented author-facing infrastructure

- Installed worker/document `messageActions.register` with selected-message-only
  payload and adjacent plain-text results; original message remains unchanged.
- Separate `messages.selected.read`, `generation.request`, `generation.automatic`
  capabilities, enforced through the existing lifecycle/grant-bound RPC and server
  runtime token. No generic network or history API is introduced.
- `generation.generate/cancel`, exact explicit instruction/role messages and
  parameters, separate request IDs, bounded ordered output polling, terminal status,
  finish reason and reported usage. Existing Hub endpoint/key resolution stays server-only.
- Exact data/destination consent before sending, choice of Hub profile/model,
  runtime-local automatic-destination approval and server rate/concurrency/hourly
  reservations. No chat prompt compiler, tools, preset mutation or persistence.
- Selection/invocation/lifecycle cancellation, stale-result rejection, duplicate
  click/request suppression, active tasks and Cancel. No speculative cost refund.
- SDK declarations/guide/matrix and workspace/runtime contracts updated.

## Commands

Final results: lint passed; application build passed (large-chunk warning only);
SDK build passed; full Node suite **1842/1842 passed**; new installed action browser
suite **24/24 passed** (eight scenarios, three repeats, zero retries).
The wider regression result below is recorded separately and remains incomplete.

```text
npm.cmd run lint
npm.cmd run build
npm.cmd test
node tools/plugin-sdk/build.js
npx.cmd playwright test pluginMessageActions.spec.js --repeat-each=3 --retries=0
npx.cmd playwright test pluginMessageActions.spec.js pluginPackages.spec.js pluginHostOwner.spec.js --repeat-each=3 --retries=0 --max-failures=1
```

Node contract tests also exercise the real provider JSON/SSE parser with synthetic
responses, completion markers, usage, truncated streams, revoked grants, quotas,
automatic destination consent, isolated cancellation and multi-page RPC draining.
Browser action probes are self-contained installed worker ZIPs, not private imports
in plugin code or a shipped translator. Their provider is synthetic. The browser
suite covers whole/stream modes, edit/variant/chat invalidation, cancellation,
broken response/retry, duplicate click, disable cleanup, keyboard and narrow viewport.

## Known limits / not accepted yet

- IDs are opaque and owner-issued **within the loaded selection**, not persisted
  history IDs. Unloading/replacing a window, reload or branch switch invalidates
  snapshots. Equivalent object replacement is conservatively a revision change.
- No real provider call was made. No phone, manual normal-app ZIP validation,
  real-provider concurrent main-chat generation, or complete translator acceptance
  was performed. Existing chat generation is structurally separate, not proven on
  a paid real connection in this run.
- The wider three-repeat browser run stopped after 37 successes at the pre-existing
  package-refresh scenario: its page lacked `Package connection` before any package
  action (5-second load assertion). One failure, 25 not run; this is **not** a clean
  regression run and its root cause is not established. Do not replace this result
  with a retry of that single failure.
- Document risk/close semantics remain unchanged; worker actions survive manager
  navigation. Independent generation and selected-message hooks are not simulated
  by the document author dev fixture; use the installed ZIP path for acceptance.
- Server budgets/tasks/automatic approvals are process-local; automatic approval is
  additionally runtime-local. Conservative token reservation may reject requests
  earlier than a tokenizer-based budget. Cancelled unsettled work retains concurrency.
- Build retains the existing large-chunk warning. The plan's acceptance checkboxes
  remain open rather than declaring unsupported live validation complete.