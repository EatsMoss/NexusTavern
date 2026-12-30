import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('Prompts page composes the prompt editor without a diagnostic preview section', async () => {
  const [page, inspector] = await Promise.all([
    readFile(new URL('../src/app/AppShell/PromptsTomeContent.jsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/ui/organisms/PresetVaultInspector/PresetVaultInspector.jsx', import.meta.url), 'utf8'),
  ]);
  assert.doesNotMatch(page, /usePromptPreview|PromptTracePanel|promptPreviewSlot/);
  assert.doesNotMatch(inspector, /promptPreviewSlot/);
  assert.match(page, /<LazyPresetVaultInspector/);
  assert.match(inspector, /<PromptManager/);
});