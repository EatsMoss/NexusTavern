# Fixed service integration (PL6)

This is an explicit **trusted host reference**, not an installable server plugin.
The ordinary application never loads this adapter. The server broker has no
arbitrary JavaScript, shell, filesystem, URL, request-header or workflow API.

The owner composition creates `createPluginIntegrationRuntime`, approves a
connection through `createPluginIntegrationConnections.approveComfy`, registers
this manifest/adapter in the existing host with `integrations: runtime`, and
issues the requested grants. `connection` is the returned opaque reference;
`submissionId` is a host-selected identity stable across duplicate calls/tabs.
The `onReady` callback gives the owner composition the exact bound integration
API used for `runtime.approveSideEffect(api, { connection, operation:
'comfyui.submit', requestId: submissionId })`. **Never call approval from the
tool handler, auto-approve on activation, or treat an AI tool call as consent.**

Execute through the existing contribution tool runtime/executor. Before approval
the tool fails without contacting ComfyUI; after approval the host-configured,
validated workflow is submitted once. No tool arguments choose the endpoint,
credentials, workflow, chat or operation. The generation/tool signal calls the
bound cancellation operation; a Stop discards late results. Cancellation cannot
promise remote rollback and deliberately never interrupts unrelated ComfyUI jobs.

The host integration tests exercise this adapter, fixed endpoint, workflow
validation, exact approval, duplicate submission and Stop against fake services.
Real ComfyUI/provider acceptance remains a separately approved owner action.
