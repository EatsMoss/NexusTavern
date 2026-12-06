import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { invalidateChatFileCache } from '../../server/services/chatJsonlCodec.js';
import { prepareScenario, runScenarioPass } from './scenario.js';

const temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-swipe-benchmark-'));
const results = [];
try {
  for (const config of [
    { name: 'short', tailMessages: 4, textLength: 512 },
    { name: 'long', tailMessages: 300, textLength: 2048 },
  ]) {
    const directory = path.join(temporaryRoot, config.name);
    const filePath = path.join(temporaryRoot, `${config.name}.jsonl`);
    const start = performance.now();
    const fixture = await prepareScenario({ directory, ...config });
    const setupMs = Number((performance.now() - start).toFixed(3));
    const passes = [];
    for (const pass of ['first', 'repeat', 'restarted']) {
      passes.push({ name: pass, ...await runScenarioPass(fixture, { filePath, directory, restart: pass === 'restarted' }) });
    }
    const files = await fs.readdir(directory);
    let diskBytes = 0;
    for (const file of files) diskBytes += (await fs.stat(path.join(directory, file))).size;
    results.push({ ...config, anchors: 20, variants: 20, setupMs, files: files.length, diskBytes, passes });
    invalidateChatFileCache(filePath);
  }
  console.log(JSON.stringify({
    node: process.version,
    platform: process.platform,
    cpu: os.cpus()[0]?.model,
    scope: 'Production continuation selection, JSONL writing and pure token estimator; no HTTP, backup, React, DOM or browser FPS measurement. Load/save timings include serialization/hash/I/O as applicable. Restart recreates the continuation store and rereads JSONL; OS file cache is not flushed.',
    results,
  }, null, 2));
} finally {
  // Only this process-owned mkdtemp directory is removed; user data is never used.
  await fs.rm(temporaryRoot, { recursive: true, force: true });
}