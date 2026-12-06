# Step 1: measured swipe baseline

Recorded on 2026-12-07, Windows, Node v25.8.1, AMD Ryzen 9 9900X.
This is a strong desktop CPU, not a weak-PC measurement.
Command: `node C:\AI\bookbound-app\tools\chat-swipe-benchmark\run.js`.
See `README.md` for workload and measurement boundaries.

## Results

Each row is 400 switches across 20 anchors with 20 independent variants.
Durations are milliseconds, with setup excluded.

| Tail | Pass | Switch median | Switch p95 | Switch max | Save median | JSONL write median |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 4 messages / 512 characters | First | 7.571 | 12.465 | 37.075 | 3.444 | 3.287 |
| 4 messages / 512 characters | Repeat | 6.606 | 8.288 | 12.840 | 2.962 | 2.878 |
| 4 messages / 512 characters | Recreated cache | 6.088 | 6.773 | 8.752 | 2.770 | 2.551 |
| 300 messages / 2048 characters | First | 10.629 | 18.931 | 100.482 | 4.637 | 3.928 |
| 300 messages / 2048 characters | Repeat | 10.487 | 21.181 | 38.220 | 4.525 | 3.898 |
| 300 messages / 2048 characters | Recreated cache | 10.173 | 18.428 | 113.673 | 4.434 | 3.806 |

- Total: 2400 successful switches with tail identity/reasoning checks.
- Each pass performed 400 continuation saves, including repeat traversals.
- Both scenarios retained exactly 400 unique continuation files after all passes.
  Identical saves did not create additional files, but still incurred write work.
- Synthetic continuation disk totals: short 11,581,700 bytes; long 274,633,700 bytes.
  These include downstream anchors and their references, not only narrative text.
- Largest active JSONL: short 58,014 bytes; long 716,532 bytes.
- Final short cache: 24 entries / 75,240 serialized bytes.
- Final long cache: 12 entries / 7,932,552 serialized bytes (byte limit binds first).
- Pure fully loaded history token estimation on Node: long median 4.724–4.752 ms.
  This is not a browser Main-thread measurement; configured regex/recap were excluded.
- Prefix estimation was tiny because the synthetic prefix has at most 20 short anchors.
  It is not evidence that large real prefixes are cheap.

## Interpretation

Repeated traversal did not show monotonically increasing switch latency or exceed
the configured continuation cache bounds. It did not prove absence of leaks in the
entire app. JSONL commit and outgoing continuation save account for most of the
median measured switch latency. Long-tail outliers exceeded 100 ms; their exact
cause (filesystem, antivirus, scheduling, GC or other activity) is not isolated.

The first full tool invocation hit its 30-second execution timeout. It was rerun
as a separately monitored process, completed successfully, and its temporary fixture
directory was cleaned up. The interrupted invocation's exact temporary directory
was separately inspected and removed. No performance figures come from that run.

## Checks and remaining gate

- New and related focused tests: 22/22 passed.
- Full `npm test`: 447/447 passed.
- New benchmark files and test: ESLint clean.
- App/server/tests lint (private Discord tests excluded): 0 errors, 7 existing
  hook-dependency warnings in AppShell, PersonaSheet, EmojiPicker and TomeResizeCurtain.
- Production build passed; `git diff --check` passed.
- Existing edits in ChatViewport, PearlescentShader CSS and chatSwipeMotion tests
  were not changed by this step.
- Browser Performance recording and owner live verification remain pending.
  No UI, production storage behavior, commit or push changes were made in this step.

Recommended next step after owner verification: eliminate confirmed identical
continuation rewrites while preserving write-before-success and integrity checks.