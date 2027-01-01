import { it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mergeLegacyCharacterBranches, fetchLegacyBranchBackups, restoreLegacyBranchBackup, deleteLegacyBranchBackup } from '../src/core/chats/chatsApi.js';

it('uses the legacy migration API with dry-run defaults and an explicitly selected merge scope', async (t) => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, ...options, body: options.body ? JSON.parse(options.body) : null });
    return { ok: true, json: async () => ({ ok: true, mergeGroups: [] }) };
  });
  await mergeLegacyCharacterBranches('Character name.png');
  assert.equal(calls[0].url, '/api/chats/Character%20name.png/merge-legacy-branches');
  assert.equal(calls[0].body.dryRun, true);
  assert.equal(calls[0].body.mode, 'archive');
  await mergeLegacyCharacterBranches('Character name.png', {
    dryRun: false, mode: 'delete', rootFile: 'Story.jsonl', activeChatFile: 'Branch.jsonl', targetFiles: ['Story.jsonl'],
  });
  assert.deepEqual(calls[1].body, {
    dryRun: false, mode: 'delete', rootFile: 'Story.jsonl', activeChatFile: 'Branch.jsonl', targetFiles: ['Story.jsonl'],
  });
});

it('lists, restores selected originals without deleting the archive, and deletes batches through the existing API', async (t) => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, ...options, body: options.body ? JSON.parse(options.body) : null });
    return { ok: true, json: async () => ({ ok: true }) };
  });
  await fetchLegacyBranchBackups('Character.png');
  await restoreLegacyBranchBackup('Character.png', 'batch_123', { fileNames: ['Story.jsonl'] });
  await deleteLegacyBranchBackup('Character.png', 'batch_123');
  await deleteLegacyBranchBackup('Character.png');
  assert.equal(calls[0].url, '/api/chats/Character.png/legacy-backups');
  assert.deepEqual(calls[1].body, { fileNames: ['Story.jsonl'], removeBatchAfterRestore: false });
  assert.equal(calls[1].url, '/api/chats/Character.png/legacy-backups/batch_123/restore');
  assert.equal(calls[2].method, 'DELETE');
  assert.equal(calls[2].url, '/api/chats/Character.png/legacy-backups/batch_123');
  assert.equal(calls[3].url, '/api/chats/Character.png/legacy-backups');
});

it('propagates failed backup requests instead of treating them as completed', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => ({ ok: false, status: 400, json: async () => ({ error: 'Backup unavailable' }) }));
  await assert.rejects(restoreLegacyBranchBackup('Character.png', 'missing'), /Backup unavailable/);
  await assert.rejects(deleteLegacyBranchBackup('Character.png', 'missing'), /Backup unavailable/);
});

const read = (relative) => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');

it('wires both desktop and mobile navigation to the same migration controller and UI kit', () => {
  for (const relative of ['../src/app/AppShell/LeftTomeContent.jsx', '../src/app/AppShell/MobileChatBranchesSheet.jsx']) {
    const source = read(relative);
    assert.match(source, /onMergeLegacyBranches=\{chat\.handleInspectLegacyBranches\}/);
    assert.match(source, /legacyBackups=\{chat\.legacyBackups\}/);
    assert.match(source, /onRestoreLegacyBackup=\{chat\.handleRestoreLegacyBackup\}/);
    assert.match(source, /onDeleteLegacyBackup=\{chat\.handleDeleteLegacyBackup\}/);
  }
  const exports = read('../src/ui/index.js');
  assert.match(exports, /export \{ MergeBranchesModal \}/);
  assert.match(exports, /export \{ LegacyBranchBackups \}/);
  const modal = read('../src/ui/organisms/MergeBranchesModal/MergeBranchesModal.jsx');
  assert.match(modal, /useState\('archive'\)/);
  assert.match(modal, /Kept separate/);
  assert.match(modal, /disabled=\{busy \|\| !groups.length\}/);
  const folder = read('../src/ui/organisms/LegacyBranchBackups/LegacyBranchBackups.jsx');
  assert.match(folder, /useState\(false\)/);
  assert.match(folder, /variant="folder"/);
  assert.match(folder, /Original files will replace chats with matching filenames/);
  assert.match(folder, /if \(confirmation.action === 'restore'\) await onRestore/);
});