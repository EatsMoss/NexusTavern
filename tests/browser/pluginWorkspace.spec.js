import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (error) => { throw error; });
  await page.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
});

const message = (index, mes = `Private line ${index}`) => ({ index, name: 'Fixture', is_user: false, mes, swipe_count: 2 });
const windowData = (fileName, messages, patch = {}) => ({ ok: true, found: true, fileName, messages,
  totalMessages: messages.length, startIndex: messages[0]?.index || 0, endIndex: (messages.at(-1)?.index || 0) + 1,
  chatMetadata: {}, hasMoreOlder: false, hasMoreNewer: false, ...patch });

async function setup(page, respond = (route, url) => route.fulfill({ json:
  windowData(url.searchParams.get('file') || 'first.jsonl', [message(0)]) }),
chats = [{ fileName: 'first.jsonl', messageCount: 1 }, { fileName: 'second.jsonl', messageCount: 1 }]) {
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith('/api/')) return route.continue();
    if (url.pathname === '/api/characters/Fixture.json') return route.fulfill({ json: { ok: true,
      card: { avatar: 'Fixture.json', name: 'Fixture', first_mes: 'Private greeting' } } });
    if (url.pathname === '/api/chats/Fixture.json') return route.fulfill({ json: { ok: true,
      chats, totalChats: chats.length } });
    return respond(route, url);
  });
  await page.goto('/?fixture=plugin-chat');
  await expect(page.getByLabel('Workspace file')).toHaveText(chats.length ? 'first.jsonl' : '');
  await expect(page.getByLabel('Workspace loading')).toHaveText('false');
}

async function read(page) {
  await page.getByRole('button', { name: 'Read workspace plugin context', exact: true }).click();
  await expect(page.getByLabel('Plugin context pending')).toHaveText('false');
  return JSON.parse(await page.getByLabel('Plugin context result').textContent());
}
const grant = (page) => page.getByRole('button', { name: 'Grant workspace plugin', exact: true }).click();
const pause = async (page) => {
  await page.getByRole('button', { name: 'Pause workspace plugin read', exact: true }).click();
  await expect(page.getByLabel('Plugin context pending')).toHaveText('true');
};
const release = (page) => page.getByRole('button', { name: 'Release workspace plugin read', exact: true }).click();
const subscribe = (page) => page.getByRole('button', { name: 'Subscribe workspace plugin context', exact: true }).click();
const notifications = async (page) => Number(await page.getByLabel('Plugin context notifications').textContent());

test('workspace invalidations require read permission and stop immediately on revoke or unsubscribe', async ({ page }) => {
  await setup(page); await subscribe(page);
  await expect(page.getByLabel('Plugin context result')).toContainText('PLUGIN_PERMISSION_DENIED');
  expect(await notifications(page)).toBe(0);
  await grant(page); await subscribe(page);
  await page.getByRole('button', { name: 'Select second workspace chat', exact: true }).click();
  await expect(page.getByLabel('Workspace file')).toHaveText('second.jsonl');
  await expect.poll(() => notifications(page)).toBeGreaterThan(0);
  expect((await read(page)).chat.chatFile).toBe('second.jsonl');
  await page.getByRole('button', { name: 'Revoke workspace plugin', exact: true }).click();
  const revoked = await notifications(page);
  await page.getByRole('button', { name: 'Select first workspace chat', exact: true }).click();
  await expect(page.getByLabel('Workspace file')).toHaveText('first.jsonl');
  expect(await notifications(page)).toBe(revoked);
  await grant(page);
  await page.getByRole('button', { name: 'Select second workspace chat', exact: true }).click();
  await expect(page.getByLabel('Workspace file')).toHaveText('second.jsonl');
  expect(await notifications(page)).toBe(revoked);
  await subscribe(page);
  await page.getByRole('button', { name: 'Clear workspace selection', exact: true }).click();
  await expect.poll(() => notifications(page)).toBeGreaterThan(revoked);
  expect((await read(page)).chat).toBeNull();
  await page.getByRole('button', { name: 'Unsubscribe workspace plugin context', exact: true }).click();
  const stopped = await notifications(page);
  await page.getByRole('button', { name: 'Restore workspace character', exact: true }).click();
  await expect(page.getByLabel('Workspace file')).toHaveText('first.jsonl');
  expect(await notifications(page)).toBe(stopped);
});

test('workspace invalidations do not duplicate after disable and explicit reactivation', async ({ page }) => {
  await setup(page); await grant(page); await subscribe(page);
  await page.getByRole('button', { name: 'Disable workspace plugin', exact: true }).click();
  await expect(page.getByLabel('Plugin lifecycle result')).toContainText('disabled');
  await page.getByRole('button', { name: 'Select second workspace chat', exact: true }).click();
  await expect(page.getByLabel('Workspace file')).toHaveText('second.jsonl');
  expect(await notifications(page)).toBe(0);
  await page.getByRole('button', { name: 'Enable workspace plugin', exact: true }).click();
  await expect(page.getByLabel('Plugin lifecycle result')).toContainText('active');
  await subscribe(page); await subscribe(page);
  await page.getByRole('button', { name: 'Select demo workspace character', exact: true }).click();
  await expect.poll(() => notifications(page)).toBe(1);
  await page.getByRole('button', { name: 'Restore workspace character', exact: true }).click();
  await expect.poll(() => notifications(page)).toBe(2);
  expect((await read(page)).chat.chatFile).toBe('second.jsonl');
});

test('real workspace read port denies by default and projects no private messages', async ({ page }) => {
  await setup(page);
  expect((await read(page)).code).toBe('PLUGIN_PERMISSION_DENIED');
  await grant(page);
  const context = await read(page);
  expect(context).toEqual({ selectionRevision: expect.any(Number),
    chat: { cardId: 'Fixture.json', chatFile: 'first.jsonl', loading: false, isGenerating: false } });
  expect(JSON.stringify(context)).not.toMatch(/Private|messages|prompt|controller|secrets/);
  await page.getByRole('button', { name: 'Clear workspace selection', exact: true }).click();
  expect(await read(page)).toEqual({ selectionRevision: expect.any(Number), chat: null });
});

test('composed host stops a pending workspace read, cleans its adapter and reactivates without changing the chat', async ({ page }) => {
  await setup(page); await grant(page);
  const initial = await read(page);
  const lifecycle = async () => JSON.parse(await page.getByLabel('Plugin lifecycle result').textContent());
  const first = await lifecycle();
  expect(first).toMatchObject({ state: 'active', activations: 1, disposed: 0 });
  await pause(page);
  await page.getByRole('button', { name: 'Disable workspace plugin', exact: true }).click();
  await expect(page.getByLabel('Plugin context result')).toContainText('PLUGIN_ACCESS_INSTANCE_INVALID');
  await expect.poll(async () => (await lifecycle()).state).toBe('disabled');
  expect(await lifecycle()).toMatchObject({ activations: 1, disposed: 1, instanceId: null });
  await release(page);
  expect((await read(page)).code).toBe('PLUGIN_ACCESS_INSTANCE_INVALID');
  await page.getByRole('button', { name: 'Enable workspace plugin', exact: true }).click();
  await expect.poll(async () => (await lifecycle()).state).toBe('active');
  const second = await lifecycle();
  expect(second).toMatchObject({ activations: 2, disposed: 1 });
  expect(second.instanceId).not.toBe(first.instanceId);
  expect(await read(page)).toEqual(initial);
  await page.getByRole('button', { name: 'Enable workspace plugin', exact: true }).click();
  expect((await lifecycle()).activations).toBe(2);
  await expect(page.getByLabel('Workspace file')).toHaveText('first.jsonl');
  await expect(page.getByLabel('Workspace messages')).toContainText('Private line 0');
});

test('greeting-only workspace has no selected native chat and leaks no greeting', async ({ page }) => {
  await setup(page, undefined, []);
  await expect(page.getByLabel('Workspace messages')).toContainText('Private greeting');
  await grant(page);
  expect(await read(page)).toEqual({ selectionRevision: expect.any(Number), chat: null });
});

test('real workspace A to B to A commits reject an older plugin read', async ({ page }) => {
  await setup(page); await grant(page);
  const initial = await read(page);
  await pause(page);
  await page.getByRole('button', { name: 'Select second workspace chat', exact: true }).click();
  await expect(page.getByLabel('Workspace file')).toHaveText('second.jsonl');
  await page.getByRole('button', { name: 'Select first workspace chat', exact: true }).click();
  await expect(page.getByLabel('Workspace file')).toHaveText('first.jsonl');
  await release(page);
  await expect(page.getByLabel('Plugin context result')).toContainText('PLUGIN_CONTEXT_STALE');
  const fresh = await read(page);
  expect(fresh.chat.chatFile).toBe('first.jsonl');
  expect(fresh.selectionRevision).toBeGreaterThan(initial.selectionRevision);
});

test('load admission invalidates context before the new workspace chat commits', async ({ page }) => {
  let finish;
  const wait = new Promise((resolve) => { finish = resolve; });
  await setup(page, async (route, url) => {
    const file = url.searchParams.get('file') || 'first.jsonl';
    if (file === 'second.jsonl') await wait;
    return route.fulfill({ json: windowData(file, [message(0)]) });
  });
  await grant(page); await pause(page);
  await page.getByRole('button', { name: 'Select second workspace chat', exact: true }).click();
  await expect(page.getByLabel('Workspace loading')).toHaveText('true');
  await release(page);
  await expect(page.getByLabel('Plugin context result')).toContainText('PLUGIN_CONTEXT_STALE');
  expect((await read(page)).chat).toEqual({ cardId: 'Fixture.json', chatFile: 'first.jsonl', loading: true, isGenerating: false });
  finish();
  await expect(page.getByLabel('Workspace file')).toHaveText('second.jsonl');
  expect((await read(page)).chat.loading).toBe(false);
});

test('workspace reset and plugin revocation cannot deliver an old read', async ({ page }) => {
  await setup(page); await grant(page); await pause(page);
  await page.getByRole('button', { name: 'Revoke workspace plugin', exact: true }).click();
  await expect(page.getByLabel('Plugin context result')).toContainText('PLUGIN_PERMISSION_REVOKED');
  await release(page); await grant(page); await pause(page);
  await page.getByRole('button', { name: 'Reset workspace chat session', exact: true }).click();
  await release(page);
  await expect(page.getByLabel('Plugin context result')).toContainText('PLUGIN_CONTEXT_STALE');
  expect((await read(page)).chat).toBeNull();
});

test('character switches cannot expose the previously committed chat and demo round trips invalidate reads', async ({ page }) => {
  await setup(page); await grant(page);
  await pause(page);
  await page.getByRole('button', { name: 'Select demo workspace character', exact: true }).click();
  await page.getByRole('button', { name: 'Restore workspace character', exact: true }).click();
  await release(page);
  await expect(page.getByLabel('Plugin context result')).toContainText('PLUGIN_CONTEXT_STALE');
  expect((await read(page)).chat.chatFile).toBe('first.jsonl');
  await page.getByRole('button', { name: 'Select other workspace character', exact: true }).click();
  expect((await read(page)).chat).toBeNull();
  await page.getByRole('button', { name: 'Select demo workspace character', exact: true }).click();
  expect((await read(page)).chat).toBeNull();
});

test('unmounted chat context hook refuses retained host ports and strict effects do not close a mounted owner', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { React, createRoot } = await import('/tests/browser/reactRuntime.js');
    const { useChatContextPort } = await import('/src/features/chat/useChatContextPort.js');
    const element = globalThis.document.createElement('div'); globalThis.document.body.append(element);
    const root = createRoot(element);
    let port;
    let ready;
    const mounted = new Promise((resolve) => { ready = resolve; });
    const sessionState = { loadedSessionRef: { current: { cardId: 'Fixture.json', chatFile: 'first.jsonl' } },
      chatWindowSeqRef: { current: 1 }, cardLoadSeqRef: { current: 1 }, loadingChat: false, loadingCardAndChats: false };
    function Owner() {
      port = useChatContextPort({ sessionState, generation: { isGenerating: false },
        selectedCardIdRef: React.useRef('Fixture.json'), hasActiveCharacter: true });
      React.useEffect(() => { ready(); }, []);
      return null;
    }
    root.render(React.createElement(React.StrictMode, null, React.createElement(Owner)));
    await mounted;
    const selection = port.getSelection();
    let closed = 0;
    let notifications = 0;
    port.subscribe(() => { notifications += 1; }, () => { closed += 1; });
    root.unmount(); element.remove();
    const errors = [];
    for (const call of [() => port.getSelection(), () => port.readStatus({ selection, signal: new AbortController().signal })]) {
      try { call(); } catch (error) { errors.push(error.code); }
    }
    return { selection, errors, closed, notifications };
  });
  expect(result.selection).toEqual({ revision: expect.any(Number), cardId: 'Fixture.json', chatFile: 'first.jsonl' });
  expect(result.errors).toEqual(['PLUGIN_CONTEXT_INVALID', 'PLUGIN_CONTEXT_INVALID']);
  expect(result.closed).toBe(1);
  expect(result.notifications).toBe(0);
});

test('pagination preserves the selection epoch while message edits stay private', async ({ page }) => {
  await setup(page, (route, url) => {
    if (route.request().method() === 'PATCH') return route.fulfill({ json: { ok: true, message: message(7, 'Edited answer') } });
    if (url.pathname.endsWith('/swipe')) return route.fulfill({ json: { ok: true, message: { ...message(7, 'Swiped answer'), swipe_id: 1 } } });
    if (url.searchParams.has('beforeIndex')) return route.fulfill({ json: windowData('first.jsonl', [message(0)], { totalMessages: 8, endIndex: 1 }) });
    return route.fulfill({ json: windowData('first.jsonl', [message(7)], { totalMessages: 8, hasMoreOlder: true }) });
  });
  await grant(page);
  await subscribe(page);
  const initial = await read(page);
  await pause(page);
  await page.getByRole('button', { name: 'Prepend workspace history', exact: true }).click();
  await expect(page.getByLabel('Workspace messages')).toContainText('Private line 0');
  expect(await notifications(page)).toBe(0);
  await release(page);
  await expect(page.getByLabel('Plugin context pending')).toHaveText('false');
  expect(JSON.parse(await page.getByLabel('Plugin context result').textContent())).toEqual(initial);
  await page.getByRole('button', { name: 'Edit workspace answer', exact: true }).click();
  await expect(page.getByLabel('Workspace messages')).toContainText('Edited answer');
  await page.getByRole('button', { name: 'Swipe workspace answer', exact: true }).click();
  await expect(page.getByLabel('Workspace messages')).toContainText('Swiped answer');
  expect((await read(page)).chat).toEqual(initial.chat);
});

test('plugin generation status follows the real stream and Stop persistence acknowledgement', async ({ page }) => {
  let finish;
  let started = false;
  let stopped = false;
  const wait = new Promise((resolve) => { finish = resolve; });
  await setup(page, async (route, url) => {
    if (url.pathname === '/api/hub/generate') {
      started = true; await wait;
      return route.fulfill({ contentType: 'text/event-stream', body:
        'data: {"type":"done","stopped":true,"message":{"index":1,"name":"Fixture","mes":"Saved partial reply"}}\n\ndata: [DONE]\n\n' });
    }
    if (url.pathname === '/api/hub/stop') { stopped = true; return route.fulfill({ json: { ok: true } }); }
    return route.fulfill({ json: windowData('first.jsonl', [message(0)]) });
  });
  await grant(page);
  await subscribe(page);
  const initial = await read(page);
  await page.getByRole('button', { name: 'Generate workspace reply', exact: true }).click();
  await expect.poll(() => started).toBe(true);
  await expect.poll(() => notifications(page)).toBeGreaterThan(0);
  const generatingNotifications = await notifications(page);
  expect((await read(page)).chat.isGenerating).toBe(true);
  await page.getByRole('button', { name: 'Stop workspace generation', exact: true }).click();
  await expect.poll(() => stopped).toBe(true);
  expect((await read(page)).chat.isGenerating).toBe(true);
  finish();
  await expect(page.getByLabel('Workspace generating')).toHaveText('false');
  await expect.poll(() => notifications(page)).toBeGreaterThan(generatingNotifications);
  await expect(page.getByLabel('Workspace messages')).toContainText('Saved partial reply');
  expect(await read(page)).toEqual(initial);
});
