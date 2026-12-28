# PL6 fixed-operation integration runtime

## Approved trust decision

The owner selected a constrained broker/runtime, **not arbitrary third-party
Node.js execution**. There is no `entry.server`, worker/VM/child-process loader,
eval, shell, filesystem API or universal HTTP proxy. Worker, VM and separate Node
processes would not themselves protect the owner's computer. Trusted adapters
remain explicitly supplied host code under the existing lifecycle, not executable
tasks received over HTTP. No new dependency is required.

`createApp` composes one empty runtime per app/server. It creates no connections,
plugins, timers or files and does not read the policy until an operation is
admitted. Server shutdown cancels/drains owned work. PL7 installs and enables
client packages separately. Section 4 adds token-bound installed ZIP review,
owner approval, polling and cancellation routes for API Hub models and configured
ComfyUI status/submission. No executable server entry is loaded. Construction
remains inert; bindings and authorization guards start only on permitted requests.

## Narrow operation catalog

| Operation | Capability | Request destination/result |
| --- | --- | --- |
| `service.health` | `integrations.external.read` | Exactly approved HTTPS endpoint; `{ available: true }` from `{ ok: true } |
| `api-hub.models` | `integrations.external.read` | Approved existing direct OpenAI-compatible API Hub connection `/models`; model IDs only |
| `comfyui.status` | `integrations.local.read` | Exactly approved loopback/LAN ComfyUI `/system_stats`; available/version only |
| `comfyui.submit` | `integrations.local.submit` | Same ComfyUI `/prompt`; host-configured workflow, exact one-shot owner consent, prompt ID/queue number only |

Plugin API: `execute({ connection, operation, requestId })`, `cancel(requestId)`.
No extra arguments/fields, caller identity, paths, URLs, headers, provider keys,
history, chat state or workflow inputs. Bound identity comes from actual host
lifecycle and manifest version. Existing access leases recheck grants before/after
awaits; revoke, disable, safe mode, destination revoke, Stop and shutdown abort
tasks and reject stale results. APIs expose neither administration nor approval.
The isolated SDK receives only `integrations.start({ operation, requestId })`,
`poll(id)` and `cancel(id)`. Trusted host UI chooses the configured connection,
approves reads and separately confirms each job with owner-entered prompts.
Opaque connection references, runtime tokens and approval methods stay outside RPC.
The package authorization guard cancels work within 100 ms of token/grant changes;
approval, dispatch and result reads recheck authorization synchronously. No selected
chat context is implicitly added. `service.health` has no installed ZIP adapter.

Owner-only/trusted composition ports `approveConnection`, `revokeConnection`,
`approveSideEffect` and configuration adapters are **not plugin operations**.
Connections are ephemeral 256-bit random references; restart requires reapproval
and fresh grants/instance. Existing credentials are selected/read server-side,
never listed or written by plugins. API Hub selects one current key without
failover, generation, discovery or telemetry mutation. Unsupported provider
protocols, RP proxy routes and local API Hub connections are denied. Configuration
changes revoke the approved connection. ComfyUI snapshot uses existing workflow
validation/bindings; current enabled/tool state remains authoritative.

## Network boundary

External operations require HTTPS. URL credentials, query/fragment, percent
encoding, backslashes, whitespace, dot paths, alternate protocols and private IP
literals are denied. Every operation resolves fresh DNS; **all** answers must pass
the conservative public-address policy. Private/loopback/link-local/metadata,
CGNAT, multicast, reserved/documentation, mapped IPv6 and transition ranges fail
closed. ComfyUI requires a separate exact endpoint plus an approved finite list of
local IPs (loopback, RFC1918 or ULA only; no metadata/link-local). DNS answers must
match that list. This is not a general LAN exception.

The transport pins a checked IP through the actual HTTP socket lookup while
preserving Host/TLS hostname verification. No pooled sockets, environment proxy,
cookie jar, auto-follow redirects or automatic request retry. All redirects are
denied before credentials can travel to another endpoint. JSON only, identity
encoding and streamed 64 KiB response bound. Raw network/provider bodies/errors
are not diagnostics. Selected result fields strip other service data and reject
literal credential echoes; this is not a universal sanitizer for a malicious
service encoding secrets in its allowed fields. Credentials already go only to
the exact owner-approved service.

## Ownership, budgets and restart

One runtime is the server task owner, not one per browser tab. Clients use the
same logical request ID for the same operation; independent IDs intentionally
mean independent work. Same-instance duplicate requests share the retained
result/promise; different operations or instances conflict. Max 64 connections,
16 actual pending requests globally, 4 per plugin, 256 retained tasks, 30 new
requests/minute/plugin, 64 one-shot consents, consent TTL 60 s; request deadline
10 s and runtime shutdown bound 2 s. Existing access-controller pending limits
also apply to requests and unconsumed consent leases. Revoke/regrant invalidates
old consent; it cannot restore approval. Tests may use smaller explicit limits.
Uncooperative work continues consuming its actual pending budget after timeout.
Retained tasks are never evicted to manufacture exactly-once behavior: exhaustion
fails closed until restart. No periodic scheduler, retry queue or automatic
background restart is offered; finite asynchronous requests are owned tasks.
Cleanup failure is reported as non-graceful shutdown, not silently hidden.

Before side-effect dispatch the server atomically records a hashed logical
identity under the canonical private data root:
`.nexustavern/plugins/integration-tasks.json`. It stores only hashes/state, never
credentials, workflow, endpoint or chat. Existing file mutation queue and atomic
writes serialize concurrent reservations. Corruption/write failure prevents
dispatch. A reserved/settled identity conflicts after restart; uncertain requests
are **not automatically retried**. The journal retains at most 256 tombstones
(file read bound 256 KiB). No automatic pruning, migration or data deletion.
Full journal requires owner review/export and a later explicit lifecycle policy,
not clearing it from a tool. Forced termination/power loss is not guaranteed
rollback or distributed exactly-once delivery; a remote service may complete
after cancellation/timeout. Journal loss/manual deletion also loses replay
protection. A new plugin version is a new scope, not a guarantee across upgrades.

Submission is queue admission only, not image generation completion/download or
chat persistence. No generic interrupt endpoint is exposed; Stop cancels the
local request but never another ComfyUI job. Existing built-in ComfyUI execution,
recovery, attachment and provider/tool pipelines are unchanged. Tools cannot
authorize their own side effects; the reference adapter bridges their existing
signal to cancellation and still requires separate owner approval.

## Validation

`tests/pluginIntegrationTransport.test.js`, `tests/pluginIntegrationRuntime.test.js`
and `tests/pluginIntegrationConnections.test.js` cover fake HTTP services and DNS,
SSRF/rebinding, redirects, bounds, credentials, grants, exact consent, tab
duplicates, conflicts, restart, atomic failure/corruption, budgets, Stop/timeout,
safe mode, inert ordinary app and shutdown. Existing test external-network guard
is preserved. Real external API/ComfyUI, physical phone and hosted CI acceptance
must be recorded separately. PL5 Chromium network-change instability remains
independent and is not fixed by this runtime.
