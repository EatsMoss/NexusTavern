import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeCustomizationConfig } from '../src/core/customization/customizationDefaults.js';
import { matchSettingsQuery } from '../src/features/customization/settingsNavigationMeta.js';

const source = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('generation error sound persists independently of completion sound', () => {
  assert.equal(normalizeCustomizationConfig({}).chatAndAi.playErrorSound, true);
  for (const playErrorSound of [false, true]) {
    for (const playCompletionSound of [false, true]) {
      const config = normalizeCustomizationConfig({ chatAndAi: { playErrorSound, playCompletionSound } });
      const restored = normalizeCustomizationConfig(JSON.parse(JSON.stringify(config)));
      assert.equal(restored.chatAndAi.playErrorSound, playErrorSound);
      assert.equal(restored.chatAndAi.playCompletionSound, playCompletionSound);
    }
  }
  assert.equal(normalizeCustomizationConfig({ chatAndAi: { playErrorSound: 'false' } }).chatAndAi.playErrorSound, true);
});

test('generation error sound plays once per attempt and never for an aborted attempt', () => {
  const streaming = source('../src/features/chat/useChatStreaming.js');
  const notifier = streaming.slice(streaming.indexOf('let errorSoundPlayed = false;'), streaming.indexOf('genAbortRef.current = abortCtrl;'));
  const createNotifier = new Function('abortCtrl', 'maybePlayGenerationErrorChime', 'getCustomizationRuntimeSnapshot', `
    ${notifier}
    return notifyGenerationError;
  `);
  let played = 0;
  const controller = new AbortController();
  const notify = createNotifier(controller, () => played++, () => ({ chatAndAi: {} }));
  notify();
  notify();
  assert.equal(played, 1);
  controller.abort();
  const abortedNotify = createNotifier(controller, () => played++, () => ({ chatAndAi: {} }));
  abortedNotify();
  assert.equal(played, 1);
  assert.match(streaming, /streamErrorMsg = evt.error[^;]*;\s*notifyGenerationError\(\)/);
  assert.match(streaming, /streamErrorMsg = err\?\.message[^;]*;\s*notifyGenerationError\(\)/);
  assert.match(streaming, /if \(!errorSoundPlayed && !streamErrorMsg\)/);
  assert.doesNotMatch(source('../src/ui/molecules/Toast/toastUtils.js'), /maybePlayGenerationErrorChime/);
});

test('error chime uses existing M3 settings and remains searchable separately', () => {
  const settings = source('../src/features/customization/sections/ChatAndAiSection.jsx');
  assert.match(settings, /show\('chat-error-chime'\)/);
  assert.match(settings, /<SettingsCard\s+title="Error Chime"/);
  assert.match(settings, /onToggle=\{\(playErrorSound\) => patchAi\(\{ playErrorSound \}\)\}/);
  assert.match(settings, /event\.stopPropagation\(\);\s*maybePlayGenerationErrorChime/);
  assert.deepEqual(Array.from(matchSettingsQuery('error chime').keys), ['chat-error-chime']);
});