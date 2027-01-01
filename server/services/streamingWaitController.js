import { normalizeStreamingTimeoutSettings } from '../../src/core/customization/streamingTimeoutSettings.js';
import { isUpstreamRequestBusy } from './upstreamRetryPolicy.js';

function waitForProxyRelease({ settings, retriesUsed, signal, onEvent, reason, retryAfterSeconds = 0 }) {
  // HTTP abort only closes our transport. Give the proxy time to release its
  // active-request slot, independently of the countdown BEFORE cancellation.
  // Use the same 5s pause for every retry unless the proxy explicitly asks for more.
  const seconds = Math.max(5, retryAfterSeconds);
  return new Promise((resolve) => {
    if (signal?.aborted) { resolve(false); return; }
    const deadline = Date.now() + seconds * 1000;
    let timer;
    let interval;
    const finish = () => {
      clearTimeout(timer);
      clearInterval(interval);
      signal?.removeEventListener('abort', finish);
      resolve(!signal?.aborted);
    };
    const report = () => onEvent({ type: 'stream_status', phase: 'retry_wait', reason,
      retriesUsed, maxRetries: settings.streamingMaxRetries, retryNumber: retriesUsed + 1,
      remainingSeconds: Math.max(0, Math.ceil((deadline - Date.now()) / 1000)) });
    signal?.addEventListener('abort', finish, { once: true });
    report();
    if (signal?.aborted) { finish(); return; }
    interval = setInterval(report, 1000);
    timer = setTimeout(finish, seconds * 1000);
  });
}

function timeoutError(stage, settings, retriesUsed) {
  const seconds = stage === 'initial'
    ? settings.streamingInitialWaitSeconds : settings.streamingInactivityTimeoutSeconds;
  const error = new Error(stage === 'initial'
    ? `No model output arrived within ${seconds}s${retriesUsed ? ` after ${retriesUsed} retries` : ''}.`
    : `Model output was inactive for ${seconds}s. Partial output has been retained.`);
  error.code = stage === 'initial' ? 'STREAM_INITIAL_TIMEOUT' : 'STREAM_INACTIVITY_TIMEOUT';
  error.streamingTimeout = { code: error.code, stage, seconds, retriesUsed };
  return error;
}

/**
 * Owns model-wait timers for one target within a generation session. `run` must
 * settle after its signal is aborted. A separate post-abort backoff lets proxies
 * release their active request; local settlement is not remote acknowledgement.
 * Text/reasoning (including hidden/buffered output) disables regeneration. Tool
 * calls also disable regeneration; pause/resume excludes tool execution/review.
 */
export async function runWithStreamingRetries({ settings: rawSettings, signal, onEvent = () => {}, run }) {
  const settings = normalizeStreamingTimeoutSettings(rawSettings);
  let retriesUsed = 0;
  let hasProgress = false;
  let hasToolCall = false;
  while (true) {
    const controller = new AbortController();
    let timer = null;
    let countdownTimer = null;
    let paused = false;
    let disposed = false;
    let countdown = false;
    let retryRequested = false;
    let interruption = null;
    const status = (phase, extra = {}) => onEvent({ type: 'stream_status', phase,
      retriesUsed, maxRetries: settings.streamingMaxRetries, ...extra });
    const clearTimers = () => {
      clearTimeout(timer);
      clearInterval(countdownTimer);
      timer = null;
      countdownTimer = null;
    };
    const abort = () => { clearTimers(); controller.abort(signal?.reason); };
    const expire = (stage) => {
      if (disposed || paused || controller.signal.aborted) return;
      interruption = timeoutError(stage, settings, retriesUsed);
      clearTimers();
      controller.abort(interruption);
    };
    const startCountdown = () => {
      if (disposed || paused || controller.signal.aborted) return;
      countdown = true;
      const deadline = Date.now() + settings.streamingRetryCountdownSeconds * 1000;
      const report = () => status('retry_countdown', {
        retryNumber: retriesUsed + 1,
        remainingSeconds: Math.max(0, Math.ceil((deadline - Date.now()) / 1000)),
      });
      report();
      if (disposed || paused || controller.signal.aborted || !countdown || hasProgress || hasToolCall) return;
      countdownTimer = setInterval(report, 1000);
      timer = setTimeout(() => {
        if (disposed || paused || controller.signal.aborted || hasProgress || hasToolCall) return;
        retryRequested = true;
        interruption = new Error('Restarting stalled model request');
        clearTimers();
        status('retry_cancelling', { retryNumber: retriesUsed + 1 });
        controller.abort(interruption);
      }, settings.streamingRetryCountdownSeconds * 1000);
    };
    const arm = () => {
      clearTimers();
      if (disposed || paused || controller.signal.aborted) return;
      countdown = false;
      if (hasProgress || hasToolCall) {
        timer = setTimeout(() => expire('inactivity'), settings.streamingInactivityTimeoutSeconds * 1000);
      } else {
        timer = setTimeout(() => {
          if (retriesUsed < settings.streamingMaxRetries) startCountdown();
          else expire('initial');
        }, settings.streamingInitialWaitSeconds * 1000);
      }
    };
    const wait = {
      get error() { return interruption; },
      get stoppedByUser() { return Boolean(signal?.aborted); },
      progress(kind) {
        if (disposed || paused || controller.signal.aborted) return;
        const first = !hasProgress && !hasToolCall;
        if (kind === 'tool') hasToolCall = true;
        else hasProgress = true;
        if (first || countdown) status('generating');
        arm();
      },
      pause() {
        if (disposed || controller.signal.aborted) return;
        paused = true;
        clearTimers();
        status('tool_execution');
      },
      resume() {
        if (disposed || controller.signal.aborted) return;
        paused = false;
        status('generating');
        arm();
      },
    };
    if (signal?.aborted) abort();
    else signal?.addEventListener('abort', abort, { once: true });
    let result;
    let failure;
    try {
      if (!controller.signal.aborted) {
        status('waiting');
        arm();
      }
      result = await run({ signal: controller.signal, wait });
    } catch (error) {
      failure = error;
    } finally {
      disposed = true;
      clearTimers();
      signal?.removeEventListener('abort', abort);
    }
    if (signal?.aborted) {
      if (failure) throw failure;
      return result;
    }
    const proxyBusy = retriesUsed > 0 && !hasProgress && !hasToolCall && isUpstreamRequestBusy(failure);
    if (retryRequested || (proxyBusy && retriesUsed < settings.streamingMaxRetries)) {
      const ready = await waitForProxyRelease({ settings, retriesUsed, signal, onEvent,
        reason: proxyBusy ? 'proxy_busy' : 'cancelled', retryAfterSeconds: failure?.retryAfterSeconds || 0 });
      if (!ready) return { ...result, stoppedByUser: true, stoppedBeforeRetry: true };
      retriesUsed += 1;
      status('retrying');
      continue;
    }
    if (interruption?.streamingTimeout) {
      if (result && !result.abortedBeforeStart && (hasProgress || hasToolCall)) {
        return { ...result, stoppedByUser: false, streamingTimeout: interruption.streamingTimeout,
          timeoutMessage: interruption.message };
      }
      throw interruption;
    }
    if (failure) throw failure;
    return result;
  }
}