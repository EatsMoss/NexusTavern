import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';

const source = await fs.readFile(new URL('../src/features/comfyui/useComfyWorkspace.js', import.meta.url), 'utf8');
const hook = source.slice(source.indexOf('export function useComfyWorkspace')).replace('export function', 'function');

function mountWorkspace(config, enabled = true) {
  const effects = [];
  const connections = [];
  let reads = 0;
  const context = {
    AbortController,
    useState: (initial) => [initial, () => {}],
    useRef: (current) => ({ current }),
    useCallback: (callback) => callback,
    useEffect: (callback) => effects.push(callback),
    createComfyAutosave: () => ({ stop() {}, enqueue() {} }),
    fetchComfyConfig: async () => { reads += 1; return { config }; },
    connectComfyServer: async (address, signal) => {
      connections.push({ address, signal });
      return { config, connection: { version: 'test' } };
    },
    describeComfyAspectRatio: () => ({}),
  };
  vm.createContext(context);
  const workspace = vm.runInContext(`${hook}\nuseComfyWorkspace({ enabled: ${enabled} });`, context);
  const cleanup = effects.at(-1)();
  return { workspace, connections, cleanup, reads: () => reads };
}

test('startup does not connect a disabled extension even with a saved workflow', async () => {
  for (const imported of [null, { filename: 'saved.json' }]) {
    const mounted = mountWorkspace({ enabled: false, imported, address: 'http://localhost:8188' });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(mounted.reads(), 1);
    assert.equal(mounted.connections.length, 0);
    mounted.cleanup();
  }
});

test('startup connects an enabled extension once using its saved address', async () => {
  for (const imported of [null, { filename: 'saved.json' }]) {
    const mounted = mountWorkspace({ enabled: true, imported, address: 'http://localhost:9191' });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(mounted.connections.length, 1);
    assert.equal(mounted.connections[0].address, 'http://localhost:9191');
    mounted.cleanup();
  }
});

test('background readiness prevents startup requests and cleanup cancels pending initialization', async () => {
  const config = { enabled: true, imported: {}, address: 'http://localhost:8188' };
  const inactive = mountWorkspace(config, false);
  assert.equal(inactive.reads(), 0);
  const cancelled = mountWorkspace(config);
  cancelled.cleanup();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(cancelled.connections.length, 0);
});

test('manual connection remains available while the extension is disabled', async () => {
  const mounted = mountWorkspace({ enabled: false, imported: {}, address: 'http://localhost:8188' });
  await new Promise((resolve) => setImmediate(resolve));
  await mounted.workspace.connect('http://localhost:9292');
  assert.equal(mounted.connections.length, 1);
  assert.equal(mounted.connections[0].address, 'http://localhost:9292');
  mounted.cleanup();
});