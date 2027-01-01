import fs from 'node:fs';
import path from 'node:path';
import { NEXUSTAVERN_DIR } from '../utils/paths.js';
import { readStoredJson, StoredDataError } from '../utils/storedJson.js';
import { withFileMutation } from '../utils/fileMutation.js';
import { safeWriteFileAtomic } from '../utils/safeWriteFile.js';
import { PluginIntegrationError } from '../../src/core/plugins/integrationContracts.js';

/** Durable pre-dispatch tombstones, never a replay queue. No credentials, URLs, workflow or chat data. */
export function createPluginIntegrationJournal({ filename = path.join(NEXUSTAVERN_DIR, 'plugins', 'integration-tasks.json'),
  write = safeWriteFileAtomic, maxRecords = 256 } = {}) {
  if (!Number.isSafeInteger(maxRecords) || maxRecords < 1 || maxRecords > 1024) throw new TypeError('Invalid integration journal budget.');
  const read = () => {
    try { if (fs.statSync(filename).size > 256 * 1024) throw new StoredDataError('plugin integration task JSON'); }
    catch (error) { if (error.code !== 'ENOENT') throw new StoredDataError('plugin integration task JSON'); }
    const raw = readStoredJson(filename, { version: 1, records: {} });
    if (!raw || Object.keys(raw).sort().join(',') !== 'records,version' || raw.version !== 1
      || !raw.records || Object.getPrototypeOf(raw.records) !== Object.prototype || Object.keys(raw.records).length > maxRecords
      || Object.entries(raw.records).some(([key, record]) => !/^[a-f0-9]{64}$/.test(key)
        || !record || Object.keys(record).sort().join(',') !== 'fingerprint,state'
        || !/^[a-f0-9]{64}$/.test(record.fingerprint) || !['reserved', 'settled'].includes(record.state))) {
      throw new StoredDataError('plugin integration task JSON');
    }
    return raw;
  };
  const save = async (raw) => {
    fs.mkdirSync(path.dirname(filename), { recursive: true });
    await write(filename, JSON.stringify(raw, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  };
  return Object.freeze({
    reserve(key, fingerprint, authorize) {
      if (!/^[a-f0-9]{64}$/.test(key) || !/^[a-f0-9]{64}$/.test(fingerprint) || typeof authorize !== 'function') {
        throw new TypeError('Invalid integration journal reservation.');
      }
      return withFileMutation(filename, async () => {
        const raw = read();
        if (raw.records[key]) throw new PluginIntegrationError('PLUGIN_INTEGRATION_CONFLICT');
        if (Object.keys(raw.records).length >= maxRecords) throw new PluginIntegrationError('PLUGIN_INTEGRATION_LIMIT');
        authorize(); raw.records[key] = { fingerprint, state: 'reserved' };
        await save(raw); authorize();
      });
    },
    settle(key) {
      if (!/^[a-f0-9]{64}$/.test(key)) throw new TypeError('Invalid integration journal identity.');
      return withFileMutation(filename, async () => {
        const raw = read();
        if (raw.records[key]) { raw.records[key].state = 'settled'; await save(raw); }
      });
    },
  });
}
