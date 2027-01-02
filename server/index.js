import fs from 'node:fs';
import path from 'node:path';
import { exec } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { decisionsRouter } from './routes/decisions.js';
import { createLifecycle, installShutdownHandlers } from './lifecycle.js';
import { DEFAULT_USER_DIR, ensureUserDirectories } from './utils/paths.js';
import { initializePairingKey } from './utils/auth.js';
import { ensureCleanLaunchDefaults } from './services/defaultWorkspaceSeeder.js';
import { migrateLegacyRegexRules } from './services/regexMigration.js';
import { migrateLoreRetrievalSettings } from './services/loreSettingsMigration.js';
import { recoverComfyJobs } from './services/comfyJobRecovery.js';
import { shutdownGenerationSessions } from './services/generationSessionHub.js';
import { shutdownThumbnailWorkers } from './services/thumbnails.js';
import { stopTunnel } from './services/tunnel.js';
import { shutdownStImporter } from './services/stImporter.js';
import { shutdownDirectoryBrowser } from './services/stScanner.js';
import { drainFileMutations } from './utils/fileMutation.js';
import { readCustomizationConfig } from './services/customizationStore.js';
import { getLanAddresses } from './utils/network.js';
import { ensurePortAvailableOrRestart, findListeningPidsOnPort, resolveProcessNameByPid, formatPortStartupError } from './utils/portGuard.js';
import { recordConsoleLog } from './services/consoleLogger.js';
import { redactSecretsForLog } from '../src/core/security/logSecrets.js';

function openBrowser(url) {
  exec(process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`);
}

/** Explicit startup is the only place allowed to initialize/migrate the selected library. */
export async function startServer({ port = Number(process.env.NEXUSTAVERN_SERVER_PORT) || 8088,
  host = process.env.NEXUSTAVERN_HOST || '0.0.0.0', open = false,
  reclaim = process.env.NEXUSTAVERN_AUTO_RECLAIM_PORT !== '0', signals = true,
  shutdownTimeoutMs = 10_000 } = {}) {
  const portCheck = await ensurePortAvailableOrRestart(port, host, { autoTerminateExisting: reclaim });
  if (!portCheck.ok) throw new Error(portCheck.message);
  ensureUserDirectories();
  initializePairingKey();
  ensureCleanLaunchDefaults();
  await migrateLegacyRegexRules();
  await migrateLoreRetrievalSettings();
  const lifecycle = createLifecycle({ timeoutMs: shutdownTimeoutMs, onError: (error) => recordConsoleLog({
    category: 'error', level: 'error', scope: 'Shutdown', title: 'Shutdown cleanup failed', details: { error } }) });
  // Let importer/generation finish their current atomic writes before retiring workers.
  lifecycle.onShutdown(async () => {
    const results = await Promise.allSettled([shutdownGenerationSessions(), stopTunnel(), shutdownStImporter(), shutdownDirectoryBrowser()]);
    await drainFileMutations();
    results.push(...await Promise.allSettled([shutdownThumbnailWorkers({ permanent: true })]));
    const failures = results.filter((result) => result.status === 'rejected').map((result) => result.reason);
    if (failures.length) throw new AggregateError(failures, 'Shutdown cleanup failed.');
  });
  const app = createApp({
    serverPort: port,
    clientPort: Number(process.env.NEXUSTAVERN_CLIENT_PORT) || 5173,
    lifecycle,
    configureRoutes: (app) => app.use('/api/decisions-plugin', decisionsRouter),
  });
  app.locals.lifecycle = lifecycle;
  const server = await new Promise((resolve, reject) => {
    const instance = app.listen(port, host, () => resolve(instance));
    instance.once('error', (error) => {
      const blockingProcesses = findListeningPidsOnPort(port).map((pid) => ({ pid, name: resolveProcessNameByPid(pid) }));
      reject(new Error(formatPortStartupError({ port, host, code: error.code || 'SERVER_LISTEN_ERROR', blockingProcesses, restartAttempted: reclaim, detailMessage: error.message })));
    });
  });
  let removeHandlers = () => {};
  const shutdown = async () => { const result = await lifecycle.shutdown(server); removeHandlers(); return result; };
  if (signals) removeHandlers = installShutdownHandlers(shutdown, { onComplete: (result) => {
    console.log(`Server shutdown: ${result.graceful ? 'graceful' : result.timedOut ? 'deadline exceeded; forced closure' : 'cleanup failed; see the host console'}`);
    if (process.connected) process.disconnect();
    process.exit(result.graceful ? 0 : 1);
  } });
  lifecycle.track(recoverComfyJobs({ signal: lifecycle.signal })).catch((error) => recordConsoleLog({
    category: 'system', level: 'warn', scope: 'ComfyUI', title: 'Image recovery could not read private checkpoints.', details: { error }, silentTerminal: true }));
  const actualPort = server.address().port;
  console.log(`\nNexusTavern Server Core running on port ${actualPort}\nLocal PC: http://localhost:${actualPort}\nUser Data: ${DEFAULT_USER_DIR}`);
  for (const net of getLanAddresses()) console.log(`LAN (${net.interface}): http://${net.address}:${actualPort}`);
  if (open && readCustomizationConfig()?.system?.autoOpenBrowser !== false) openBrowser(`http://localhost:${actualPort}`);
  return { app, server, lifecycle, shutdown };
}

const entry = process.argv[1] && path.resolve(process.argv[1]);
if (entry && fs.realpathSync(entry) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  process.on('unhandledRejection', (reason) => {
    const msg = reason instanceof Error ? reason.message : String(reason || 'Unhandled promise rejection');
    recordConsoleLog({
      category: 'error',
      level: 'error',
      scope: 'Server',
      title: 'Unhandled promise rejection',
      summary: redactSecretsForLog(msg),
      details: { error: reason },
    });
  });
  startServer({ open: process.argv.includes('--open') }).catch((error) => {
    console.error(redactSecretsForLog(error.message));
    process.exitCode = 1;
  });
}