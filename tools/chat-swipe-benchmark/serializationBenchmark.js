import os from 'node:os';
import { createSerializationMessages, measureSerialization } from './serializationScenario.js';

const results = [];
for (const config of [
  { name: 'short', count: 4, textLength: 512 },
  { name: 'long', count: 300, textLength: 2048 },
  { name: 'stress', count: 1200, textLength: 2048 },
]) {
  results.push({ name: config.name, ...await measureSerialization({
    messages: createSerializationMessages(config.count, config.textLength),
  }) });
}
console.log(JSON.stringify({
  node: process.version,
  platform: process.platform,
  cpu: os.cpus()[0]?.model,
  scope: 'Pure CPU primitives matching continuation JSON envelope and SHA-256. No disk, HTTP, backup, React or FPS. cpuTotal sums separately timed stringify/hash/parse, not a full swipe. structuredClone is only a local cloning cost indicator, not worker postMessage latency. Stress is outside the original 300-message workload. No weak-device conclusions.',
  results,
}, null, 2));