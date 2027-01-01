import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const rootDir = fileURLToPath(new URL('../', import.meta.url));

test('persona creation keeps portraits independent', () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-persona-creation-'));
  try {
    // Run the real store in a separate workspace, never against user data.
    fs.cpSync(path.join(rootDir, 'server'), path.join(workspace, 'server'), { recursive: true });
    fs.cpSync(path.join(rootDir, 'src', 'core'), path.join(workspace, 'src', 'core'), {
      recursive: true,
    });
    fs.writeFileSync(path.join(workspace, 'package.json'), '{"type":"module"}');
    fs.symlinkSync(path.join(rootDir, 'node_modules'), path.join(workspace, 'node_modules'), 'junction');

    const output = execFileSync(process.execPath, ['--input-type=module', '-e', `
      import assert from 'node:assert/strict';
      import fs from 'node:fs';
      import path from 'node:path';
      import {
        createPersona, uploadPersonaAvatar, listPersonas,
        USER_AVATARS_DIR, SETTINGS_FILE_PATH,
      } from './server/services/cardStore.js';

      fs.mkdirSync(USER_AVATARS_DIR, { recursive: true });
      const previousPortrait = Buffer.from('previous custom portrait');
      fs.writeFileSync(path.join(USER_AVATARS_DIR, 'user-default.png'), previousPortrait);
      fs.writeFileSync(SETTINGS_FILE_PATH, JSON.stringify({
        user_avatar: 'user-default.png',
        power_user: { personas: { 'user-default.png': 'Previous Persona' } },
      }));

      const result = await createPersona({ name: 'New Persona', setAsActive: false });
      const persona = result.personas.find(p => p.avatar === result.createdPersonaAvatar);
      assert.ok(persona);
      assert.equal(persona.existsOnDisk, false);
      assert.equal(persona.avatarUrl, null);
      assert.equal(persona.thumbnailUrl, null);
      assert.equal(result.activePersonaAvatar, 'user-default.png');
      assert.deepEqual(fs.readFileSync(path.join(USER_AVATARS_DIR, 'user-default.png')), previousPortrait);

      const ownPortrait = Buffer.from('explicitly selected portrait');
      const uploaded = await createPersona({
        name: 'With Portrait', imageBase64: ownPortrait.toString('base64'),
      });
      assert.deepEqual(fs.readFileSync(path.join(USER_AVATARS_DIR, uploaded.createdPersonaAvatar)), ownPortrait);
      assert.equal(uploaded.activePersonaAvatar, uploaded.createdPersonaAvatar);

      await uploadPersonaAvatar(persona.avatar, { imageBase64: ownPortrait.toString('base64') });
      const updated = (await listPersonas()).personas.find(p => p.avatar === persona.avatar);
      assert.equal(updated.existsOnDisk, true);
      assert.ok(updated.avatarUrl);
      assert.deepEqual(fs.readFileSync(path.join(USER_AVATARS_DIR, persona.avatar)), ownPortrait);

      fs.unlinkSync(path.join(USER_AVATARS_DIR, 'user-default.png'));
      const blank = await createPersona({ name: 'Without Default' });
      const blankPersona = blank.personas.find(p => p.avatar === blank.createdPersonaAvatar);
      assert.equal(blankPersona.avatarUrl, null);
      assert.equal(blank.activePersonaAvatar, blank.createdPersonaAvatar);
      console.log('Portrait independence checks passed');
    `], { cwd: workspace, encoding: 'utf8', timeout: 30000 });
    assert.match(output, /Portrait independence checks passed/);
  } finally {
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});