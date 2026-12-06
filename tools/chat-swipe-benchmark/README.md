# Swipe baseline benchmark

Run from `C:\AI\bookbound-app`:

```powershell
node 'C:\AI\bookbound-app\tools\chat-swipe-benchmark\run.js'
```

No dependencies, user chat mutations, network calls or permanent fixture files.
All fixtures live in a process-owned Windows temporary directory, removed in `finally`.
An interrupted/killed process cannot run cleanup; its directory has the `nt-swipe-benchmark-` prefix.

## Workload

- 20 alternating user/AI anchors, each with 20 independent continuations.
- Short: 4 trailing messages, approximately 512 text characters each.
- Long: 300 trailing messages, approximately 2048 text characters each.
- Downstream anchor snapshots retain nested swipe references.
- Each pass performs 400 switches and checks tail identity, reasoning metadata,
  shared greeting, cache bounds and JSONL restoration from disk.
- Three passes: first traversal, repeat after cache pressure, recreated continuation
  store. The latter models an application-cache restart, not a cold OS disk cache.
- Setup/reset operations are excluded. Output includes median, p95 and maximum.
- `continuationSaveCalls` counts requests to save, `actualContinuationWrites`
  counts successful disk writes, and `reusedContinuations` counts verified existing
  snapshots reused without writing. The original S1 report used `continuationWrites`
  for save calls; before S2 every nonempty save call wrote to disk.

## Measurement boundaries

The runner invokes the production continuation store, selector, JSONL writer and
pure history token estimator. `switch` covers selection, JSONL commit and prefix
token estimation. Load/save combine their internal JSON, SHA-256 and I/O costs;
they do not claim to isolate those subphases. `loadedTokens` is a separate Node
measurement of the shared estimator on fully loaded history, not React timing.

This is not a complete HTTP route benchmark: card/settings lookup, real configured
regex/recap, backups, persona calculations, HTTP transport, React, DOM and animation
are excluded. Prefixes contain only the 20 synthetic anchors, so prefix-token timings
do not represent a chat with thousands of older messages. No fixed time limits are
asserted in tests: timings depend on CPU, filesystem, antivirus and other activity.

## Owner live check (no UI changes)

1. Open the existing app and a chat already containing multiple saved continuations.
   Do not generate or delete content just for this check.
2. In browser DevTools, open Performance. Record a traversal of existing variants
   across several messages, scroll through a long restored continuation, then repeat.
3. Compare request durations for `messages/:index/swipe` in Network with Main-thread
   tasks in Performance. Note browser version, CPU-throttling setting, loaded message
   count, approximate continuation length and whether the app is a dev or production build.
4. Look for tasks over 50 ms, React/JS work, layout/paint spikes and scrolling jumps.
   On Chromium, an additional 4x/6x CPU-throttled recording can model a slower browser
   CPU; it does not throttle the Node server and is not a real weak-PC measurement.
5. Report whether delay happens before the new text appears, during animation, or
   while scrolling after switching. Share timings or a redacted trace: exported traces
   may contain chat content and request data.

No browser profiling automation is installed in this project. Live browser results
must be recorded separately before treating this baseline as end-to-end evidence.

## S3 pure token-estimator benchmark

```powershell
node 'C:\AI\bookbound-app\tools\chat-swipe-benchmark\tokenBenchmark.js'
```

Compares cached/uncached estimation on 300 messages over 100 repeats, with and
without recap and alternating tail-depth offsets. Every total is checked for
equality. This creates no files and measures neither a full swipe nor browser FPS.
See `C:\AI\bookbound-app\CHAT_SWIPE_OPTIMIZATION.md` for recorded results and status.
Owner browser profiling is optional under the latest instruction; its absence is
not evidence of weak-device smoothness.

## S5 isolated serialization benchmark

```powershell
node 'C:\AI\bookbound-app\tools\chat-swipe-benchmark\serializationBenchmark.js'
```

Runs 100 samples each for 4, 300 and 1200 synthetic multilingual messages with
reasoning, attachment metadata and nested continuation references. No files are
created by this runner. The test compares its envelope/hash with the production store.
Stringify, SHA-256, parse and local structuredClone are measured separately;
cpuTotal sums stringify/hash/parse only, not a full swipe. Assertions and yielding
between samples are excluded, but their allocations can affect later GC timing.
The 1200-message scenario is additional stress, not the original baseline workload.
Local structuredClone is not worker postMessage/round-trip latency. These results
do not measure backup, disk, HTTP, browser performance or weak devices.