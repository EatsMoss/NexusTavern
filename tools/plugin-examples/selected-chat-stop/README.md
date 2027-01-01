# Selected Chat Stop — trusted PL1 reference

This small native ESM adapter exercises the single experimental selected-chat
command. It is explicitly imported only by isolated repository/browser fixtures,
never discovered, installed, or enabled by the ordinary application. It needs
both declared capabilities and host-controlled grants. No dependencies or build.

`createSelectedChatStopPlugin({ onReady })` receives only the real lifecycle-bound
APIs on activation. The trusted test observer receives `{ read, stop }`; cleanup
publishes `null`. Read a snapshot, then call `stop(snapshot)`. The host checks the
explicit native target and `selectionRevision` again before dispatch. A different
chat, replacement session, structural mutation, empty selection, or loading
transition rejects the request. Pagination alone does not invalidate the epoch.

`stopRequested: true` means the matching local generation owner's existing Stop
was invoked; it does **not** mean persistence finished. The existing owner keeps
SSE open to receive its saved partial answer. False means no matching local
generation; the command cannot stop another tab's work. Cancellation/revoke before
dispatch prevents the call; after dispatch it cannot roll back a stop request.
Origin comes from the host's actual instance, not caller-supplied IDs.

The existing read-only dev checker/synthetic preset intentionally does not support
this command. No new starter, loader, SDK, UI slot, grants UX, storage, sandbox or
ordinary-application activation is introduced.

From `C:\AI\bookbound-app`, on supported Node.js:

```powershell
node --import ./tests/setupAliases.js --test tests/pluginCommands.test.js tests/pluginStopExample.test.js
npm.cmd run test:browser -- tests/browser/pluginCommands.spec.js
```
