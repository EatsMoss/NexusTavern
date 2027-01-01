import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { createToolsStore } from '../server/services/toolsStore.js';
import { createToolsRouter } from '../server/routes/tools.js';
import { createComfyStore } from '../server/services/comfyStore.js';
import { createComfyRouter } from '../server/routes/comfyui.js';
import { normalizeToolsConfig, applyApplicationToolPolicy } from '../src/core/tools/settings.js';
import { createToolRegistry } from '../src/core/tools/registry.js';
import { GENERATE_IMAGE_TOOL } from '../src/core/tools/imageTool.js';

test('global Tools defaults off, persists independently and rejects malformed updates', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-tools-'));
  const store = createToolsStore(directory);
  const app = express(); app.use(express.json()); app.use('/tools', createToolsRouter({ store, comfyStore: createComfyStore(directory) }));
  const server = await new Promise((resolve) => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  const url = `http://127.0.0.1:${server.address().port}/tools`;
  const put = (body) => fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  try {
    assert.deepEqual(await store.read(), { version: 1, enabled: false });
    assert.deepEqual((await (await fetch(url)).json()).availableTools, []);
    assert.equal((await put({ enabled: true })).status, 200);
    assert.equal((await createToolsStore(directory).read()).enabled, true);
    for (const body of [{}, { enabled: 'true' }, { enabled: 1 }, { enabled: false, chat: 'other' }, { enabled: true, tools: ['shell'] }]) {
      assert.equal((await put(body)).status, 400);
      assert.equal((await store.read()).enabled, true);
    }
    assert.equal((await put({ enabled: false })).status, 200);
    assert.equal((await store.read()).enabled, false);
    assert.deepEqual((await fs.readdir(directory)).sort(), ['.backups', 'tools.json']);
    await fs.writeFile(path.join(directory, 'tools.json'), '{broken');
    await assert.rejects(store.read(), /Failed to read/);
  } finally { await new Promise((resolve) => server.close(resolve)); await fs.rm(directory, { recursive: true, force: true }); }
});

test('Tools normalization fails closed and write errors are reported rather than acknowledged', async () => {
  for (const raw of [null, {}, { enabled: 'true' }, { enabled: 1 }]) assert.equal(normalizeToolsConfig(raw).enabled, false);
  const app = express(); app.use(express.json()); app.use(createToolsRouter({ store: {
    read: async () => { throw new Error('Read failed'); }, update: async () => { throw new Error('Write failed'); },
  } }));
  const server = await new Promise((resolve) => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  const url = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal((await fetch(url)).status, 500);
    const response = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: true }) });
    assert.equal(response.status, 500);
    assert.equal((await response.json()).ok, false);
  } finally { await new Promise((resolve) => server.close(resolve)); }
});

test('ComfyUI function tool preference persists offline without contacting ComfyUI', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-comfy-tools-'));
  const store = createComfyStore(directory);
  const app = express(); app.use(express.json()); app.use(createComfyRouter({ store,
    connect: async () => { throw new Error('Must not connect'); } }));
  const server = await new Promise((resolve) => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  const put = (body) => fetch(`http://127.0.0.1:${server.address().port}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  try {
    assert.equal((await store.read()).useFunctionTool, false);
    assert.equal((await put({ useFunctionTool: true })).status, 200);
    const saved = await createComfyStore(directory).read();
    assert.equal(saved.useFunctionTool, true);
    assert.equal(saved.enabled, false);
    assert.equal(saved.imported, null);
    assert.equal((await put({ useFunctionTool: 'true' })).status, 400);
    assert.equal((await store.read()).useFunctionTool, true);
  } finally { await new Promise((resolve) => server.close(resolve)); await fs.rm(directory, { recursive: true, force: true }); }
});

test('application tool policy removes injected capabilities but preserves independent hosted search', () => {
  const definitions = createToolRegistry([GENERATE_IMAGE_TOOL]).list();
  for (const protocol of ['openai', 'anthropic', 'gemini']) {
    const hosted = protocol === 'anthropic' ? { type: 'web_search_20250305', name: 'web_search' }
      : protocol === 'gemini' ? { google_search: {} } : null;
    for (const enabled of [false, true]) {
      const payload = { tools: [{ type: 'function', function: { name: 'shell' } },
        { functionDeclarations: [{ name: 'shell' }] }, ...(hosted ? [hosted] : [])],
      tool_choice: 'required', toolConfig: { functionCallingConfig: { mode: 'ANY' } },
      functions: [{ name: 'shell' }], function_call: { name: 'shell' }, parallel_tool_calls: true,
      web_search_options: { search_context_size: 'low' }, stream: true };
      applyApplicationToolPolicy(payload, protocol, [], enabled);
      assert.doesNotMatch(JSON.stringify(payload), /shell|functionDeclarations|tool_choice|function_call|parallel_tool_calls/);
      assert.deepEqual(payload.tools, hosted ? [hosted] : undefined);
      assert.equal(payload.stream, true);
      assert.deepEqual(payload.web_search_options, { search_context_size: 'low' });
      const withDefinitions = applyApplicationToolPolicy({ tools: hosted ? [hosted] : [] }, protocol, definitions, enabled);
      assert.equal(JSON.stringify(withDefinitions).includes('generate_image'), enabled);
    }
  }
});

test('Tools UI follows shell composition, canonical controls and server-owned state', async () => {
  const read = (relative) => fs.readFile(new URL(`../${relative}`, import.meta.url), 'utf8');
  const [composer, viewport, shell, sheets, panel, hook, server, streamer] = await Promise.all([
    read('src/features/chat/ChatComposer.jsx'), read('src/features/chat/ChatViewport.jsx'),
    read('src/app/AppShell/AppShell.jsx'), read('src/app/AppShell/CenterWorkspaceSheets.jsx'),
    read('src/features/comfyui/ComfyTomePanel.jsx'), read('src/features/tools/useToolsWorkspace.js'),
    read('server/app.js'), read('server/services/llmStreamer.js'),
  ]);
  assert.match(composer, /id: 'tools',\s*icon: 'wrench'/);
  assert.match(composer, /disabled: toolsDisabled,\s*busy: toolsBusy/);
  assert.doesNotMatch(composer, /disabled: toolsDisabled \|\| toolsBusy/);
  assert.match(composer, /onToggle: onToggleTools/);
  assert.match(composer, /active: webSearchMode === 'native' \|\| \(webSearchMode === 'custom' && toolsEnabled\)/);
  assert.match(composer, /Web Fetch paused/);
  assert.match(composer, /Native web search is independent/);
  assert.doesNotMatch(composer, /onPatchOpenaiData\?\.\(\{ tools/);
  assert.match(viewport, /onToggleTools=\{onToggleTools\}/);
  assert.match(shell, /useToolsWorkspace\(\{/);
  const centerProps = shell.match(/const centerSheetsSharedProps = \{([\s\S]*?)\n {2}\};/)?.[1];
  assert.ok(centerProps, 'The central workspace props must exist');
  assert.match(centerProps, /\btoolsWorkspace\s*,/, 'Tools state must reach the central workspace on initial render');
  assert.match(shell, /<CenterWorkspaceSheets \{\.\.\.centerSheetsSharedProps\}/);
  assert.match(sheets, /toolsEnabled=\{toolsWorkspace.config.enabled\}/);
  assert.match(panel, /<SettingsGroup title="Generation" icon="images">/);
  assert.match(panel, /Image Prompt Instructions/);
  assert.match(panel, /Review Prompt Before Generation/);
  assert.match(panel, /control=\{<Switch bare checked=\{config.useFunctionTool === true\}/);
  assert.doesNotMatch(hook, /localStorage|notifyRef.current\?\.\([^\n]*success/);
  assert.match(hook, /Tools save failed:/);
  assert.match(server, /app.use\('\/api\/tools', toolsRouter\)/);
  assert.ok(server.indexOf('app.use(securityGuard)') < server.indexOf("app.use('/api/tools'"));
  assert.match(streamer, /applyApplicationToolPolicy\(payload, target.protocol, toolDefinitions, toolDefinitions.length > 0\)/);
});

test('Tools saving uses the UI kit busy state without a disabled cursor or duplicate activation', async () => {
  const source = await fs.readFile(new URL('../src/ui/molecules/IconToggleGroup/IconToggleGroup.jsx', import.meta.url), 'utf8');
  const hook = await fs.readFile(new URL('../src/features/tools/useToolsWorkspace.js', import.meta.url), 'utf8');
  assert.match(source, /busy=\{Boolean\(item.busy\)\}/);
  assert.match(source, /aria-busy=\{busy \|\| undefined\}/);
  assert.match(source, /disabled=\{disabled\}/);
  assert.doesNotMatch(source, /disabled=\{disabled \|\| busy\}/);
  assert.match(source, /if \(!disabled && !busy\) onToggle\?\.\(!active\)/);
  assert.match(hook, /if \(!ready \|\| activeRef.current\) return/);
});