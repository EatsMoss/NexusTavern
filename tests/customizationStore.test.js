import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const rootDir = fileURLToPath(new URL('../', import.meta.url));

test('customization store preserves long Custom CSS and streaming timeouts through saving, loading and backup import', () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-customization-store-'));
  try {
    // Isolate the real store from user data in a temporary workspace.
    fs.cpSync(path.join(rootDir, 'server'), path.join(workspace, 'server'), { recursive: true });
    fs.cpSync(path.join(rootDir, 'src', 'core'), path.join(workspace, 'src', 'core'), {
      recursive: true,
    });
    fs.writeFileSync(path.join(workspace, 'package.json'), '{"type":"module"}');
    fs.symlinkSync(path.join(rootDir, 'node_modules'), path.join(workspace, 'node_modules'), 'junction');
    const env = { ...process.env, NEXUSTAVERN_DATA_DIR: path.join(workspace, 'data', 'default-user') };
    delete env.NODE_TEST_CONTEXT;
    const childOptions = { cwd: workspace, env, encoding: 'utf8', timeout: 30000 };

    const output = execFileSync(process.execPath, ['--input-type=module', '-e', `
      import assert from 'node:assert/strict';
      import fs from 'node:fs';
      import {
        readCustomizationConfig, writeCustomizationConfig, importCustomizationWorkspaceBackup,
      } from './server/services/customizationStore.js';
      import { NEXUSTAVERN_CUSTOMIZATION_FILE } from './server/utils/paths.js';
      import { DEFAULT_STREAMING_TIMEOUT_SETTINGS } from './src/core/customization/streamingTimeoutSettings.js';

      const pickTimeouts = (config) => Object.fromEntries(
        Object.keys(DEFAULT_STREAMING_TIMEOUT_SETTINGS).map((field) => [field, config.chatAndAi[field]]),
      );
      assert.deepEqual(pickTimeouts(readCustomizationConfig()), DEFAULT_STREAMING_TIMEOUT_SETTINGS);
      const timeouts = {
        streamingInitialWaitSeconds: 31,
        streamingRetryCountdownSeconds: 9,
        streamingMaxRetries: 0,
        streamingInactivityTimeoutSeconds: 480,
      };

      const customCss = '/*' + 'x'.repeat(1_000_000) + '*/\\n:root { --css-limit-test: 1; }';
      const saved = await writeCustomizationConfig({
        customCss, customCssEnabled: true, chatPortraitScale: 70,
        chatAndAi: { ...timeouts, enterToSend: 'ctrl-enter', promptCaching: { enabled: false } },
      });
      assert.deepEqual(pickTimeouts(saved), timeouts);
      assert.deepEqual(pickTimeouts(readCustomizationConfig()), timeouts);
      assert.deepEqual(pickTimeouts(JSON.parse(fs.readFileSync(NEXUSTAVERN_CUSTOMIZATION_FILE, 'utf8'))), timeouts);
      assert.equal(readCustomizationConfig().chatPortraitScale, 70);
      assert.equal(saved.customCss, customCss);
      assert.equal(readCustomizationConfig().customCss, customCss);
      assert.equal(JSON.parse(fs.readFileSync(NEXUSTAVERN_CUSTOMIZATION_FILE, 'utf8')).customCss, customCss);

      const backup = JSON.parse(JSON.stringify({ config: saved, customPresets: [] }));
      await writeCustomizationConfig({ customCss: '' });
      const imported = await importCustomizationWorkspaceBackup(backup);
      assert.equal(imported.config.customCss, customCss);
      assert.equal(imported.config.chatPortraitScale, 70);
      assert.equal(imported.config.customCssEnabled, true);
      assert.equal(readCustomizationConfig().customCss, customCss);
      assert.deepEqual(pickTimeouts(imported.config), timeouts);
      assert.deepEqual(pickTimeouts(readCustomizationConfig()), timeouts);
      assert.equal(imported.config.chatAndAi.enterToSend, 'ctrl-enter');
      assert.equal(imported.config.chatAndAi.promptCaching.enabled, false);

      await writeCustomizationConfig({ ...imported.config, customCssEnabled: false });
      assert.equal(readCustomizationConfig().customCss, customCss);
      assert.equal(readCustomizationConfig().customCssEnabled, false);
      assert.deepEqual(pickTimeouts(readCustomizationConfig()), timeouts);

      const normalized = await writeCustomizationConfig({
        ...readCustomizationConfig(),
        chatAndAi: {
          ...readCustomizationConfig().chatAndAi,
          streamingInitialWaitSeconds: '700',
          streamingRetryCountdownSeconds: null,
          streamingMaxRetries: -1,
          streamingInactivityTimeoutSeconds: 'invalid',
        },
      });
      const expected = {
        streamingInitialWaitSeconds: 600,
        streamingRetryCountdownSeconds: 5,
        streamingMaxRetries: 0,
        streamingInactivityTimeoutSeconds: 240,
      };
      assert.deepEqual(pickTimeouts(normalized), expected);
      assert.deepEqual(pickTimeouts(readCustomizationConfig()), expected);
      assert.deepEqual(pickTimeouts(JSON.parse(fs.readFileSync(NEXUSTAVERN_CUSTOMIZATION_FILE, 'utf8'))), expected);
      assert.equal(readCustomizationConfig().chatAndAi.enterToSend, 'ctrl-enter');
      console.log('Custom CSS and streaming timeout storage checks passed');
    `], childOptions);
    assert.match(output, /Custom CSS and streaming timeout storage checks passed/);
    const reloaded = execFileSync(process.execPath, ['--input-type=module', '-e', `
      import assert from 'node:assert/strict';
      import { readCustomizationConfig } from './server/services/customizationStore.js';
      const ai = readCustomizationConfig().chatAndAi;
      assert.equal(ai.streamingInitialWaitSeconds, 600);
      assert.equal(ai.streamingRetryCountdownSeconds, 5);
      assert.equal(ai.streamingMaxRetries, 0);
      assert.equal(ai.streamingInactivityTimeoutSeconds, 240);
      assert.equal(ai.enterToSend, 'ctrl-enter');
      assert.equal(ai.promptCaching.enabled, false);
      console.log('Streaming timeout process reload checks passed');
    `], childOptions);
    assert.match(reloaded, /Streaming timeout process reload checks passed/);
  } finally {
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});