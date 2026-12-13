/** Measures the observed reasoning interval, excluding request and answer time. */
export function createReasoningClock(now = () => performance.now()) {
  let startedAt = null;
  let finishedAt = null;

  return {
    start() {
      if (startedAt === null) startedAt = now();
    },
    stop() {
      if (startedAt !== null && finishedAt === null) finishedAt = now();
    },
    reset() {
      startedAt = null;
      finishedAt = null;
    },
    get durationMs() {
      return startedAt === null ? null : Math.max(0, Math.round((finishedAt ?? now()) - startedAt));
    },
  };
}