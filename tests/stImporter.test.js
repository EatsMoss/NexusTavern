import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  listBackgroundImportFiles,
  collectPresetImportEntries,
} from '../server/services/stScanner.js';
import {
  PRESET_CATEGORIES,
  getPresetByName,
  importPresetsToCategory,
  deletePresetByName,
  invalidatePresetCaches,
} from '../server/services/presetStore.js';
import { listBackgroundFiles } from '../server/services/backgroundsStore.js';

test('stImporter helpers — backgrounds filtering, all-category presets scan & legacy OpenAI presets', async (t) => {
  await t.test('filters backgrounds to supported image formats and skips __transparent.png / hidden / video files', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-st-bg-scan-'));
    try {
      fs.writeFileSync(path.join(tmpDir, 'tavern.jpg'), Buffer.from([1, 2, 3, 4]));
      fs.writeFileSync(path.join(tmpDir, 'animated.gif'), Buffer.from([1, 2, 3, 4]));
      fs.writeFileSync(path.join(tmpDir, 'modern.avif'), Buffer.from([1, 2, 3, 4]));
      fs.writeFileSync(path.join(tmpDir, '__transparent.png'), Buffer.from([1, 2, 3, 4]));
      fs.writeFileSync(path.join(tmpDir, '.hidden.png'), Buffer.from([1, 2, 3, 4]));
      fs.writeFileSync(path.join(tmpDir, 'empty.png'), Buffer.alloc(0));
      fs.writeFileSync(path.join(tmpDir, 'loop.mp4'), Buffer.from([1, 2, 3, 4]));
      fs.writeFileSync(path.join(tmpDir, 'loop.webm'), Buffer.from([1, 2, 3, 4]));

      const files = listBackgroundImportFiles(tmpDir).sort();
      assert.deepEqual(files, ['animated.gif', 'modern.avif', 'tavern.jpg']);

      const storeList = listBackgroundFiles();
      assert.ok(Array.isArray(storeList));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  await t.test('collects presets across all 8 SillyTavern preset categories and deduplicates .json vs .settings', () => {
    const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-st-presets-scan-'));
    try {
      for (const cfg of Object.values(PRESET_CATEGORIES)) {
        fs.mkdirSync(path.join(profileDir, cfg.folder), { recursive: true });
      }
      fs.writeFileSync(path.join(profileDir, 'OpenAI Settings', 'Shared.json'), '{"temperature":1}');
      fs.writeFileSync(path.join(profileDir, 'OpenAI Settings', 'Shared.settings'), '{"temperature":0.5}');
      fs.writeFileSync(path.join(profileDir, 'OpenAI Settings', 'LegacyOnly.settings'), '{"temperature":0.8}');
      fs.writeFileSync(path.join(profileDir, 'TextGen Settings', 'Midnight.json'), '{"temp":0.7}');
      fs.writeFileSync(path.join(profileDir, 'KoboldAI Settings', 'Godlike.json'), '{"temp":0.7}');
      fs.writeFileSync(path.join(profileDir, 'NovelAI Settings', 'Clio.json'), '{"temperature":1.1}');
      fs.writeFileSync(path.join(profileDir, 'instruct', 'ChatML.json'), '{"name":"ChatML"}');
      fs.writeFileSync(path.join(profileDir, 'context', 'Default.json'), '{"name":"Default"}');
      fs.writeFileSync(path.join(profileDir, 'sysprompt', 'Roleplay.json'), '{"name":"Roleplay"}');
      fs.writeFileSync(path.join(profileDir, 'sysprompt', '.migrated'), '');
      fs.writeFileSync(path.join(profileDir, 'reasoning', 'DeepSeek.json'), '{"name":"DeepSeek"}');

      const scanned = collectPresetImportEntries(profileDir);
      assert.equal(scanned.byCategory.openai, 2);
      assert.equal(scanned.byCategory.textgen, 1);
      assert.equal(scanned.byCategory.kobold, 1);
      assert.equal(scanned.byCategory.novel, 1);
      assert.equal(scanned.byCategory.instruct, 1);
      assert.equal(scanned.byCategory.context, 1);
      assert.equal(scanned.byCategory.sysprompt, 1);
      assert.equal(scanned.byCategory.reasoning, 1);
      assert.equal(scanned.allEntries.length, 9);

      const shared = scanned.allEntries.find(
        (e) => e.category === 'openai' && e.baseName === 'Shared',
      );
      assert.equal(shared?.fileName, 'Shared.json');
      assert.equal(shared?.targetFileName, 'Shared.json');

      const legacyOnly = scanned.allEntries.find(
        (e) => e.category === 'openai' && e.baseName === 'LegacyOnly',
      );
      assert.equal(legacyOnly?.fileName, 'LegacyOnly.settings');
      assert.equal(legacyOnly?.targetFileName, 'LegacyOnly.json');
    } finally {
      fs.rmSync(profileDir, { recursive: true, force: true });
    }
  });

  await t.test('imports wrapped & legacy OpenAI presets cleanly without stale key leakage and normalizes prompts', async () => {
    const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const wrappedName = `__nt_unit_wrapped_${stamp}`;
    const legacyName = `__nt_unit_legacy_${stamp}`;

    try {
      await importPresetsToCategory('openai', [
        {
          name: wrappedName,
          data: {
            temperature: 0.7,
            stale_extra_key: 'should_not_persist',
            prompts: [{ identifier: 'main', name: 'Main Prompt', content: 'Old', enabled: true }],
            prompt_order: [{ character_id: 100001, order: [{ identifier: 'main', enabled: true }] }],
          },
        },
      ]);

      await importPresetsToCategory('openai', [
        {
          name: wrappedName,
          data: {
            version: 1,
            temperature: 0.85,
            data: {
              prompts: [
                { identifier: 'main', name: 'Main Prompt', role: 'system', content: 'Fresh Main' },
                { identifier: 'chatHistory', name: 'Chat History', marker: true },
              ],
              prompt_order: {
                character_id: 100001,
                order: [
                  { identifier: 'main', enabled: true },
                  { identifier: 'chatHistory', enabled: true },
                ],
              },
            },
          },
        },
      ]);

      invalidatePresetCaches('openai');
      const wrappedLoaded = getPresetByName('openai', wrappedName);
      assert.ok(wrappedLoaded);
      assert.equal(wrappedLoaded.data.temperature, 0.85);
      assert.equal('stale_extra_key' in wrappedLoaded.data, false);
      assert.deepEqual(
        wrappedLoaded.orderedPrompts.map((p) => p.identifier),
        ['main', 'chatHistory'],
      );
      assert.equal(wrappedLoaded.orderedPrompts[0].content, 'Fresh Main');

      await importPresetsToCategory('openai', [
        {
          name: legacyName,
          data: {
            temperature: 0.9,
            main_prompt: 'Legacy main instruction',
            nsfw_prompt: 'Legacy aux instruction',
            nsfw_toggle: true,
            jailbreak_prompt: 'Legacy post-history',
            jailbreak_system: true,
          },
        },
      ]);

      const legacyLoaded = getPresetByName('openai', legacyName);
      assert.ok(legacyLoaded);
      const mainPrompt = legacyLoaded.orderedPrompts.find((p) => p.identifier === 'main');
      const nsfwPrompt = legacyLoaded.orderedPrompts.find((p) => p.identifier === 'nsfw');
      const jbPrompt = legacyLoaded.orderedPrompts.find((p) => p.identifier === 'jailbreak');
      assert.equal(mainPrompt?.content, 'Legacy main instruction');
      assert.equal(nsfwPrompt?.content, 'Legacy aux instruction');
      assert.equal(nsfwPrompt?.enabled, true);
      assert.equal(jbPrompt?.content, 'Legacy post-history');
      assert.equal(jbPrompt?.enabled, true);
    } finally {
      await deletePresetByName('openai', wrappedName);
      await deletePresetByName('openai', legacyName);
      invalidatePresetCaches('openai');
    }
  });
});
