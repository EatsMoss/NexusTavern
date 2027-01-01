import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance, monitorEventLoopDelay } from 'node:perf_hooks';

const args = process.argv.slice(2);
const out = path.resolve(args[args.indexOf('--out') + 1] || 'test-results/workspace-backend.json');
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-workspace-benchmark-'));
process.env.NEXUSTAVERN_DATA_DIR = directory;
const marker = path.join(directory, '.benchmark-owner');
fs.writeFileSync(marker, String(process.pid), { flag: 'wx' });
const header = JSON.stringify({ user_name: 'User', character_name: 'Fixture', chat_metadata: {} });
const message = JSON.stringify({ name: 'Fixture', is_user: false, mes: 'Synthetic text '.repeat(12), send_date: '2026-01-01T00:00:00Z' });
let instance;
let delay;
try {
  fs.mkdirSync(path.join(directory, 'characters'));
  fs.mkdirSync(path.join(directory, 'chats'));
  for (let index = 0; index < 800; index++) {
    const name = `Fixture ${String(index).padStart(4, '0')}`;
    fs.writeFileSync(path.join(directory, 'characters', `${name}.json`), JSON.stringify({ name, description: 'Synthetic', first_mes: 'Hello', extensions: {} }));
    const folder = path.join(directory, 'chats', name);
    fs.mkdirSync(folder);
    for (let chat = 0; chat < (index < 600 ? 4 : 3); chat++) {
      fs.writeFileSync(path.join(folder, `${chat}.jsonl`), `${header}\n${(message + '\n').repeat(12)}`);
    }
  }
  const largeFile = path.join(directory, 'chats/Fixture 0000/large.jsonl');
  const largeMessage = JSON.stringify({ name: 'Fixture', is_user: false, mes: 'Synthetic '.repeat(205), extra: { unknown: true }, swipes: ['Synthetic '.repeat(205)] });
  fs.writeFileSync(largeFile, `${header}\n${(largeMessage + '\n').repeat(10000)}`);
  const { startServer } = await import('../../server/index.js');
  const { listCharacterCards } = await import('../../server/services/cardStore.js');
  const { readParsedJsonlChat, invalidateChatFileCache, getChatWindow } = await import('../../server/services/chatJsonlCodec.js');
  const { cancelScheduledPersistentIndexSave } = await import('../../server/services/cardIndexCache.js');
  const started = performance.now();
  instance = await startServer({ port: 0, host: '127.0.0.1', open: false, reclaim: false, signals: false });
  const startMs = performance.now() - started;
  delay = monitorEventLoopDelay({ resolution: 10 });
  delay.enable();
  const measure = async (run) => {
    globalThis.gc?.();
    delay.reset();
    await new Promise((resolve) => setTimeout(resolve, 25));
    const cpu = process.cpuUsage();
    const start = performance.now();
    const result = await run();
    const elapsedMs = performance.now() - start;
    await new Promise((resolve) => setTimeout(resolve, 25));
    const usage = process.cpuUsage(cpu);
    return { elapsedMs, cpuMs: (usage.user + usage.system) / 1000,
      eventLoopMaxMs: delay.max / 1e6, eventLoopP99Ms: delay.percentile(99) / 1e6,
      memory: process.memoryUsage(), result };
  };
  const libraryCold = await measure(async () => (await listCharacterCards()).length);
  const libraryWarm = [];
  for (let index = 0; index < 3; index++) libraryWarm.push(await measure(async () => (await listCharacterCards()).length));
  cancelScheduledPersistentIndexSave();
  const readCold = [];
  const readWarm = [];
  for (let index = 0; index < 5; index++) {
    invalidateChatFileCache(largeFile);
    readCold.push(await measure(() => readParsedJsonlChat(largeFile).messages.length));
    readWarm.push(await measure(() => readParsedJsonlChat(largeFile).messages.length));
  }
  const windows = [];
  for (let index = 0; index < 5; index++) windows.push(await measure(() => getChatWindow('Fixture 0000.json', { fileName: 'large.jsonl', limit: 20 }).messages.length));
  const window = windows[0];
  const idle = await measure(() => new Promise((resolve) => setTimeout(() => resolve(true), 1000)));
  assert.equal(libraryCold.result, 800);
  assert.equal(readCold[0].result, 10000);
  assert.equal(window.result, 20);
  assert.deepEqual(await instance.shutdown(), { graceful: true, timedOut: false });
  const report = { status: 0, node: process.version, platform: process.platform, cpu: os.cpus()[0]?.model,
    fixture: { cards: 800, chats: 3001, largeMessages: 10000, largeBytes: fs.statSync(largeFile).size },
    scope: 'Synthetic library only. Cold = process/parser cache, not flushed OS disk cache. No physical phone, FPS or power measurement.',
    forcedGc: typeof globalThis.gc === 'function', startMs, libraryCold, libraryWarm, readCold, readWarm, window, windows, idle };
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ status: 0, out, startMs, libraryColdMs: libraryCold.elapsedMs,
    readColdMs: readCold.map((sample) => sample.elapsedMs) }));
} finally {
  delay?.disable();
  if (instance?.server.listening) await instance.shutdown();
  if (fs.readFileSync(marker, 'utf8') === String(process.pid)) fs.rmSync(directory, { recursive: true, force: true });
}