import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

/** Content snapshots deliberately ignore timestamps and Windows watch notifications. */
export async function readSourceSnapshot(directory) {
  const snapshot = new Map();
  const visit = async (current) => {
    const entries = await readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      const filename = path.join(current, entry.name);
      if (entry.isDirectory()) await visit(filename);
      else if (entry.isFile()) {
        const content = await readFile(filename);
        snapshot.set(path.relative(directory, filename), createHash('sha256').update(content).digest('hex'));
      }
    }
  };
  await visit(directory);
  return snapshot;
}

export function changedSourceFiles(previous, current) {
  return [...new Set([...previous.keys(), ...current.keys()])]
    .filter((filename) => previous.get(filename) !== current.get(filename)).sort();
}

/** Dev-only supervisor. The child retains the application's normal shutdown lifecycle. */
export async function startDevServer({
  cwd = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'),
  directory = path.join(cwd, 'server'), entry = path.join(directory, 'index.js'),
  pollMs = 1000, shutdownTimeoutMs = 12_000, log = console.log,
} = {}) {
  let snapshot = await readSourceSnapshot(directory);
  let child = null;
  let childExit = Promise.resolve();
  let stopping = false;
  let timer;
  let stopPromise;
  let scanWarning = false;
  let candidate = null;
  let retiring = false;
  const launch = () => {
    if (stopping) return;
    child = spawn(process.execPath, [entry], { cwd, stdio: ['inherit', 'inherit', 'inherit', 'ipc'] });
    const instance = child;
    childExit = new Promise((resolve) => {
      instance.once('error', (error) => {
        log(`[dev-server] Unable to start server: ${error.message}`);
        resolve();
      });
      instance.once('exit', (code, signal) => {
        if (child === instance) child = null;
        if (!stopping && !retiring) log(`[dev-server] Server exited (${signal || code}); waiting for source changes.`);
        resolve();
      });
    });
  };
  const retire = async () => {
    const instance = child;
    if (!instance) return;
    retiring = true;
    const exited = childExit;
    if (instance.connected) instance.send('shutdown', () => {});
    else instance.kill('SIGTERM');
    const deadline = setTimeout(() => {
      log('[dev-server] Shutdown deadline exceeded; terminating old server.');
      instance.kill('SIGKILL');
    }, shutdownTimeoutMs);
    await exited;
    clearTimeout(deadline);
    retiring = false;
  };
  let scan = Promise.resolve();
  const tick = async () => {
    try {
      const current = await readSourceSnapshot(directory);
      if (stopping) return;
      const changed = changedSourceFiles(snapshot, current);
      scanWarning = false;
      if (changed.length) {
        // Wait for two identical snapshots, so truncated files during save do not restart twice.
        if (!candidate || changedSourceFiles(candidate, current).length) {
          candidate = current;
          return;
        }
        candidate = null;
        snapshot = current;
        log(`[dev-server] Source content changed: ${changed.join(', ')}; restarting server.`);
        await retire();
        launch();
      } else candidate = null;
    } catch (error) {
      if (!scanWarning && !stopping) log(`[dev-server] Source scan failed; keeping server running: ${error.message}`);
      scanWarning = true;
    } finally {
      if (!stopping) timer = setTimeout(() => { scan = tick(); }, pollMs);
    }
  };
  launch();
  log('[dev-server] Watching server source content; timestamp-only changes do not restart the server.');
  timer = setTimeout(() => { scan = tick(); }, pollMs);
  return { stop() {
    if (!stopPromise) {
      stopping = true;
      clearTimeout(timer);
      stopPromise = (async () => { await scan; await retire(); })();
    }
    return stopPromise;
  } };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const supervisor = await startDevServer();
    const shutdown = () => { void supervisor.stop().then(() => process.exit(0)); };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  } catch (error) {
    console.error(`[dev-server] ${error.message}`);
    process.exitCode = 1;
  }
}