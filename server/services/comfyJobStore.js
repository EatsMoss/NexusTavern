import fs from 'node:fs/promises';
import path from 'node:path';
import { safeWriteFileAtomic } from '../utils/safeWriteFile.js';
import { withFileMutation } from '../utils/fileMutation.js';
import { backupFileSync } from '../utils/fileBackup.js';
import { StoredDataError } from '../utils/storedJson.js';
import { NEXUSTAVERN_DIR } from '../utils/paths.js';
import { normalizeComfyAddress } from '../../src/core/comfyui/workflow.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAX_RECORD_BYTES = 16 * 1024 * 1024;

export function validateComfyJob(record) {
  if (record?.version !== 1 || !UUID.test(record.jobId || '') || !UUID.test(record.clientId || '')
    || (record.promptId !== null && !UUID.test(record.promptId || ''))
    || !Number.isSafeInteger(record.createdAt) || !Number.isSafeInteger(record.expiresAt)
    || record.createdAt < 0 || record.expiresAt <= record.createdAt
    || typeof record.avatarOrFolder !== 'string' || !record.avatarOrFolder || record.avatarOrFolder.length > 255
    || typeof record.prompts?.positive !== 'string' || typeof record.prompts?.negative !== 'string'
    || !record.snapshot || typeof record.snapshot !== 'object' || Array.isArray(record.snapshot)
    || !Object.keys(record.snapshot).length) throw new Error('Invalid ComfyUI job record.');
  normalizeComfyAddress(record.address);
  if (record.result && (record.result.jobId !== record.jobId || record.result.promptId !== record.promptId
    || !Array.isArray(record.result.attachments) || !record.result.attachments.length
    || record.result.attachments.length > 16)) throw new Error('Invalid ComfyUI downloaded result checkpoint.');
  for (const node of Object.values(record.snapshot)) {
    if (!node || typeof node.class_type !== 'string' || !node.class_type
      || !node.inputs || typeof node.inputs !== 'object' || Array.isArray(node.inputs)) {
      throw new Error('Invalid ComfyUI job snapshot.');
    }
  }
  const encoded = JSON.stringify(record);
  if (Buffer.byteLength(encoded) > MAX_RECORD_BYTES) throw new Error('ComfyUI job record exceeds the storage limit.');
  return JSON.parse(encoded);
}

/** Private checkpoints, separate from configuration and public media. */
export function createComfyJobStore(directory = path.join(NEXUSTAVERN_DIR, 'comfyui-jobs')) {
  const filename = (jobId) => {
    if (!UUID.test(jobId || '')) throw new Error('Invalid ComfyUI job identifier.');
    return path.join(directory, `${jobId}.json`);
  };
  async function read(jobId) {
    const file = filename(jobId);
    try {
      if ((await fs.stat(file)).size > MAX_RECORD_BYTES) throw new Error('ComfyUI job record exceeds the storage limit.');
      const record = validateComfyJob(JSON.parse(await fs.readFile(file, 'utf8')));
      if (record.jobId !== jobId) throw new Error('ComfyUI job identifier does not match its checkpoint.');
      return record;
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw new StoredDataError('ComfyUI checkpoint JSON');
    }
  }
  async function write(value) {
    const record = validateComfyJob(value);
    await fs.mkdir(directory, { recursive: true });
    await safeWriteFileAtomic(filename(record.jobId), JSON.stringify(record), 'utf8');
    return record;
  }
  async function list({ onInvalid } = {}) {
    let files;
    try { files = await fs.readdir(directory); }
    catch (error) { if (error.code === 'ENOENT') return []; throw error; }
    const records = [];
    for (const file of files.sort()) {
      if (!file.endsWith('.json') || !UUID.test(file.slice(0, -5))) continue;
      try {
        const record = await read(file.slice(0, -5));
        if (record) records.push(record);
      } catch (error) {
        if (!onInvalid) throw error;
        onInvalid(file.slice(0, -5), error);
      }
    }
    return records;
  }
  return { read, write, list, remove: (jobId) => withFileMutation(filename(jobId), async () => {
    backupFileSync(filename(jobId), { force: true });
    await fs.rm(filename(jobId), { force: true });
  }) };
}