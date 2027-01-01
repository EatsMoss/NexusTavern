# Workspace performance checks

Requires the supported Node.js 24.24.0+ in 24.x and the existing project dependencies.
These tools are opt-in development checks, not application startup tasks or telemetry.

```sh
npm run profile:build
npm run profile:backend
# Install the development-only browser once:
npx playwright install chromium
npm run profile:browser
```

- `profile:build` builds production `dist/` and writes `test-results/workspace-build.json`.
  It follows static chunk imports, deduplicates their CSS, records rendered modules,
  and computes raw/per-resource gzip/Brotli sizes. Dynamic editor resources are excluded.
  Gzip is supported by the server; Brotli here is an offline comparison, not HTTP support.
- `profile:backend` creates 800 synthetic JSON cards, 3,001 chats and a 10,000-message
  JSONL in a process-owned temporary directory, then measures explicit startup,
  cold/warm library and parser reads, the real chat window, memory, CPU and sampled
  event-loop delay. The npm command exposes GC and collects before each sample,
  outside its timed section; the report records whether forced GC was available.
  It does not use or copy owner data. Cold means application-cache
  cold, not a flushed OS disk cache. A 10 ms event-loop sampling floor is not zero latency.
- `profile:browser` requires built `dist/`. It runs the real production server against
  800 synthetic cards, three cold/reload pairs each on desktop and mobile emulation
  (390x844, 4x CPU throttle, 200,000 bytes/s, 80 ms latency). It records actual resource
  transfer sizes, readiness, heap, DOM count, long tasks and one-second idle task time.
  External fonts are blocked, reduced motion is enabled, screenshots/video are never
  taken. It checks gallery/settings/sandbox opening. Emulation is not a physical phone.

All reports default to ignored `test-results/`. `--out <path>` overrides report location;
build also accepts `--dist <path>`. Keep private reports out of publications if adapted
to real owner data. No API provider or tunnel is called. Temporary cleanup checks an
exclusive PID marker and removes only the directory created by that process.

Use identical hardware, runtime, fixtures, motion/font/network settings and repetitions
for before/after comparisons. Do not run CPU-intensive checks concurrently with timing
samples. Neither these checks nor old optimization checkboxes prove FPS, watts, physical
LAN/tunnel behavior, or performance on another device. See `PERFORMANCE.md` for H5 results.