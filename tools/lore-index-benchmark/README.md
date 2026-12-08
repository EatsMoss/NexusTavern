# Lore index benchmark (Step R1)

Run from `C:\AI\bookbound-app`:

```powershell
node tools/lore-index-benchmark/run.js
# optional explicit lorebook name (without or with .json)
node tools/lore-index-benchmark/run.js biguss_Deltarune_Mine
```

Uses the production chunker (`src/core/lore/chunker.js`), BM25 index
(`src/core/lore/bm25.js`), alias expansion (`src/core/lore/aliases.js`) and the real
`server/services/loreIndexStore.js` cache. The user lorebook is only **read**: the
index cache is written to a process-owned Windows temp directory that is removed in
`finally`. An interrupted process cannot run cleanup; its folder keeps the
`nt-lore-index-benchmark-` prefix.

## What is reported

- `build.elapsedMs`, `build.heapDeltaMB`, `build.rssDeltaMB` — first build for the book.
- `chunks` — passage count, total/avg/max tokens, constant passages.
- `memoryHit` — repeat call in the same store (must return the same object).
- `coldDiskHit` — a fresh store reading the cache file instead of rebuilding.
- `cacheOnDisk` — cache file names and size.
- `queries` — control queries with terms, hit count, elapsed ms and top passages.

Control queries: `Noelle`, `Ноэль`, a Russian paraphrase and a meaningless string.
`Ноэль` must return the same passages as `Noelle` through the alias dictionary, and
the meaningless string must return zero hits.

## Measurement boundaries

The builder runs in the same Node process as the benchmark, so `build.elapsedMs` is a
synchronous wall-clock measurement, not an isolated CPU profile. `heapDeltaMB` includes
temporary allocations that are reclaimed later by GC. The cold pass re-creates the
store and rereads the JSON cache but does **not** flush the OS file cache, and it does
not model a weak laptop. No HTTP route, prompt compilation, React render, DOM layout or
browser FPS is measured here.

## Thresholds from LORE_RETRIEVAL.md Step R1

| Requirement | Target | Reported field |
|---|---|---|
| Build time | ≤ 3 s | `build.elapsedMs` |
| Peak memory | ≤ 120 MB | `build.rssDeltaMB` |
| Passage ceiling | ≤ `maxTokens` (600) | `chunks.maxTokens` |
| Cross-language match | same passages for `Noelle` / `Ноэль` | `queries` |
| Meaningless query | 0 hits | `queries` |

No fixed time limits are asserted in tests: timings depend on CPU, disk, antivirus and
other activity. Compare runs on the same machine rather than across devices.