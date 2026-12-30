import { test, expect } from './test.js';
import { observeFixture, attachFixtureFailure } from './fixtureDiagnostics.js';
import { PLUGIN_RPC_MAX_BYTES } from '../../src/core/plugins/rpcProtocol.js';

test.beforeEach(async ({ page }) => {
  observeFixture(page);
  page.on('pageerror', (error) => { throw error; });
  await page.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  await page.goto('/');
});

test.afterEach(async ({ page }, testInfo) => { await attachFixtureFailure(page, testInfo); });

async function initialize(page, source, options = {}) {
  return page.evaluate(async ({ source, options }) => {
    const { createIsolatedPluginHost } = await import('/src/app/plugins/isolatedHost.js');
    let stops = 0;
    let subscriptions = 0;
    const manifest = { manifestVersion: 1, id: 'fixture.isolated', name: 'Isolated', version: '1.0.0',
      api: { major: 1, minMinor: 0 }, entry: { client: 'index.js' },
      permissions: { required: [], optional: ['context.chat.read', 'commands.chat.generation.stop'] } };
    const host = createIsolatedPluginHost({ safeMode: options.safeMode ?? false, chatContext: options.realOwner ? globalThis.__sandboxOwner : {
      getSelection: () => ({ revision: 1, cardId: 'Fixture.json', chatFile: 'first.jsonl' }),
      readStatus: () => ({ loading: false, isGenerating: true, secret: 'private-provider-key', messages: ['private'] }),
      stopGeneration: () => { stops += 1; return true; },
      subscribe: () => { subscriptions += 1; return () => { subscriptions -= 1; }; },
    }, sandboxOptions: { startupTimeoutMs: 1500, heartbeatTimeoutMs: 1000 } });
    globalThis.__isolatedFixture = { host, get stops() { return stops; }, get subscriptions() { return subscriptions; } };
    host.register(manifest, source);
    if (options.grants !== false) host.setGrants(manifest.id, ['context.chat.read', 'commands.chat.generation.stop']);
    try { await host.enable(manifest.id); } catch { /* Tests inspect safe host diagnostics below. */ }
    return { state: host.get(manifest.id).state, diagnostic: host.getDiagnostic(manifest.id) };
  }, { source, options });
}

test('opaque worker reads and stops only through real bound grants; host DOM and storage are absent', async ({ page }) => {
  await page.evaluate(() => { localStorage.setItem('plugin-secret-canary', 'private'); globalThis.document.cookie = 'pluginSecret=private'; });
  const result = await initialize(page, `export async function activate(api) {
    for (const name of ['window','document','parent','top','localStorage','sessionStorage']) {
      if (typeof globalThis[name] !== 'undefined') throw new Error('Host access');
    }
    if (self.origin !== 'null') throw new Error('Not opaque');
    try { await indexedDB.databases(); throw new Error('Storage access'); } catch (error) {
      if (error.message === 'Storage access') throw error;
    }
    try { await caches.keys(); throw new Error('Cache access'); } catch(error) {
      if(error.message === 'Cache access') throw error;
    }
    const snapshot = await api.context.getSelectedChat();
    if (JSON.stringify(snapshot).includes('private') || Object.keys(api).includes('host')) throw new Error('Secret');
    const result = await api.commands.stopSelectedChatGeneration({target:{cardId:snapshot.chat.cardId,chatFile:snapshot.chat.chatFile},selectionRevision:snapshot.selectionRevision});
    if (!result.stopRequested || result.origin.pluginId !== 'fixture.isolated') throw new Error('Stop');
    await api.events.subscribeSelectedChat(() => {});
  }`);
  expect(result).toEqual({ state: 'active', diagnostic: null });
  expect(await page.evaluate(() => ({ stops: globalThis.__isolatedFixture.stops, subscriptions: globalThis.__isolatedFixture.subscriptions })))
    .toEqual({ stops: 1, subscriptions: 1 });
  const frame = page.locator('iframe[title="Isolated plugin worker"]');
  await expect(frame).toHaveAttribute('sandbox', 'allow-scripts');
  await expect(frame).toHaveAttribute('referrerpolicy', 'no-referrer');
  await expect(frame).toHaveAttribute('allow', /camera 'none'/);
  await page.evaluate(() => globalThis.__isolatedFixture.host.shutdown());
  await expect(frame).toHaveCount(0);
  expect(await page.evaluate(() => globalThis.__isolatedFixture.subscriptions)).toBe(0);
});

test('denied permission stays denied; ordinary shell remains usable', async ({ page }) => {
  expect(await initialize(page, `export async function activate(api) {
    try { await api.context.getSelectedChat(); throw new Error('Allowed'); }
    catch (error) { if (error.code !== 'PLUGIN_PERMISSION_DENIED') throw error; }
  }`, { grants: false })).toEqual({ state: 'active', diagnostic: null });
  await page.getByRole('button', { name: 'Other area 0' }).click();
  await expect(page.getByRole('button', { name: 'Other area 1' })).toBeVisible();
  await page.evaluate(() => globalThis.__isolatedFixture.host.shutdown());
});

test('CSP blocks fetch, XHR, WebSocket, remote imports and nested network workers without origin-null API access', async ({ page }) => {
  const sent = [];
  const failures = [];
  await page.route('**/*sandbox-exfil-canary*', (route) => { sent.push(route.request().url()); return route.abort(); });
  page.on('requestfailed', (request) => { if (request.url().includes('sandbox-exfil-canary')) failures.push(request.failure()?.errorText); });
  const result = await initialize(page, `export async function activate() {
    const url = 'http://127.0.0.1:4317/api/sandbox-exfil-canary';
    let denied = 0;
    try { await fetch(url, {credentials:'include'}); } catch { denied++; }
    await new Promise(resolve => { const xhr = new XMLHttpRequest(); xhr.open('GET', url); xhr.onerror = () => {denied++;resolve();}; xhr.onload = () => resolve(); xhr.send(); });
    await new Promise(resolve => { try {
      const socket = new WebSocket('ws://127.0.0.1:4317/sandbox-exfil-canary');
      socket.onerror = () => {denied++;resolve();}; socket.onopen = () => {socket.close();resolve();};
    } catch {denied++;resolve();} });
    try { await import(url); } catch { denied++; }
    try { new Worker(url); } catch { denied++; }
    if (denied !== 5) throw new Error('Network allowed');
    for (const name of ['Image','Audio','open','location','RTCPeerConnection']) {
      if (typeof globalThis[name] !== 'undefined' && name !== 'location') throw new Error('Alternative channel');
    }
    if (typeof location.assign !== 'undefined') throw new Error('Navigation');
    if (typeof navigator.sendBeacon !== 'undefined' || typeof navigator.serviceWorker !== 'undefined') throw new Error('Alternative API');
    let blockedNested;
    const nested = new Promise(resolve => {blockedNested=resolve;});
    const local = URL.createObjectURL(new Blob([
      "fetch('"+url+"').then(()=>postMessage('allowed'),()=>postMessage('denied'));"
    ],{type:'text/javascript'}));
    const nestedWorker = new Worker(local);
    nestedWorker.onmessage = event => {nestedWorker.terminate();URL.revokeObjectURL(local);blockedNested(event.data);};
    if(await nested!=='denied') throw new Error('Nested CSP bypass');
  }`);
  expect(result).toEqual({ state: 'active', diagnostic: null });
  // Chromium emits request/requestfailed for CSP-rejected attempts too; only reaching routing would mean network admission.
  expect(sent).toEqual([]);
  expect(failures.length).toBeGreaterThan(0);
  expect(failures.every((reason) => reason?.toLowerCase() === 'csp')).toBe(true);
  await page.evaluate(() => globalThis.__isolatedFixture.host.shutdown());
  await expect.poll(() => page.workers().length).toBe(0);
});

test('throwing client has fixed diagnostics, removes sandbox and permits explicit recovery', async ({ page }) => {
  const result = await initialize(page, `export function activate() { throw new Error('private-secret-canary'); }`);
  expect(result.state).not.toBe('active');
  expect(JSON.stringify(result)).not.toContain('private-secret-canary');
  await expect(page.locator('iframe[title="Isolated plugin worker"]')).toHaveCount(0);
  await page.evaluate(async () => { const host = globalThis.__isolatedFixture.host; await host.disable('fixture.isolated'); host.unregister('fixture.isolated');
    host.register({manifestVersion:1,id:'fixture.isolated',name:'Recovered',version:'1.0.0',api:{major:1,minMinor:0},entry:{client:'index.js'},permissions:{required:[]}}, 'export function activate() {}');
    await host.enable('fixture.isolated'); });
  expect(await page.evaluate(() => globalThis.__isolatedFixture.host.get('fixture.isolated').state)).toBe('active');
  await page.evaluate(() => globalThis.__isolatedFixture.host.shutdown());
});

test('synchronous CPU runaway is terminated by host watchdog without blocking shell or shutdown', async ({ page }) => {
  const result = await initialize(page, `export function activate() { setTimeout(() => { while (true) {} }, 50); }`);
  expect(result.state).toBe('active');
  await page.getByRole('button', { name: 'Other area 0' }).click();
  await expect(page.getByRole('button', { name: 'Other area 1' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => globalThis.__isolatedFixture.host.getDiagnostic('fixture.isolated')?.code)).toBe('PLUGIN_SANDBOX_TIMEOUT');
  await expect(page.locator('iframe[title="Isolated plugin worker"]')).toHaveCount(0);
  await expect.poll(() => page.workers().length).toBe(0);
  expect(await page.evaluate(async () => (await globalThis.__isolatedFixture.host.shutdown()).graceful)).toBe(true);
});

test('runaway during activation also has bounded startup and leaves no sandbox', async ({ page }) => {
  const result = await initialize(page, 'export function activate() { while (true) {} }');
  expect(result.state).not.toBe('active');
  expect(result.diagnostic?.code).toBe('PLUGIN_SANDBOX_TIMEOUT');
  await expect(page.locator('iframe[title="Isolated plugin worker"]')).toHaveCount(0);
  await page.evaluate(() => globalThis.__isolatedFixture.host.shutdown());
});

test('revoke, disable, reconnect and safe mode terminate local instances and never auto-reactivate', async ({ page }) => {
  expect((await initialize(page, 'export async function activate(api) { await api.events.subscribeSelectedChat(() => {}); }')).state).toBe('active');
  const result = await page.evaluate(async () => {
    const host = globalThis.__isolatedFixture.host;
    const old = host.get('fixture.isolated').instanceId;
    await host.revoke('fixture.isolated');
    const stopped = host.get('fixture.isolated').state;
    host.setGrants('fixture.isolated', ['context.chat.read']); await host.enable('fixture.isolated');
    const replaced = host.get('fixture.isolated').instanceId !== old;
    await host.setSafeMode(true);
    const denied = await host.enable('fixture.isolated').catch(error => error.code);
    await host.setSafeMode(false);
    const staysDisabled = host.get('fixture.isolated').state;
    await host.enable('fixture.isolated');
    const shutdown = host.shutdown(); const shared = shutdown === host.shutdown();
    return { stopped, replaced, denied, staysDisabled, shared, graceful: (await shutdown).graceful, subscriptions: globalThis.__isolatedFixture.subscriptions };
  });
  expect(result).toEqual({ stopped: 'disabled', replaced: true, denied: 'PLUGIN_SAFE_MODE', staysDisabled: 'disabled', shared: true, graceful: true, subscriptions: 0 });
  await expect(page.locator('iframe[title="Isolated plugin worker"]')).toHaveCount(0);
});

for (const [kind, code] of [['replay', 'PLUGIN_RPC_REPLAY'], ['forged', 'PLUGIN_RPC_MESSAGE_INVALID'], ['oversize', 'PLUGIN_RPC_SIZE_INVALID']]) {
  test(`actual malicious worker ${kind} closes its port and cannot change host authority`, async ({ page }) => {
    const result = await initialize(page, `export async function activate(api) {
      const original = MessagePort.prototype.postMessage;
      MessagePort.prototype.postMessage = function(raw, ...args) {
        original.call(this, raw, ...args);
        if (typeof raw !== 'string') return;
        const message = JSON.parse(raw);
        if (message.type !== 'request') return;
        MessagePort.prototype.postMessage = original;
        const attack = ${JSON.stringify(kind)};
        if (attack === 'replay') original.call(this, raw);
        if (attack === 'forged') original.call(this, JSON.stringify({...message,id:message.id+1,pluginId:'other.plugin',grants:['storage.write']}));
        if (attack === 'oversize') original.call(this, 'x'.repeat(${PLUGIN_RPC_MAX_BYTES + 1}));
      };
      await api.context.getSelectedChat();
    }`);
    expect(result.diagnostic?.code).toBe(code);
    await expect(page.locator('iframe[title="Isolated plugin worker"]')).toHaveCount(0);
    expect(await page.evaluate(() => globalThis.__isolatedFixture.stops)).toBe(0);
    await page.evaluate(() => globalThis.__isolatedFixture.host.shutdown());
  });
}

test('forged window/control messages are not RPC and a control flood is terminated', async ({ page }) => {
  expect((await initialize(page, 'export function activate() {}')).state).toBe('active');
  await page.evaluate(() => globalThis.postMessage({v:1,type:'request',id:1,method:'setGrants',pluginId:'fixture.isolated'}, '*'));
  expect(await page.evaluate(() => globalThis.__isolatedFixture.host.get('fixture.isolated').state)).toBe('active');
  await page.evaluate(() => globalThis.__isolatedFixture.host.shutdown());
  const result = await initialize(page, `export function activate() { for(let i=0;i<100;i++) postMessage('heartbeat'); }`);
  expect(result.diagnostic?.code).toBe('PLUGIN_SANDBOX_FAILED');
  await expect(page.locator('iframe[title="Isolated plugin worker"]')).toHaveCount(0);
  await page.evaluate(() => globalThis.__isolatedFixture.host.shutdown());
});

test('independent tabs have local sessions, no background Stop and no cross-tab grant authority', async ({ page, context }) => {
  const other = await context.newPage();
  await other.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  await other.goto('/');
  expect((await initialize(page, 'export function activate() {}')).state).toBe('active');
  expect((await initialize(other, `export async function activate(api) {
    try {await api.context.getSelectedChat();throw new Error('Allowed');} catch(error) {if(error.code!=='PLUGIN_PERMISSION_DENIED')throw error;}
  }`, { grants: false })).state).toBe('active');
  expect(await other.evaluate(() => globalThis.__isolatedFixture.host.getGrants('fixture.isolated'))).toEqual([]);
  await page.evaluate(() => globalThis.__isolatedFixture.host.revoke('fixture.isolated'));
  expect(await other.evaluate(() => ({ state: globalThis.__isolatedFixture.host.get('fixture.isolated').state,
    stops: globalThis.__isolatedFixture.stops }))).toEqual({ state: 'active', stops: 0 });
  await page.evaluate(() => globalThis.__isolatedFixture.host.shutdown());
  await other.evaluate(() => globalThis.__isolatedFixture.host.shutdown()); await other.close();
});

test('source markup remains worker data and Permissions Policy cannot confer host hardware access', async ({ page }) => {
  const result = await initialize(page, `export function activate() {
    const text = '</script><script>globalThis.pluginMarkupCanary=true</script>';
    if(!text.includes('pluginMarkupCanary'))throw new Error('Source changed');
    if(typeof navigator.geolocation!=='undefined'||typeof navigator.mediaDevices!=='undefined')throw new Error('Hardware access');
  }`);
  expect(result).toEqual({ state: 'active', diagnostic: null });
  expect(await page.evaluate(() => ({ injected: globalThis.pluginMarkupCanary,
    markup: globalThis.document.querySelector('iframe[title="Isolated plugin worker"]').srcdoc.includes('pluginMarkupCanary') })))
    .toEqual({ injected: undefined, markup: false });
  const relay = page.frames().find((frame) => frame !== page.mainFrame());
  expect(await relay.evaluate(() => ['camera','microphone','geolocation','payment','usb'].map((name) =>
    globalThis.document.featurePolicy.allowsFeature(name)))).toEqual([false, false, false, false, false]);
  await page.evaluate(() => globalThis.__isolatedFixture.host.shutdown());
});

test('opaque worker BroadcastChannel cannot receive host-origin data', async ({ page }) => {
  await page.evaluate(() => {
    const channel = new BroadcastChannel('plugin-broadcast-canary');
    const timer = setInterval(() => channel.postMessage('private-host-canary'), 10);
    globalThis.__broadcastCleanup = () => { clearInterval(timer); channel.close(); };
  });
  const result = await initialize(page, `export async function activate() {
    let channel;
    try {channel = new BroadcastChannel('plugin-broadcast-canary');} catch {return;}
    let received = false;
    channel.onmessage = () => {received=true;};
    await new Promise(resolve => setTimeout(resolve,200));channel.close();
    if(received)throw new Error('Host broadcast access');
  }`);
  expect(result).toEqual({ state: 'active', diagnostic: null });
  await page.evaluate(() => { globalThis.__broadcastCleanup(); return globalThis.__isolatedFixture.host.shutdown(); });
});

test('worker Stop passes through real chat owner and SSE persists the partial answer normally', async ({ page }) => {
  let finish;
  let starts = 0;
  const stops = [];
  const waiting = new Promise((resolve) => { finish = resolve; });
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith('/api/')) return route.continue();
    if (url.pathname === '/api/characters/Fixture.json') return route.fulfill({ json: { ok: true, card: { avatar: 'Fixture.json', name: 'Fixture', first_mes: 'Greeting' } } });
    if (url.pathname === '/api/chats/Fixture.json') return route.fulfill({ json: { ok: true, chats: [{ fileName: 'first.jsonl', messageCount: 1 }], totalChats: 1 } });
    if (url.pathname === '/api/hub/generate') {
      starts += 1; await waiting;
      return route.fulfill({ contentType: 'text/event-stream', body: 'data: {"type":"done","stopped":true,"message":{"index":1,"name":"Fixture","mes":"Saved isolated partial reply"},"totalMessages":2}\n\ndata: [DONE]\n\n' });
    }
    if (url.pathname === '/api/hub/stop') { stops.push(route.request().postDataJSON()); return route.fulfill({ json: { ok: true, stoppedCount: 1 } }); }
    return route.fulfill({ json: { ok: true, found: true, fileName: 'first.jsonl', messages: [{ index: 0, name: 'Fixture', is_user: false, mes: 'Saved answer' }],
      totalMessages: 1, startIndex: 0, endIndex: 1, chatMetadata: {}, hasMoreOlder: false, hasMoreNewer: false } });
  });
  await page.goto('/?fixture=plugin-sandbox');
  await expect(page.getByLabel('Workspace file')).toHaveText('first.jsonl');
  await expect(page.getByLabel('Workspace loading')).toHaveText('false');
  await page.getByRole('button', { name: 'Generate workspace reply', exact: true }).click();
  await expect.poll(() => starts).toBe(1);
  try {
    expect((await initialize(page, `export async function activate(api) {
      const snapshot = await api.context.getSelectedChat();
      const stopped = await api.commands.stopSelectedChatGeneration({target:{cardId:snapshot.chat.cardId,chatFile:snapshot.chat.chatFile},selectionRevision:snapshot.selectionRevision});
      if(!stopped.stopRequested)throw new Error('Stop not admitted');
    }`, { realOwner: true })).state).toBe('active');
    await expect.poll(() => stops.length).toBe(1);
    expect(stops[0].requestId).toMatch(/^gen_/);
    await expect(page.getByLabel('Workspace generating')).toHaveText('true');
    finish();
    await expect(page.getByLabel('Workspace generating')).toHaveText('false');
    await expect(page.getByLabel('Workspace messages')).toContainText('Saved isolated partial reply');
    await page.evaluate(() => globalThis.__isolatedFixture.host.shutdown());
  } finally { finish(); }
});
