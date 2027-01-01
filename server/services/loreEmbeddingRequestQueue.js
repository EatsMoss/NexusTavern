/** Shared admission per connection: books, queries and key failover cannot burst. */
export function createLoreEmbeddingRequestQueue({ now = Date.now, proxyIntervalMs = 2000,
  cooldownMs = 60000, maxCooldownMs = 900000 } = {}) {
  const lanes = new Map();
  const busy = (retryAt) => Object.assign(new Error('Embedding provider rate limited; waiting before retry.'),
    { upstreamRequestBusy: true, retryAt });
  function wait(promise, signal) {
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
      const abort = () => reject(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
      promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
    });
  }
  return {
    async run(target, signal, check, operation, requestIntervalMs, requestsPerMinute) {
      const key = target.connectionId;
      let lane = lanes.get(key);
      if (!lane) {
        lane = { tail: Promise.resolve(), nextAt: 0, retryAt: 0, failures: 0, pending: 0, lastStartedAt: null, starts: [] };
        lanes.set(key, lane);
      }
      if (lane.retryAt > now()) throw busy(lane.retryAt);
      const previous = lane.tail;
      let release;
      lane.tail = new Promise((resolve) => { release = resolve; });
      lane.pending += 1;
      let acquired = false;
      try {
        await wait(previous, signal); acquired = true;
        check(); signal.throwIfAborted();
        if (lane.retryAt > now()) throw busy(lane.retryAt);
        const rpm = Number.isFinite(requestsPerMinute) ? Math.max(1, Math.min(600, Math.trunc(requestsPerMinute))) : null;
        const interval = rpm ? Math.ceil(60000 / rpm)
          : Number.isFinite(requestIntervalMs) ? Math.max(0, Math.min(60000, requestIntervalMs))
          : target.endpointMode === 'rp_proxy' ? proxyIntervalMs : 0;
        // Pace RPM requests evenly and enforce a rolling minute even when the
        // mode/limit changes. All books, queries and key retries share history.
        while (true) {
          const time = now();
          lane.starts = lane.starts.filter((start) => start > time - 60000);
          const nextStart = lane.lastStartedAt === null ? time : lane.lastStartedAt + interval;
          const windowStart = rpm && lane.starts.length >= rpm ? lane.starts[lane.starts.length - rpm] + 60000 : time;
          const delay = Math.max(0, nextStart - time, windowStart - time);
          if (!delay) break;
          let timer;
          try { await wait(new Promise((resolve) => { timer = setTimeout(resolve, delay); }), signal); }
          finally { clearTimeout(timer); }
          check(); signal.throwIfAborted();
        }
        check(); signal.throwIfAborted();
        const startedAt = now();
        const intervalMs = lane.lastStartedAt === null ? null : startedAt - lane.lastStartedAt;
        lane.lastStartedAt = startedAt;
        lane.starts.push(startedAt);
        if (lane.starts.length > 600) lane.starts = lane.starts.slice(-600);
        lane.nextAt = startedAt + interval;
        const response = await operation({ startedAt, intervalMs });
        if (response.status === 429) {
          lane.failures += 1;
          const header = response.headers?.get('retry-after');
          const seconds = header ? Number(header) : NaN;
          const requested = Number.isFinite(seconds) ? Math.max(0, seconds * 1000)
            : header ? Math.max(0, Date.parse(header) - now()) : 0;
          const backoff = Math.min(maxCooldownMs, cooldownMs * (2 ** Math.min(lane.failures - 1, 10)));
          lane.retryAt = now() + Math.max(backoff, Number.isFinite(requested) ? requested : 0);
          // Keep the real 429 visible to API Hub, but retain its admission deadline.
          return { response, retryAt: lane.retryAt };
        }
        if (response.ok) { lane.failures = 0; lane.retryAt = 0; }
        return { response, retryAt: 0 };
      } finally {
        // Cancelled waiters must not let the next request overtake the active one.
        if (acquired) release(); else previous.then(release);
        lane.pending -= 1;
        if (lanes.size > 64) for (const [id, row] of lanes) {
          if (!row.pending && row.retryAt <= now() && row.nextAt <= now()
            && (row.lastStartedAt === null || row.lastStartedAt <= now() - 60000) && id !== key) lanes.delete(id);
          if (lanes.size <= 64) break;
        }
      }
    },
  };
}