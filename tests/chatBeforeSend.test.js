import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Execute the real composer command body with explicit owner/API ports, like chatIntroGeneration.
const source = readFileSync(new URL('../src/features/chat/useChatComposerActions.js', import.meta.url), 'utf8');
const commands = source.slice(source.indexOf('  const send ='), source.indexOf('  return {\n    handleGenerateSwipe'));
function setup({ activeFile = 'chat.jsonl', intercept = async (value) => ({ text: value.text, cancel: false }), upload, append } = {}) {
  const calls = []; const selectedCardId = 'Card.png';
  const loadedSessionRef = { current: { cardId: selectedCardId, chatFile: activeFile } };
  const selectedCardIdRef = { current: selectedCardId };
  const sessionState = { chatWindowSeqRef: { current: 1 }, cardLoadSeqRef: { current: 1 } };
  const dependencies = {
    sendingRef: { current: false }, isGenerating: false, isSwitchingCharacter: false, loadingChat: false,
    setActiveCheckpointId: () => calls.push(['checkpoint']), selectedCardId, selectedCardIdRef, sessionState,
    beforeSend: async (input) => { calls.push(['intercept', input]); return intercept(input); },
    isDemoCardId: () => false, activeChatFile: activeFile, loadedSessionRef, activeIntroIdx: 0,
    createNewChat: async () => { calls.push(['create']); return { fileName: 'new.jsonl', messages: [] }; },
    setActiveChatFile() {}, setCommittedChatCardId() {}, recordSessionPointer() {}, setMessages() {},
    mapServerMsgToUi: (message) => message, setChatMetaStats() {}, sessionPersonaHintRef: { current: null },
    personaName: 'User', activePersonaAvatar: '', messages: [{ index: 0, isUser: false }, { index: 1, isUser: false }],
    readFileAsBase64: async () => 'data:image/png;base64,eA==',
    uploadChatAttachments: async (...args) => { calls.push(['upload', ...args]); return upload ? upload(...args) : { attachments: [] }; },
    appendMessageToChat: async (...args) => { calls.push(['append', ...args]); if (append) await append(); return { message: { index: 2 }, totalMessages: 3 }; },
    revokeAttachmentDraft: (value) => calls.push(['revoke', value]), patchCardChatSummary() {}, scrollToChatBottom() {},
    getCustomizationRuntimeSnapshot: () => ({ chatAndAi: {} }), setGenerationError: (error) => calls.push(['error', error]),
    runChatGenerationStream: async (value) => calls.push(['generate', value]),
  };
  const send = new Function(...Object.keys(dependencies), `${commands}\nreturn handleSend;`)(...Object.values(dependencies));
  return { send, calls, selectedCardIdRef, loadedSessionRef, sessionState };
}

test('composer intercepts before upload/save and passes only attachment metadata', async () => {
  const fixture = setup({ intercept: async () => ({ text: 'modified', cancel: false }) });
  const attachment = { name: 'image.png', mimeType: 'image/png', size: 2, file: { private: true } };
  assert.deepEqual(await fixture.send({ text: 'original', attachments: [attachment] }), { ok: true });
  assert.deepEqual(fixture.calls[0], ['intercept', { text: 'original', mode: 'reply',
    attachments: [{ name: 'image.png', type: 'image/png', size: 2 }] }]);
  const steps = fixture.calls.map(([operation]) => operation);
  assert.ok(steps.indexOf('intercept') < steps.indexOf('upload'));
  assert.ok(steps.indexOf('upload') < steps.indexOf('append'));
  assert.equal(fixture.calls.find(([operation]) => operation === 'append')[3].mes, 'modified');
});

for (const clearComposer of [false, true]) test(`composer cancellation preserves/clears draft and attachments: ${clearComposer}`, async () => {
  const fixture = setup({ intercept: async () => ({ cancel: true, clearComposer }) });
  const result = await fixture.send({ text: '/roll', attachments: [{ name: 'image.png', mimeType: 'image/png', size: 2 }] });
  assert.deepEqual(result, { ok: false, cancelled: true, restoreDraft: !clearComposer });
  assert.deepEqual(fixture.calls.map(([operation]) => operation), clearComposer ? ['intercept', 'revoke'] : ['intercept']);
});

test('composer new-chat cancellation never creates a file, saves or generates', async () => {
  const fixture = setup({ activeFile: '', intercept: async () => ({ cancel: true }) });
  assert.equal((await fixture.send({ text: '/local' })).restoreDraft, true);
  assert.deepEqual(fixture.calls.map(([operation]) => operation), ['intercept']);
  assert.equal(fixture.loadedSessionRef.current.chatFile, '');
});

test('an empty send in an unsaved chat never creates a file or starts generation', async () => {
  const fixture = setup({ activeFile: '' });
  assert.deepEqual(await fixture.send({ text: '  ' }), { ok: false, restoreDraft: true });
  assert.deepEqual(fixture.calls, []);
});

test('first send in an unsaved chat runs the interceptor once before creating and saving', async () => {
  const fixture = setup({ activeFile: '' });
  assert.deepEqual(await fixture.send({ text: 'Hello' }), { ok: true });
  const operations = fixture.calls.map(([operation]) => operation);
  assert.equal(operations.filter((operation) => operation === 'intercept').length, 1);
  assert.ok(operations.indexOf('intercept') < operations.indexOf('create'));
  assert.ok(operations.indexOf('create') < operations.indexOf('append'));
});

test('composer empty continuation can be transformed into a reply message', async () => {
  const fixture = setup({ intercept: async (input) => { assert.equal(input.mode, 'continue'); return { text: 'new input' }; } });
  await fixture.send({ text: '' });
  assert.equal(fixture.calls.find(([operation]) => operation === 'append')[3].mes, 'new input');
  assert.equal(fixture.calls.find(([operation]) => operation === 'generate')[1].mode, 'reply');
});

test('composer rejects overlapping send, releases admission and never saves a late selected-chat result', async () => {
  let resolve; const pending = new Promise((done) => { resolve = done; });
  const fixture = setup({ intercept: () => pending });
  const first = fixture.send({ text: 'first' });
  assert.deepEqual(await fixture.send({ text: 'second' }), { ok: false, restoreDraft: true });
  fixture.sessionState.chatWindowSeqRef.current++;
  resolve({ text: 'stale' });
  assert.deepEqual(await first, { ok: false, restoreDraft: true });
  assert.equal(fixture.calls.some(([operation]) => ['append', 'generate'].includes(operation)), false);
  assert.deepEqual(await fixture.send({ text: 'third' }), { ok: true });
});

test('composer refuses persistence when the owner changes during attachment upload', async () => {
  const fixture = setup({ upload: async () => { fixture.selectedCardIdRef.current = 'Other.png'; return { attachments: [] }; } });
  const result = await fixture.send({ text: 'hello', attachments: [{ name: 'x.png', mimeType: 'image/png', size: 1 }] });
  assert.deepEqual(result, { ok: false, restoreDraft: true });
  assert.equal(fixture.calls.some(([operation]) => ['append', 'generate'].includes(operation)), false);
});

test('composer does not generate or restore a duplicate draft after a successful append in a departed chat', async () => {
  const fixture = setup({ append: () => { fixture.selectedCardIdRef.current = 'Other.png'; } });
  assert.deepEqual(await fixture.send({ text: 'saved' }), { ok: false, restoreDraft: false });
  assert.equal(fixture.calls.filter(([operation]) => operation === 'append').length, 1);
  assert.equal(fixture.calls.some(([operation]) => operation === 'generate'), false);
});

test('composer passes one-shot turn only to generation, never the saved message, and releases it', async () => {
  let released = 0;
  const injectionTurn = { requestId: 'gen_send', ids: ['permit'], assertCurrent() {}, async release() { released++; } };
  const f = setup({ intercept: async () => ({ text: 'hello', injectionTurn }) });
  assert.deepEqual(await f.send({ text: 'hello' }), { ok: true });
  assert.equal(f.calls.find(([op]) => op === 'generate')[1].injectionTurn, injectionTurn);
  assert.equal(JSON.stringify(f.calls.find(([op]) => op === 'append')).includes('permit'), false);
  assert.equal(released, 1);
});

test('composer discards one-shot turn after upload failure and rejects revoked turn before append', async () => {
  for (const revoked of [false, true]) {
    let released = 0; let invalid = false;
    const injectionTurn = { assertCurrent() { if (invalid) throw new Error('revoked'); }, async release() { released++; } };
    const f = setup({ intercept: async () => ({ text: 'hello', injectionTurn }), upload: async () => {
      if (!revoked) throw new Error('upload failed'); invalid = true; return { attachments: [] };
    } });
    assert.equal((await f.send({ text: 'hello', attachments: [{ name: 'x', mimeType: 'image/png', size: 1 }] })).ok, false);
    assert.equal(f.calls.some(([op]) => ['append', 'generate'].includes(op)), false);
    assert.equal(released, 1);
  }
});