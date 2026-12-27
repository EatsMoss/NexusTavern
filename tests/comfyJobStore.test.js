import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createComfyJobStore } from '../server/services/comfyJobStore.js';

const record = () => ({ version: 1, jobId: '00000000-0000-4000-8000-000000000001',
  clientId: '00000000-0000-4000-8000-000000000002', promptId: null,
  address: 'http://comfy.test', createdAt: 1, expiresAt: 1000, avatarOrFolder: 'fixture.png',
  snapshot: { save: { class_type: 'SaveImage', inputs: {} } }, prompts: { positive: 'Forest', negative: '' } });

test('private job checkpoints survive a new store instance and preserve exact snapshots', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-comfy-jobs-'));
  try {
    const first = createComfyJobStore(directory);
    const value = record();
    await first.write(value);
    value.prompts.positive = 'Changed';
    const restarted = createComfyJobStore(directory);
    assert.deepEqual(await restarted.list(), [record()]);
    const confirmed = { ...record(), promptId: '00000000-0000-4000-8000-000000000003' };
    await restarted.write(confirmed);
    assert.deepEqual(await first.read(confirmed.jobId), confirmed);
    await restarted.remove(confirmed.jobId);
    assert.deepEqual(await first.list(), []);
    assert.equal(await first.read(confirmed.jobId), null);
  } finally { await fs.rm(directory, { recursive: true, force: true }); }
});

test('job storage rejects unsafe identifiers, malformed checkpoints and mismatched files', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-comfy-jobs-'));
  try {
    const store = createComfyJobStore(directory);
    for (const patch of [{ jobId: '../escape' }, { promptId: 'unknown' }, { address: 'file:///secret' },
      { expiresAt: 0 }, { snapshot: [] }, { snapshot: { save: { inputs: {} } } }, { prompts: {} }]) {
      await assert.rejects(store.write({ ...record(), ...patch }));
    }
    assert.throws(() => store.remove('../escape'));
    const value = record();
    await fs.writeFile(path.join(directory, `${value.jobId}.json`), JSON.stringify({ ...value, jobId: value.clientId }));
    await assert.rejects(store.list(), { code: 'STORED_DATA_INVALID', status: 409 });
    await fs.writeFile(path.join(directory, `${value.jobId}.json`), '{');
    await assert.rejects(store.read(value.jobId));
  } finally { await fs.rm(directory, { recursive: true, force: true }); }
});