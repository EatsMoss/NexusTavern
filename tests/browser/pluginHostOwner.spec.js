import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (error) => { throw error; });
  await page.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  await page.goto('/');
});

test('app hook is inert in render, survives StrictMode and keeps one host across real chat-port commits', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { React, createRoot } = await import('/tests/browser/reactRuntime.js');
    const { useChatContextPort } = await import('/src/features/chat/useChatContextPort.js');
    const { usePluginHost } = await import('/src/app/AppShell/usePluginHost.js');
    const waitFor = async (predicate) => {
      for (let count = 0; count < 200; count += 1) {
        if (predicate()) return;
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      throw new Error('Owner did not settle.');
    };
    const element = globalThis.document.createElement('div'); globalThis.document.body.append(element);
    const root = createRoot(element);
    let owner; let setGenerating; let setTick;
    const renders = [];
    const sessionState = { loadedSessionRef: { current: { cardId: 'Fixture.json', chatFile: 'first.jsonl' } },
      chatWindowSeqRef: { current: 1 }, cardLoadSeqRef: { current: 1 }, loadingChat: false, loadingCardAndChats: false };
    function Owner() {
      const [isGenerating, changeGenerating] = React.useState(false);
      const [tick, changeTick] = React.useState(0);
      setGenerating = changeGenerating; setTick = changeTick;
      const port = useChatContextPort({ sessionState, generation: { isGenerating },
        selectedCardIdRef: React.useRef('Fixture.json'), hasActiveCharacter: true });
      owner = usePluginHost(port);
      renders.push(owner.getHost());
      return React.createElement('output', null, String(tick));
    }
    root.render(React.createElement(React.StrictMode, null, React.createElement(Owner)));
    try {
      await waitFor(() => owner?.getHost());
      const host = owner.getHost();
      const initialEmpty = host.list().length === 0;
      const renderInert = renders.slice(0, 2).every((value) => value === null);
      let callbacks = 0; let disposed = 0; let context; let snapshot;
      host.register({ manifestVersion: 1, id: 'fixture.hook', name: 'Hook', version: '1.0.0',
        api: { major: 1, minMinor: 0 }, entry: { client: 'index.js' }, permissions: { required: ['context.chat.read'] } },
      { activate(value) {
        context = value;
        value.events.subscribeSelectedChat(async () => { callbacks += 1; snapshot = await value.context.getSelectedChat(); });
        value.onDispose(() => { disposed += 1; });
      } });
      host.setGrants('fixture.hook', ['context.chat.read']); await host.enable('fixture.hook');
      setTick(1); await waitFor(() => element.textContent === '1');
      await new Promise((resolve) => setTimeout(resolve, 20));
      const unrelatedCallbacks = callbacks;
      setGenerating(true); await waitFor(() => snapshot?.chat?.isGenerating === true);
      setGenerating(false); await waitFor(() => snapshot?.chat?.isGenerating === false);
      const stableHost = owner.getHost() === host;
      root.unmount();
      const closedImmediately = host.closed && context.signal.aborted && owner.getHost() === null;
      await host.shutdown(); await waitFor(() => owner.getStatus().state === 'idle');
      const oldCode = await context.context.getSelectedChat().then(() => 'unexpected', (error) => error.code);
      return { initialEmpty, renderInert, unrelatedCallbacks, callbacks, stableHost, closedImmediately, disposed, oldCode, snapshot };
    } finally { root.unmount(); element.remove(); }
  });
  expect(result).toEqual({ initialEmpty: true, renderInert: true, unrelatedCallbacks: 0, callbacks: 2,
    stableHost: true, closedImmediately: true, disposed: 1, oldCode: 'PLUGIN_ACCESS_CLOSED',
    snapshot: { selectionRevision: expect.any(Number),
      chat: { cardId: 'Fixture.json', chatFile: 'first.jsonl', loading: false, isGenerating: false } } });
});

test('app hook port replacement closes access before draining and never overlaps trusted instances', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { React, createRoot } = await import('/tests/browser/reactRuntime.js');
    const { usePluginHost } = await import('/src/app/AppShell/usePluginHost.js');
    const waitFor = async (predicate) => {
      for (let count = 0; count < 200; count += 1) {
        if (predicate()) return;
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      throw new Error('Owner did not settle.');
    };
    const element = globalThis.document.createElement('div'); globalThis.document.body.append(element);
    const root = createRoot(element);
    let owner; let context; let release; let admitted = false; let listeners = 0; let callbacks = 0; let disposed = 0;
    const disposal = new Promise((resolve) => { release = resolve; });
    let releaseStatus;
    const status = new Promise((resolve) => { releaseStatus = resolve; });
    const first = { getSelection: () => ({ revision: 1, cardId: 'Fixture.json', chatFile: 'first.jsonl' }),
      readStatus() { admitted = true; return status; },
      subscribe() { listeners += 1; return () => { listeners -= 1; }; } };
    const second = { getSelection: () => ({ revision: 2, cardId: null, chatFile: null }),
      readStatus: () => ({ loading: false, isGenerating: false }) };
    function Owner({ port }) { owner = usePluginHost(port); return React.createElement('output', null, 'Normal workspace'); }
    root.render(React.createElement(Owner, { port: first }));
    try {
      await waitFor(() => owner?.getHost());
      const old = owner.getHost();
      old.register({ manifestVersion: 1, id: 'fixture.hook', name: 'Hook', version: '1.0.0',
        api: { major: 1, minMinor: 0 }, entry: { client: 'index.js' }, permissions: { required: ['context.chat.read'] } },
      { activate(value) {
        context = value;
        value.events.subscribeSelectedChat(() => { callbacks += 1; });
        value.onDispose(async () => { await disposal; disposed += 1; });
      } });
      old.setGrants('fixture.hook', ['context.chat.read']); await old.enable('fixture.hook');
      const pending = context.context.getSelectedChat().then(() => 'unexpected', (error) => error.code);
      await waitFor(() => admitted);
      root.render(React.createElement(Owner, { port: second }));
      await waitFor(() => old.closed);
      const beforeDrain = { absent: owner.getHost() === null, state: owner.getStatus().state,
        aborted: context.signal.aborted, listeners, normalUi: element.textContent };
      const readCode = await pending;
      releaseStatus({ loading: false, isGenerating: false });
      release(); await old.shutdown(); await waitFor(() => owner.getHost());
      const next = owner.getHost();
      const replaced = next !== old && next.list().length === 0;
      next.register({ manifestVersion: 1, id: 'fixture.hook', name: 'Hook', version: '1.0.0',
        api: { major: 1, minMinor: 0 }, entry: { client: 'index.js' }, permissions: { required: ['context.chat.read'] } },
      { activate() {} });
      const emptyGrants = next.getGrants('fixture.hook').length === 0;
      root.unmount(); await next.shutdown();
      return { beforeDrain, readCode, replaced, emptyGrants, callbacks, disposed };
    } finally { release(); releaseStatus({ loading: false, isGenerating: false }); root.unmount(); element.remove(); }
  });
  expect(result).toEqual({ beforeDrain: { absent: true, state: 'stopping', aborted: true, listeners: 0, normalUi: 'Normal workspace' },
    readCode: 'PLUGIN_ACCESS_CLOSED', replaced: true, emptyGrants: true, callbacks: 0, disposed: 1 });
});

test('app hook initialization failure stays local and does not retry automatically on rerender', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { React, createRoot } = await import('/tests/browser/reactRuntime.js');
    const { usePluginHost } = await import('/src/app/AppShell/usePluginHost.js');
    const element = globalThis.document.createElement('div'); globalThis.document.body.append(element);
    const root = createRoot(element);
    let owner; let commits = 0;
    function Owner({ port }) {
      owner = usePluginHost(port);
      React.useEffect(() => { commits += 1; });
      return React.createElement('output', null, 'Normal workspace');
    }
    const waitForCommit = async (count) => {
      for (let attempt = 0; attempt < 200 && commits < count; attempt += 1) await new Promise((resolve) => setTimeout(resolve, 5));
      if (commits < count) throw new Error('Owner did not commit.');
    };
    try {
      root.render(React.createElement(Owner, { port: {} })); await waitForCommit(1);
      const initial = owner.getStatus();
      root.render(React.createElement(Owner, { port: { getSelection() {}, readStatus() {} } })); await waitForCommit(2);
      return { initial, after: owner.getStatus(), absent: owner.getHost() === null, normalUi: element.textContent };
    } finally { root.unmount(); element.remove(); }
  });
  expect(result).toEqual({ initial: { state: 'blocked', reason: 'initialization' }, after: { state: 'blocked', reason: 'initialization' },
    absent: true, normalUi: 'Normal workspace' });
});

test('app hook quarantines failed trusted cleanup without replacing the host or breaking normal UI', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { React, createRoot } = await import('/tests/browser/reactRuntime.js');
    const { usePluginHost } = await import('/src/app/AppShell/usePluginHost.js');
    const element = globalThis.document.createElement('div'); globalThis.document.body.append(element);
    const root = createRoot(element);
    let owner; let commits = 0;
    const port = () => ({ getSelection: () => ({ revision: 1, cardId: null, chatFile: null }),
      readStatus: () => ({ loading: false, isGenerating: false }) });
    function Owner({ chatContext }) {
      owner = usePluginHost(chatContext);
      React.useEffect(() => { commits += 1; });
      return React.createElement('output', null, 'Normal workspace');
    }
    const waitFor = async (predicate) => {
      for (let count = 0; count < 200; count += 1) {
        if (predicate()) return;
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      throw new Error('Owner did not settle.');
    };
    root.render(React.createElement(Owner, { chatContext: port() }));
    try {
      await waitFor(() => owner?.getHost());
      const host = owner.getHost();
      host.register({ manifestVersion: 1, id: 'fixture.broken', name: 'Broken', version: '1.0.0',
        api: { major: 1, minMinor: 0 }, entry: { client: 'index.js' }, permissions: { required: [] } },
      { activate(value) { value.onDispose(() => Promise.reject(new Error('private-cleanup-canary'))); } });
      await host.enable('fixture.broken');
      root.render(React.createElement(Owner, { chatContext: port() }));
      await waitFor(() => owner.getStatus().state === 'blocked');
      const shutdown = await host.shutdown();
      root.render(React.createElement(Owner, { chatContext: port() })); await waitFor(() => commits === 3);
      return { status: owner.getStatus(), absent: owner.getHost() === null, graceful: shutdown.graceful,
        safe: !JSON.stringify(shutdown).includes('private-cleanup-canary'), normalUi: element.textContent };
    } finally { root.unmount(); element.remove(); }
  });
  expect(result).toEqual({ status: { state: 'blocked', reason: 'cleanup' }, absent: true, graceful: false,
    safe: true, normalUi: 'Normal workspace' });
});
