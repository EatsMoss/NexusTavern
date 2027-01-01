# Model and provider icons

The application ships 370 monochrome and 239 color LobeHub model/provider SVGs (package version
1.107.0) in `src/core/models/modelIconsBundled.json`. Existing local icons remain
fallbacks for brands not covered by LobeHub. Unknown models use the local generic
icon. Model-family aliases remain separate from the downloaded catalog.
Open connection/model menus prefer the color variant on each model row, including
starred, grouped and other-connection search results. Missing color variants fall
back to monochrome; chat message icons remain monochrome.

## Startup updates

After a tab successfully connects/authenticates, it loads the server's current
catalog and requests one refresh. Rendering never waits for either request.
The server checks npm for the latest `@lobehub/icons-static-svg` version, then
fetches a version-pinned UNPKG manifest and only changed monochrome/color SVGs.
Checks are coalesced and limited to once per hour per running server (including
failed checks). There is no background timer and no direct browser/CDN traffic.

Downloads have a 25-second deadline, size/count limits, SHA-256 integrity checks
against the manifest and SVG validation. A candidate is published only after all
downloads succeed and the catalog is written atomically. Removed upstream icons
are retained as fallbacks. The persistent cache is
`data/default-user/.nexustavern/model-icons.json` (under the configured user-data
root). Missing/corrupt cache, unavailable network, invalid SVG, integrity failures
and disk errors all preserve bundled or last-working icons. The browser sanitizes
received SVG again and scopes IDs per rendered icon instance.

This is a third-party brand catalog, not an authoritative list of every model.
New brand keys can be matched automatically at model-name boundaries; genuinely
new naming conventions may still require aliases. Updates are checked when tabs
start, not pushed into already open tabs continuously.

## Updating the bundled offline baseline

Update the development dependency `@lobehub/icons-static-svg`, run
`npm run icons:sync`, review the generated JSON and run the icon tests/build.
The package is only needed to regenerate the baseline, not at server runtime.
The MIT notice is in
`src/ui/atoms/ModelIcon/icons/LOBEHUB-LICENSE.txt` and distributed with the frontend
as `public/model-icons-LICENSE.txt`; brand trademarks remain with
their respective owners.