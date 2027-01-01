# Live single-request experiment

`node tools/lore-index-benchmark/single-request.js` inspects the saved embedding
settings and book without sending requests. Add `--run` to explicitly back up
and reset **only that book's vector index**, then attempt one provider HTTP request.
Use `--name=<book>` to select another book. This may incur provider charges.
Source lorebooks and BM25 indexes are untouched. A failed experiment leaves the
vector index reset; backups and sanitized results are under `test-results/`.
The experiment disables small batch splitting and Gemini single-input fallback;
it also refuses additional HTTP calls from API Hub key retries. Normal application
indexing retains its existing default batch policy and 429/Retry-After protection.

The live Deltarune experiment sent 2239 unique passages (2438 total), about 529756
estimated tokens, in a 2392488-byte request to the saved Gemini proxy connection.
Both attempts returned HTTP 200, but the inspected response contained `candidates`
instead of `embeddings`; no vectors were committed. This does not demonstrate a
provider token ceiling: the endpoint returned the wrong response format.

Add `--run --batch-tokens=100000` to process only missing passages in batches
of at most 100000 estimated tokens, without resetting existing vectors. Each
successful batch is committed before the next request; any failure stops the run.
The Deltarune 100k experiment planned six batches. The first had 462 inputs,
99974 estimated tokens and a 447704-byte payload. It returned HTTP 200 with
`candidates` and no `embeddings`; the run stopped after one request with zero
committed vectors. Its sanitized report is `test-results/batch-100000-result.json`.

`node tools/lore-index-benchmark/size-probes.js --run` sends one probe at each
of 50000, 25000, 10000, 5000 and 2000 estimated tokens using the currently saved
target and a shared rate-limited transport. It never resets vectors, commits
successful probes, forbids key retries and stops on cooldown/authentication errors.
Without `--run` it only reports the planned inputs and sanitized target.
The live five-size run returned HTTP 400 for all sizes (even the 7111-byte probe).
This run resolved an OpenAI-compatible `/proxy/deepseek/v1/embeddings` route with
`gemini-embedding-001`, unlike the earlier Gemini-native experiment; it is not
a controlled size comparison with that earlier route. Zero vectors were saved.
Results are in `test-results/embedding-size-probes.json`.

After fixing dedicated embedding route resolution, the same saved model resolves
to Gemini `/proxy/google-ai/...:batchEmbedContents` regardless of the active chat
route. Live rechecks: 50k (233 inputs, 223000 bytes) and 25k (120 inputs, 111403
bytes) returned HTTP 200 with `candidates`, not vectors. 10k (44 inputs, 44135
bytes), 5k (22 inputs, 22119 bytes), and 2k (8 inputs, 8106 bytes) returned valid
768D embeddings and were committed. The probes overlap, leaving 44/2438 passages
indexed. These observations do not distinguish a payload ceiling from an input
count ceiling. No automatic application batch-size increase was made.

## Controlled capacity probes

`node tools/lore-index-benchmark/capacity-probes.js --run` performs up to eleven
synthetic probes separating input count from text volume, then at most three
real missing-passage batches. Without `--run`, it only reports the target and
request budget. It uses the saved rate settings, never resets the index, never
retries a probe and stops on cooldown/authentication failures. Synthetic vectors
are not stored in the book; valid real-passage vectors are committed.

Live results on the saved Gemini proxy:
- 48/64/96/100 short inputs succeeded; 101/128 returned `candidates`, not vectors.
  The 100/101 payloads were only 20814/21022 bytes: a count limit is demonstrated.
- With 32 inputs, 10k/15k/20k/25k estimated tokens succeeded; 40k failed with
  `candidates`. This does not identify whether the second ceiling is tokens or bytes.
- Three real batches of 100 inputs succeeded: 19899/23131/17797 estimated tokens,
  89270/102621/81862 bytes, HTTP durations 2681/2709/2205 ms. No 429 occurred.
- 300 unique vectors were committed; passage coverage increased from 44 to 372
  because duplicate-content passages share vectors. The remaining-book plan before
  those three commits had 23 batches at 100 inputs and 24992 estimated tokens.

Recommended initial policy for this tested connection: at most 100 inputs and
24000 estimated tokens per batch, preserving 30 RPM and provider cooldown.
Expect roughly 25 requests for a cold book, about one minute at the measured
2–3 second durations, not a guaranteed SLA. Application defaults have not yet
been changed. Report: `test-results/embedding-capacity-probes.json`.

# Lore index benchmarks

## Synthetic Embeddings benchmark

Run `node --expose-gc tools/lore-index-benchmark/embeddings.js` from the repository root.
This reads `biguss_Deltarune_Mine.json` without modifying it and uses a process-owned
temporary cache, production orchestration/RRF, the atomic snapshot writer and the
incremental journal. The provider returns synthetic 768D unit vectors: this measures
cache/indexing overhead, **not semantic quality or live-provider latency**.

The report separates background peak RSS, warm RSS and RSS after opening a second
cold store; reports cold vector read, cache bytes and total bytes written; verifies
that cold recovery has no missing passages. Cache and journal are removed on exit.

## BM25 index benchmark (Step R1)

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