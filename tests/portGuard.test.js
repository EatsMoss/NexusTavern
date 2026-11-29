import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import {
  parseWindowsNetstatListeningPids,
  parsePosixLsofPids,
  formatPortStartupError,
  ensurePortAvailableOrRestart,
} from '../server/utils/portGuard.js';

describe('portGuard — occupied port detection, restart retry & console error reporting', () => {
  it('extracts unique listening PIDs for the exact target port from Windows netstat output', () => {
    const sample = [
      'Active Connections',
      '  Proto  Local Address          Foreign Address        State           PID',
      '  TCP    0.0.0.0:8088           0.0.0.0:0              LISTENING       25212',
      '  TCP    [::]:8088              [::]:0                 LISTENING       25212',
      '  TCP    127.0.0.1:80880        0.0.0.0:0              LISTENING       9999',
      '  TCP    127.0.0.1:8088         127.0.0.1:54112        ESTABLISHED     4444',
      '  TCP    0.0.0.0:8088           0.0.0.0:0              LISTENING       0',
      '  TCP    0.0.0.0:8088           0.0.0.0:0              LISTENING       7777',
    ].join('\r\n');

    assert.deepEqual(parseWindowsNetstatListeningPids(sample, 8088, 7777), [25212]);
    assert.deepEqual(parseWindowsNetstatListeningPids(sample, 5173, 7777), []);
  });

  it('parses POSIX lsof PIDs while excluding current PID and invalid lines', () => {
    const sample = '1420\n1420\n9001\n\n0\n';
    assert.deepEqual(parsePosixLsofPids(sample, 9001), [1420]);
  });

  it('formats a clear console error message when a busy port cannot be restarted', () => {
    const msg = formatPortStartupError({
      port: 8088,
      host: '0.0.0.0',
      code: 'EADDRINUSE',
      blockingProcesses: [{ pid: 4321, name: 'other-server.exe' }],
      restartAttempted: true,
    });

    assert.match(msg, /\[ERROR\] Failed to start NexusTavern on 0\.0\.0\.0:8088 \(EADDRINUSE\)/);
    assert.match(msg, /could not be restarted/i);
    assert.match(msg, /PID 4321 \(other-server\.exe\)/);
    assert.match(msg, /NEXUSTAVERN_SERVER_PORT/);
  });

  it('reports failure with detailed console message when an occupied TCP port cannot be freed', async () => {
    const blocker = net.createServer();
    await new Promise((resolve) => blocker.listen(0, '127.0.0.1', resolve));
    const occupiedPort = blocker.address().port;

    try {
      const terminatedCalls = [];
      const result = await ensurePortAvailableOrRestart(occupiedPort, '127.0.0.1', {
        autoTerminateExisting: true,
        findPids: () => [99999],
        terminatePid: (pid) => {
          terminatedCalls.push(pid);
          return false; // Simulate process termination denied / failed
        },
        resolveProcessName: () => 'locked-service.exe',
        retryDelayMs: 10,
        maxRetries: 2,
      });

      assert.equal(result.ok, false);
      assert.equal(result.code, 'EADDRINUSE');
      assert.deepEqual(terminatedCalls, [99999]);
      assert.deepEqual(result.blockingProcesses, [
        { pid: 99999, name: 'locked-service.exe' },
      ]);
      assert.match(result.message, new RegExp(`127\\.0\\.0\\.1:${occupiedPort}`));
      assert.match(result.message, /could not be restarted/);
      assert.match(result.message, /PID 99999 \(locked-service\.exe\)/);
    } finally {
      await new Promise((resolve) => blocker.close(resolve));
    }
  });

  it('succeeds cleanly once the previous process releases the port during restart retry', async () => {
    const blocker = net.createServer();
    await new Promise((resolve) => blocker.listen(0, '127.0.0.1', resolve));
    const occupiedPort = blocker.address().port;

    let closed = false;
    try {
      const result = await ensurePortAvailableOrRestart(occupiedPort, '127.0.0.1', {
        autoTerminateExisting: true,
        findPids: () => (closed ? [] : [55555]),
        terminatePid: () => {
          closed = true;
          blocker.close();
          return true;
        },
        resolveProcessName: () => 'node.exe',
        retryDelayMs: 25,
        maxRetries: 10,
      });

      assert.equal(result.ok, true);
      assert.deepEqual(result.restartedPids, [55555]);
    } finally {
      if (!closed) {
        await new Promise((resolve) => blocker.close(resolve));
      }
    }
  });
});
