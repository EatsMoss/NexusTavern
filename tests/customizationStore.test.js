import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const rootDir = fileURLToPath(new URL('../', import.meta.url));

test('customization store preserves long Custom CSS through saving, loading and backup import', () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-customization-store-'));
  try {
    // Isolate the real store from user data in a temporary workspace.
    fs.cpSync(path.join(rootDir, 'server'), path.join(workspace, 'server'), { recursive: true });
    fs.cpSync(path.join(rootDir, 'src', 'core'), path.join(workspace, 'src', 'core'), {
      recursive: true,
    });
    fs.writeFileSync(path.join(workspace, 'package.json'), '{"type":"module"}');
    fs.symlinkSync(path.join(rootDir, 'node_modules'), path.join(workspace, 'node_modules'), 'junction');

    const output = execFileSync(process.execPath, ['--input-type=module', '-e', `
      import assert from 'node:assert/strict';
      import fs from 'node:fs';
      import {
        readCustomizationConfig, writeCustomizationConfig, importCustomizationWorkspaceBackup,
      } from './server/services/customizationStore.js';
      import { NEXUSTAVERN_CUSTOMIZATION_FILE } from './server/utils/paths.js';

      const customCss = '/*' + 'x'.repeat(1_000_000) + '*/\\n:root { --css-limit-test: 1; }';
      const saved = await writeCustomizationConfig({ customCss, customCssEnabled: true, chatLayout: 'overlapping' });
      assert.equal(readCustomizationConfig().chatLayout, 'overlapping');
      assert.equal(saved.customCss, customCss);
      assert.equal(readCustomizationConfig().customCss, customCss);
      assert.equal(JSON.parse(fs.readFileSync(NEXUSTAVERN_CUSTOMIZATION_FILE, 'utf8')).customCss, customCss);

      const backup = JSON.parse(JSON.stringify({ config: saved, customPresets: [] }));
      await writeCustomizationConfig({ customCss: '' });
      const imported = await importCustomizationWorkspaceBackup(backup);
      assert.equal(imported.config.customCss, customCss);
      assert.equal(imported.config.chatLayout, 'overlapping');
      assert.equal(imported.config.customCssEnabled, true);
      assert.equal(readCustomizationConfig().customCss, customCss);

      await writeCustomizationConfig({ ...imported.config, customCssEnabled: false });
      assert.equal(readCustomizationConfig().customCss, customCss);
      assert.equal(readCustomizationConfig().customCssEnabled, false);
      console.log('Long Custom CSS storage checks passed');
    `], { cwd: workspace, encoding: 'utf8', timeout: 30000 });
    assert.match(output, /Long Custom CSS storage checks passed/);
  } finally {
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});