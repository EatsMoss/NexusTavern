import { errorPayload } from '../src/core/api/apiErrors.js';

/** Single-process lifecycle: stop admission, cancel background work, drain, then close. */
export function createLifecycle({ timeoutMs = 10_000, onError = () => {} } = {}) {
  const controller = new AbortController();
  const responses = new Set();
  const tasks = new Set();
  const hooks = [];
  let stopping = false;
  let shutdownPromise;
  const track = (promise) => {
    const task = Promise.resolve(promise);
    tasks.add(task);
    task.then(() => tasks.delete(task), () => tasks.delete(task));
    return task;
  };
  const lifecycle = {
    signal: controller.signal,
    get stopping() { return stopping; },
    track,
    onShutdown(hook) { hooks.push(hook); },
    middleware(req, res, next) {
      if (stopping) return res.status(503).json(errorPayload(503));
      responses.add(res);
      const cleanup = () => { responses.delete(res); res.off('finish', cleanup); res.off('close', cleanup); };
      res.on('finish', cleanup);
      res.on('close', cleanup);
      req.shutdownSignal = controller.signal;
      next();
    },
    shutdown(server) {
      if (shutdownPromise) return shutdownPromise;
      stopping = true;
      controller.abort();
      shutdownPromise = (async () => {
        let timer;
        let timedOut = false;
        const close = new Promise((resolve) => {
          if (!server?.listening) return resolve();
          server.close(resolve);
          server.closeIdleConnections?.();
        });
        for (const res of responses) res.once('finish', () => server?.closeIdleConnections?.());
        const clean = async () => {
          const results = await Promise.allSettled(hooks.map((hook) => Promise.resolve().then(hook)));
          results.filter((result) => result.status === 'rejected').forEach((result) => onError(result.reason));
          while (tasks.size) await Promise.allSettled([...tasks]);
          for (const res of responses) {
            if (/^text\/event-stream/.test(String(res.getHeader('Content-Type')))) res.end();
          }
          server?.closeIdleConnections?.();
          await close;
          return results.every((result) => result.status === 'fulfilled');
        };
        const deadline = new Promise((resolve) => {
          timer = setTimeout(() => {
            timedOut = true;
            for (const res of responses) res.destroy();
            server?.closeAllConnections?.();
            resolve(false);
          }, timeoutMs);
        });
        const graceful = await Promise.race([clean(), deadline]);
        clearTimeout(timer);
        return { graceful, timedOut };
      })();
      return shutdownPromise;
    },
  };
  return lifecycle;
}

export function installShutdownHandlers(shutdown, { target = process, onComplete = () => {} } = {}) {
  const handler = () => { void shutdown().then(onComplete); };
  target.on('SIGINT', handler);
  target.on('SIGTERM', handler);
  const message = (value) => { if (value === 'shutdown') handler(); };
  // IPC is used by Windows lifecycle tests; it is not a public HTTP shutdown route.
  target.on('message', message);
  return () => { target.off('SIGINT', handler); target.off('SIGTERM', handler); target.off('message', message); };
}