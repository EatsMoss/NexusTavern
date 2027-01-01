import assert from 'node:assert/strict';
import test from 'node:test';
import { validatePluginSelectedMessage, assertPluginMessageActionCurrent,
  PLUGIN_MESSAGE_ACTION_MAX_TEXT_BYTES } from '../src/core/plugins/messageActionContracts.js';

const message = () => ({ id: 'message-a', role: 'assistant', text: 'Selected text', variantId: 'variant-a', revision: 3 });

test('selected message boundary returns only detached allowed fields', () => {
  const source = message();
  const projected = validatePluginSelectedMessage(source);
  assert.deepEqual(projected, source);
  assert.notEqual(projected, source);
  projected.text = 'Changed';
  assert.equal(source.text, 'Selected text');
});

test('selected message rejects history, secrets, accessors and untrusted prototypes without executing them', () => {
  for (const key of ['history', 'attachments', 'reasoning', 'headers', 'pluginId']) {
    assert.throws(() => validatePluginSelectedMessage({ ...message(), [key]: 'private-canary' }), { code: 'PLUGIN_MESSAGE_ACTION_INVALID' });
  }
  let reads = 0;
  const accessor = message();
  Object.defineProperty(accessor, 'text', { enumerable: true, get() { reads += 1; return 'secret'; } });
  assert.throws(() => validatePluginSelectedMessage(accessor), { code: 'PLUGIN_MESSAGE_ACTION_INVALID' });
  assert.equal(reads, 0);
  assert.throws(() => validatePluginSelectedMessage(Object.create(message())), { code: 'PLUGIN_MESSAGE_ACTION_INVALID' });
});

test('selected message validates owner identity, role, revision and UTF-8 budget', () => {
  for (const patch of [{ id: '' }, { variantId: 'bad\n' }, { role: 'tool' }, { revision: -1 },
    { revision: 1.5 }, { text: null }, { id: 42 }]) {
    assert.throws(() => validatePluginSelectedMessage({ ...message(), ...patch }), { code: 'PLUGIN_MESSAGE_ACTION_INVALID' });
  }
  assert.equal(validatePluginSelectedMessage({ ...message(), text: 'a'.repeat(PLUGIN_MESSAGE_ACTION_MAX_TEXT_BYTES) }).text.length,
    PLUGIN_MESSAGE_ACTION_MAX_TEXT_BYTES);
  assert.throws(() => validatePluginSelectedMessage({ ...message(), text: 'я'.repeat(PLUGIN_MESSAGE_ACTION_MAX_TEXT_BYTES) }),
    { code: 'PLUGIN_MESSAGE_ACTION_LIMIT' });
});

test('late result is rejected after edit, variant switch, replacement or revision change', () => {
  const selected = message();
  assert.doesNotThrow(() => assertPluginMessageActionCurrent(selected, { ...selected }));
  for (const patch of [{ text: 'Edited' }, { id: 'message-b' }, { variantId: 'variant-b' }, { revision: 4 }, { role: 'user' }]) {
    assert.throws(() => assertPluginMessageActionCurrent(selected, { ...selected, ...patch }), { code: 'PLUGIN_MESSAGE_ACTION_STALE' });
  }
  assert.equal(selected.text, 'Selected text');
});

test('diagnostics never interpolate selected text or unknown properties', () => {
  try { validatePluginSelectedMessage({ ...message(), text: 'private-canary', secret: 'private-canary' }); }
  catch (error) {
    assert.equal(error.code, 'PLUGIN_MESSAGE_ACTION_INVALID');
    assert.doesNotMatch(error.message, /private-canary|secret/);
    return;
  }
  assert.fail('Expected a rejected message');
});