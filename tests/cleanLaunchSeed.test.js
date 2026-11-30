import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ensureCleanLaunchDefaults } from '../server/services/defaultWorkspaceSeeder.js';
import {
  DEFAULT_ASSISTANT_PRESET_NAME,
  DEFAULT_RP_PRESET_NAME,
} from '../server/defaults/defaultPresets.js';
import {
  DEFAULT_ASSISTANT_CARD_AVATAR,
  DEFAULT_RP_CARD_AVATAR,
  NEXUS_HIGH_FIRST_INTRO_TITLE,
} from '../server/defaults/defaultCards.js';
import { readCardFromPngBuffer } from '../server/services/pngCardCodec.js';
import { resolveActivePresetFromList } from '../server/services/presetStore.js';
import { isDefaultStarterCard, isStarterOnlyLibrary } from '@core/session/useSessionBoot.js';

test('ensureCleanLaunchDefaults — clean first-run workspace seeding', async (t) => {
  await t.test('seeds default characters, presets, active RP preset & assistant binding on empty userDir', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-clean-seed-'));
    try {
      // Simulate fresh git clone with .gitkeep placeholders
      fs.mkdirSync(path.join(tmpDir, 'characters'), { recursive: true });
      fs.mkdirSync(path.join(tmpDir, 'OpenAI Settings'), { recursive: true });
      fs.writeFileSync(path.join(tmpDir, 'characters', '.gitkeep'), '');
      fs.writeFileSync(path.join(tmpDir, 'OpenAI Settings', '.gitkeep'), '');

      const res = ensureCleanLaunchDefaults({ userDir: tmpDir });
      assert.equal(res.seeded, true);

      // Verify both PNG character cards exist and decode cleanly
      const assistantPng = fs.readFileSync(
        path.join(tmpDir, 'characters', DEFAULT_ASSISTANT_CARD_AVATAR),
      );
      const highPng = fs.readFileSync(
        path.join(tmpDir, 'characters', DEFAULT_RP_CARD_AVATAR),
      );
      assert.equal(
        readCardFromPngBuffer(assistantPng, DEFAULT_ASSISTANT_CARD_AVATAR).name,
        'Nexus Assistant',
      );
      assert.equal(
        readCardFromPngBuffer(highPng, DEFAULT_RP_CARD_AVATAR).name,
        'Nexus High',
      );

      // Verify both OpenAI presets exist on disk
      const assistantPresetPath = path.join(
        tmpDir,
        'OpenAI Settings',
        `${DEFAULT_ASSISTANT_PRESET_NAME}.json`,
      );
      const rpPresetPath = path.join(
        tmpDir,
        'OpenAI Settings',
        `${DEFAULT_RP_PRESET_NAME}.json`,
      );
      assert.equal(fs.existsSync(assistantPresetPath), true);
      assert.equal(fs.existsSync(rpPresetPath), true);

      // Verify settings.json activates NexusTavern - Base RP by default
      const settings = JSON.parse(
        fs.readFileSync(path.join(tmpDir, 'settings.json'), 'utf8'),
      );
      assert.equal(settings.oai_settings.preset_settings_openai, DEFAULT_RP_PRESET_NAME);

      // Even if savedName were empty, preferredDefault resolves to NexusTavern - Base RP (not Assistant)
      const alphabeticalPresets = [
        { name: DEFAULT_ASSISTANT_PRESET_NAME },
        { name: DEFAULT_RP_PRESET_NAME },
      ];
      assert.equal(
        resolveActivePresetFromList('', alphabeticalPresets, DEFAULT_RP_PRESET_NAME),
        DEFAULT_RP_PRESET_NAME,
      );

      // Verify Nexus Assistant is bound to NexusTavern - Base Assistant in presets-meta.json
      const presetsMeta = JSON.parse(
        fs.readFileSync(path.join(tmpDir, '.nexustavern', 'presets-meta.json'), 'utf8'),
      );
      assert.equal(
        presetsMeta.categories.openai.characterBindings[DEFAULT_ASSISTANT_CARD_AVATAR],
        DEFAULT_ASSISTANT_PRESET_NAME,
      );

      // Verify Nexus High character metadata seeds the custom intro title ("First day")
      const highMeta = JSON.parse(
        fs.readFileSync(
          path.join(tmpDir, '.nexustavern', 'characters', `${DEFAULT_RP_CARD_AVATAR}.json`),
          'utf8',
        ),
      );
      assert.equal(highMeta.introsMeta[0]?.title, NEXUS_HIGH_FIRST_INTRO_TITLE);

      // Verify initial session selects Nexus High
      const session = JSON.parse(
        fs.readFileSync(path.join(tmpDir, '.nexustavern', 'session.json'), 'utf8'),
      );
      assert.equal(session.lastChat.avatar, DEFAULT_RP_CARD_AVATAR);

      // Verify idempotency: deleting files after seed does not resurrect them
      fs.unlinkSync(path.join(tmpDir, 'characters', DEFAULT_ASSISTANT_CARD_AVATAR));
      const secondRun = ensureCleanLaunchDefaults({ userDir: tmpDir });
      assert.equal(secondRun.seeded, false);
      assert.equal(secondRun.reason, 'already-initialized');
      assert.equal(
        fs.existsSync(path.join(tmpDir, 'characters', DEFAULT_ASSISTANT_CARD_AVATAR)),
        false,
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  await t.test('skips seeding without overwriting when userDir already has an existing library', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-existing-lib-'));
    try {
      fs.mkdirSync(path.join(tmpDir, 'characters'), { recursive: true });
      fs.mkdirSync(path.join(tmpDir, 'OpenAI Settings'), { recursive: true });
      fs.writeFileSync(path.join(tmpDir, 'characters', 'ExistingCard.json'), '{"name":"Existing"}');

      const res = ensureCleanLaunchDefaults({ userDir: tmpDir });
      assert.equal(res.seeded, false);
      assert.equal(res.reason, 'existing-library');
      assert.equal(
        fs.existsSync(path.join(tmpDir, 'characters', DEFAULT_RP_CARD_AVATAR)),
        false,
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  await t.test('identifies starter-only library (Nexus High & Nexus Assistant) for first-run WelcomeModal trigger', () => {
    assert.equal(isDefaultStarterCard('Nexus High.png'), true);
    assert.equal(isDefaultStarterCard('Nexus Assistant.png'), true);
    assert.equal(isDefaultStarterCard('CustomHero.png'), false);

    // Empty library -> triggers welcome tour
    assert.equal(isStarterOnlyLibrary({ cards: [], personas: [] }), true);

    // Clean seeded launch with only Nexus High & Nexus Assistant and default user persona -> triggers welcome tour
    assert.equal(
      isStarterOnlyLibrary({
        cards: [
          { id: 'Nexus High.png', avatar: 'Nexus High.png', name: 'Nexus High', chatsCount: 0 },
          {
            id: 'Nexus Assistant.png',
            avatar: 'Nexus Assistant.png',
            name: 'Nexus Assistant',
            chatsCount: 0,
          },
        ],
        personas: [{ avatar: 'user-default.png', name: 'User', description: '' }],
      }),
      true,
    );

    // Once user has started a chat or added a custom card/persona -> no longer starter-only
    assert.equal(
      isStarterOnlyLibrary({
        cards: [
          { id: 'Nexus High.png', avatar: 'Nexus High.png', name: 'Nexus High', chatsCount: 1 },
          {
            id: 'Nexus Assistant.png',
            avatar: 'Nexus Assistant.png',
            name: 'Nexus Assistant',
            chatsCount: 0,
          },
        ],
        personas: [{ avatar: 'user-default.png', name: 'User', description: '' }],
      }),
      false,
    );
    assert.equal(
      isStarterOnlyLibrary({
        cards: [
          { id: 'Nexus High.png', avatar: 'Nexus High.png', name: 'Nexus High', chatsCount: 0 },
          { id: 'Aura.png', avatar: 'Aura.png', name: 'Aura', chatsCount: 0 },
        ],
        personas: [],
      }),
      false,
    );
  });
});
