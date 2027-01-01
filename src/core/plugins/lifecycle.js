import { PluginRuntimeError } from './errors.js';

/** Observe late settlement too: neither cancellation nor timeout leaves an unhandled rejection. */
function waitForTask(task, { timeoutMs, timeoutCode, failureCode, signal, onTimeout = () => {} }) {
  return new Promise((resolve, reject) => {
    let timer;
    let settled = false;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      if (error) reject(error);
      else resolve();
    };
    const cancel = () => finish(new PluginRuntimeError('PLUGIN_OPERATION_CANCELLED', 'activate'));
    task.then(() => finish(), () => finish(new PluginRuntimeError(failureCode,
      failureCode === 'PLUGIN_ACTIVATION_FAILED' ? 'activate' : 'cleanup')));
    if (signal?.aborted) { cancel(); return; }
    signal?.addEventListener('abort', cancel, { once: true });
    timer = setTimeout(() => {
      onTimeout();
      finish(new PluginRuntimeError(timeoutCode, timeoutCode === 'PLUGIN_ACTIVATION_TIMEOUT' ? 'activate' : 'cleanup'));
    }, timeoutMs);
  });
}

/**
 * Internal lifecycle for one host-supplied adapter, not a sandbox or module loader.
 * Registration/options are validated by the registry. Every cleanup callback runs at most once.
 */
export function createPluginLifecycle({ pluginId, instanceId, activate, deactivate,
  activationTimeoutMs, cleanupTimeoutMs, maxDisposers }) {
  const controller = new AbortController();
  const disposers = new Map();
  const cleanupTasks = new Set();
  let activationWork;
  let activationPromise;
  let stopPromise;
  let attempted = false;
  let stopping = false;
  let cleanupFinished = false;
  let cleanupFailed = false;
  let activationTimedOut = false;

  const trackCleanup = (callback) => {
    const task = Promise.resolve().then(callback).then(
      () => { cleanupTasks.delete(task); },
      () => { cleanupFailed = true; cleanupTasks.delete(task); },
    );
    cleanupTasks.add(task);
  };
  const dispose = (callback) => {
    if (disposers.get(callback)) return;
    disposers.set(callback, true);
    trackCleanup(callback);
  };
  const context = Object.freeze({ pluginId, instanceId, signal: controller.signal,
    onDispose(callback) {
      if (typeof callback !== 'function') throw new PluginRuntimeError('PLUGIN_DISPOSER_INVALID', 'cleanup');
      if (cleanupFinished) throw new PluginRuntimeError('PLUGIN_INSTANCE_INACTIVE', 'cleanup');
      if (disposers.has(callback)) return;
      if (disposers.size >= maxDisposers) throw new PluginRuntimeError('PLUGIN_RESOURCE_LIMIT', 'cleanup');
      disposers.set(callback, false);
      if (stopping) dispose(callback);
    },
  });

  const lifecycle = {
    ownsContext(candidate) { return candidate === context && !stopping; },
    start() {
      if (activationPromise) return activationPromise;
      if (stopping) return Promise.reject(new PluginRuntimeError('PLUGIN_OPERATION_CANCELLED', 'activate'));
      activationWork = Promise.resolve().then(() => {
        if (controller.signal.aborted) return;
        attempted = true;
        return activate(context);
      });
      activationPromise = waitForTask(activationWork, { signal: controller.signal,
        timeoutMs: activationTimeoutMs, timeoutCode: 'PLUGIN_ACTIVATION_TIMEOUT', failureCode: 'PLUGIN_ACTIVATION_FAILED',
        onTimeout: () => { activationTimedOut = true; },
      });
      // The registry observes the same promise even when shutdown starts before its next microtask.
      activationPromise.catch(() => {});
      return activationPromise;
    },
    stop() {
      if (stopPromise) return stopPromise;
      stopping = true;
      const clean = Promise.resolve().then(async () => {
        if (attempted && deactivate) trackCleanup(() => deactivate(context));
        for (const callback of disposers.keys()) dispose(callback);
        await activationWork?.catch(() => {});
        // Late registrations during an unfinished activation are disposed immediately and drained too.
        while (cleanupTasks.size) await Promise.all([...cleanupTasks]);
        cleanupFinished = true;
        disposers.clear();
      });
      stopPromise = waitForTask(clean, { timeoutMs: cleanupTimeoutMs,
        timeoutCode: 'PLUGIN_CLEANUP_TIMEOUT', failureCode: 'PLUGIN_CLEANUP_FAILED',
      }).then(() => ({ error: cleanupFailed ? new PluginRuntimeError('PLUGIN_CLEANUP_FAILED', 'cleanup') : null,
        recoveryRequired: cleanupFailed || activationTimedOut }),
      (error) => ({ error, recoveryRequired: true }));
      // Publish the stop promise before synchronous abort listeners can re-enter the host.
      controller.abort();
      return stopPromise;
    },
  };
  return lifecycle;
}
