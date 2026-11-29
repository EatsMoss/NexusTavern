import net from 'node:net';
import { execFileSync } from 'node:child_process';

/**
 * Parses Windows `netstat -aon` output and returns unique non-zero PIDs
 * listening on the target TCP port (excluding `excludePid`).
 */
export function parseWindowsNetstatListeningPids(
  netstatOutput,
  port,
  excludePid = process.pid,
) {
  const targetPort = Number(port);
  if (!Number.isFinite(targetPort) || targetPort <= 0) return [];

  const pids = new Set();
  const lines = String(netstatOutput || '').split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || !/^TCP\s+/i.test(line)) continue;

    const parts = line.split(/\s+/);
    if (parts.length < 5) continue;

    const localAddr = parts[1] || '';
    const state = (parts[3] || '').toUpperCase();
    const pidNum = Number(parts[4]);

    if (state !== 'LISTENING') continue;
    if (!Number.isInteger(pidNum) || pidNum <= 0 || pidNum === excludePid) continue;

    const colonIdx = localAddr.lastIndexOf(':');
    if (colonIdx === -1) continue;
    const parsedPort = Number(localAddr.slice(colonIdx + 1));
    if (parsedPort === targetPort) {
      pids.add(pidNum);
    }
  }

  return Array.from(pids);
}

/**
 * Parses POSIX `lsof -nP -iTCP:<port> -sTCP:LISTEN -t` output into unique PIDs.
 */
export function parsePosixLsofPids(lsofOutput, excludePid = process.pid) {
  const pids = new Set();
  const lines = String(lsofOutput || '').split(/\r?\n/);
  for (const rawLine of lines) {
    const pidNum = Number(rawLine.trim());
    if (Number.isInteger(pidNum) && pidNum > 0 && pidNum !== excludePid) {
      pids.add(pidNum);
    }
  }
  return Array.from(pids);
}

export function findListeningPidsOnPort(port, { excludePid = process.pid } = {}) {
  const targetPort = Number(port);
  if (!Number.isFinite(targetPort) || targetPort <= 0) return [];

  if (process.platform === 'win32') {
    try {
      const stdout = execFileSync('netstat.exe', ['-aon', '-p', 'tcp'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        windowsHide: true,
      });
      return parseWindowsNetstatListeningPids(stdout, targetPort, excludePid);
    } catch {
      return [];
    }
  }

  try {
    const stdout = execFileSync(
      'lsof',
      ['-nP', `-iTCP:${targetPort}`, '-sTCP:LISTEN', '-t'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    );
    return parsePosixLsofPids(stdout, excludePid);
  } catch {
    return [];
  }
}

export function resolveProcessNameByPid(pid) {
  const pidNum = Number(pid);
  if (!Number.isInteger(pidNum) || pidNum <= 0) return '';

  if (process.platform === 'win32') {
    try {
      const stdout = execFileSync(
        'tasklist.exe',
        ['/FI', `PID eq ${pidNum}`, '/FO', 'CSV', '/NH'],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true },
      ).trim();
      const firstLine = stdout.split(/\r?\n/)[0] || '';
      const csvMatch = firstLine.match(/^"([^"]+)"/);
      if (csvMatch && csvMatch[1] && !csvMatch[1].toLowerCase().includes('info:')) {
        return csvMatch[1];
      }
    } catch {
      // ignore lookup failures
    }
    return '';
  }

  try {
    return execFileSync('ps', ['-p', String(pidNum), '-o', 'comm='], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}


function terminateProcessByPid(pid) {
  const pidNum = Number(pid);
  if (!Number.isInteger(pidNum) || pidNum <= 0 || pidNum === process.pid) {
    return false;
  }

  if (process.platform === 'win32') {
    try {
      execFileSync('taskkill.exe', ['/F', '/PID', String(pidNum)], {
        stdio: ['ignore', 'ignore', 'ignore'],
        windowsHide: true,
      });
      return true;
    } catch {
      return false;
    }
  }

  try {
    process.kill(pidNum, 'SIGTERM');
    return true;
  } catch {
    return false;
  }
}

function sleepMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function probePortBindable(port, host = '0.0.0.0') {
  return new Promise((resolve) => {
    const tester = net.createServer();
    tester.unref();

    tester.once('error', (error) => {
      resolve({ available: false, error });
    });

    tester.listen(port, host, () => {
      tester.close(() => {
        resolve({ available: true, error: null });
      });
    });
  });
}

export function formatPortStartupError({
  port,
  host = '0.0.0.0',
  code = 'EADDRINUSE',
  blockingProcesses = [],
  restartAttempted = false,
  detailMessage = '',
} = {}) {
  const procSummary =
    Array.isArray(blockingProcesses) && blockingProcesses.length > 0
      ? blockingProcesses
          .map((p) => (p.name ? `PID ${p.pid} (${p.name})` : `PID ${p.pid}`))
          .join(', ')
      : '';

  const lines = [
    '',
    '==================================================',
    `  [ERROR] Failed to start NexusTavern on ${host}:${port} (${code})`,
    '==================================================',
  ];

  if (code === 'EADDRINUSE') {
    lines.push(
      restartAttempted
        ? `  Port ${port} is already in use and the existing process could not be restarted.`
        : `  Port ${port} is already in use by another process.`,
    );
    if (procSummary) {
      lines.push(`  Blocking process: ${procSummary}`);
    }
  } else if (code === 'EACCES') {
    lines.push(`  Permission denied while binding to ${host}:${port}.`);
  } else if (detailMessage) {
    lines.push(`  ${detailMessage}`);
  }

  lines.push(
    `  Close the application occupying port ${port} (or run terminal as Administrator),`,
    `  or choose another port via NEXUSTAVERN_SERVER_PORT=<port>.`,
    '==================================================',
    '',
  );

  return lines.join('\n');
}

export async function ensurePortAvailableOrRestart(
  port,
  host = '0.0.0.0',
  {
    autoTerminateExisting = true,
    findPids = findListeningPidsOnPort,
    terminatePid = terminateProcessByPid,
    resolveProcessName = resolveProcessNameByPid,
    probePort = probePortBindable,
    retryDelayMs = 150,
    maxRetries = 6,
  } = {},
) {
  const initialProbe = await probePort(port, host);
  if (initialProbe.available) {
    return { ok: true, restartedPids: [] };
  }

  const errCode = initialProbe.error?.code || 'EADDRINUSE';
  if (errCode !== 'EADDRINUSE') {
    const message = formatPortStartupError({
      port,
      host,
      code: errCode,
      restartAttempted: false,
      detailMessage: initialProbe.error?.message || '',
    });
    return { ok: false, code: errCode, blockingProcesses: [], message };
  }

  const existingPids = findPids(port);
  let restartAttempted = false;

  if (autoTerminateExisting && existingPids.length > 0) {
    restartAttempted = true;
    for (const pid of existingPids) {
      terminatePid(pid);
    }

    for (let attempt = 0; attempt < maxRetries; attempt += 1) {
      await sleepMs(retryDelayMs);
      const recheck = await probePort(port, host);
      if (recheck.available) {
        return { ok: true, restartedPids: existingPids };
      }
    }
  }

  const remainingPids = findPids(port);
  const pidList = remainingPids.length > 0 ? remainingPids : existingPids;
  const blockingProcesses = pidList.map((pid) => ({
    pid,
    name: resolveProcessName(pid),
  }));

  const message = formatPortStartupError({
    port,
    host,
    code: 'EADDRINUSE',
    blockingProcesses,
    restartAttempted: restartAttempted || autoTerminateExisting,
    detailMessage: initialProbe.error?.message || '',
  });

  return { ok: false, code: 'EADDRINUSE', blockingProcesses, message };
}
