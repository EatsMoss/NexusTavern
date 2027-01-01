# Scene Notes — minimal independent test plugin

Version 1.0.1 tests the supported document panel and plugin-owned storage.
It contains one global note, **Save note** (also Ctrl/Cmd+S), and one persisted
setting, **Compact layout**. It does not read chats, stop generation or modify
messages. No selected character/chat is required.

## Develop and package

Use Node 24.24.0 within 24.x in the generated standalone SDK project:

```powershell
npm.cmd install
npm.cmd test
npm.cmd run build
npm.cmd run validate
npm.cmd run zip
```

`npm.cmd run dev` serves the synthetic SDK host at http://127.0.0.1:4328.
It never reads the application's user data. The bundle includes plugin-owned
React and the supported SDK UI components, not private application imports.

## Install and use

Choose **Plugins → Manage plugins → Local ZIP**, review the permissions and
explicitly accept document risks. Installation/update leaves the package disabled.
Close Manage plugins and click the **Scene Notes** card or its switch. Opening
the document settings is an explicit local activation; closing them stops it.
The note and Compact layout setting remain in server-authoritative plugin storage.

Version 1.0.1 can update 1.0.0: the ID, source and schema remain unchanged. Old
per-scene notes are preserved in the notebook but are not displayed by this
minimal test UI. The new global note uses a separate `test-note` key.
Invalid old data is reported and never silently overwritten. On revision
conflict close/reopen the panel before retrying. Limits remain 3000 characters
per note, 12 notebook entries and the runtime's 8 KiB JSON-value quota.

## Navigation limitation

External packages currently have an isolated panel in the Plugins settings slot.
There is no supported API for adding a page to the left navigation menu. This
example does not bypass that restriction or access the host DOM.

Tests use synthetic text and DOM only: no screenshots, video or traces.