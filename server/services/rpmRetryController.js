import { isUpstreamRequestBusy, parseRetryAfterSeconds } from './upstreamRetryPolicy.js';

const WINDOW_MS = 60_000;
const MAX_WINDOWS = 256;

export function isUpstreamRateLimit(error) {
  if (!error || isUpstreamRequestBusy(error)) return false;
  const details = error.bodyJson?.error;
  const code = String(details?.code || details?.type || error.code || '').toLowerCase();
  const message = String(details?.message || error.message || '');
  if (/insufficient_quota|billing|credit|daily|monthly|per.day|per.month|resource_exhausted.*quota/i.test(`${code} ${message}`)) return false;
  if (/quota/i.test(`${code} ${message}`) && !/per.minute|requests.per.minute|\brpm\b/i.test(message)) return false;
  return error.httpStatus === 429 || Number(details?.code) === 429
    || /rate_limit|too_many_requests/.test(code);
}

/** Preserve provider timing for both HTTP and in-band errors without guessing a delay. */
export function annotateUpstreamRateLimit(error, retryAfter = null) {
  if (isUpstreamRateLimit(error)) {
    error.upstreamRateLimit = true;
    error.retryAfterSeconds = parseRetryAfterSeconds(retryAfter);
  }
  return error;
}

/** Bounded, server-owned windows survive successive generations, not server restarts. */
export function createRpmRetryController() {
  const windows = new Map();
  function recordFirstToken(scope) {
    const now = Date.now();
    for (const [key, deadline] of windows) if (deadline <= now) windows.delete(key);
    windows.delete(scope);
    windows.set(scope, now + WINDOW_MS);
    if (windows.size > MAX_WINDOWS) windows.delete(windows.keys().next().value);
  }

  async function run({ scope, signal, onEvent = () => {}, allowWindow = true, execute }) {
    let hasProgress = false;
    let firstTokenRecorded = false;
    let retryUsed = false;
    const progress = (kind, streamed) => {
      hasProgress = true;
      if (streamed && kind !== 'tool' && !firstTokenRecorded) {
        firstTokenRecorded = true;
        recordFirstToken(scope);
      }
    };
    while (true) {
      signal?.throwIfAborted();
      try {
        return await execute(progress);
      } catch (error) {
        if (signal?.aborted || retryUsed || hasProgress || !isUpstreamRateLimit(error)) throw error;
        const now = Date.now();
        const windowDeadline = allowWindow ? windows.get(scope) || 0 : 0;
        const providerDeadline = error.retryAfterSeconds > 0 ? now + error.retryAfterSeconds * 1000 : 0;
        const deadline = Math.max(windowDeadline, providerDeadline);
        if (deadline <= now) throw error;
        const ready = await waitUntil({ deadline, signal, onEvent });
        if (!ready) return { stoppedBeforeRetry: true };
        retryUsed = true;
        onEvent({ type: 'stream_status', phase: 'retrying', reason: 'rpm', retriesUsed: 1, maxRetries: 1 });
      }
    }
  }
  return { run, recordFirstToken };
}

function waitUntil({ deadline, signal, onEvent }) {
  return new Promise((resolve) => {
    if (signal?.aborted) { resolve(false); return; }
    let timer;
    let interval;
    const finish = () => {
      clearTimeout(timer);
      clearInterval(interval);
      signal?.removeEventListener('abort', finish);
      resolve(!signal?.aborted);
    };
    const report = () => onEvent({ type: 'stream_status', phase: 'retry_wait', reason: 'rpm',
      retryNumber: 1, retriesUsed: 0, maxRetries: 1, deadline,
      remainingSeconds: Math.max(0, Math.ceil((deadline - Date.now()) / 1000)) });
    signal?.addEventListener('abort', finish, { once: true });
    report();
    if (signal?.aborted) { finish(); return; }
    interval = setInterval(report, 1000);
    timer = setTimeout(finish, Math.max(0, deadline - Date.now()));
  });
}

export const rpmRetryController = createRpmRetryController();