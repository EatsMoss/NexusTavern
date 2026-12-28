import fs from 'node:fs';
import path from 'node:path';
import { NEXUSTAVERN_DIR } from '../utils/paths.js';
import { readStoredJson, StoredDataError } from '../utils/storedJson.js';
import { withFileMutation } from '../utils/fileMutation.js';
import { safeWriteFileAtomic } from '../utils/safeWriteFile.js';
import { PluginManagerError, validatePluginPolicy } from '../../src/core/plugins/managerContracts.js';

/** Platform execution policy only. No package discovery, code loading, grants or plugin data. */
export function createPluginPolicyStore({ filename = path.join(NEXUSTAVERN_DIR, 'plugins', 'policy.json'),
  write = safeWriteFileAtomic } = {}) {
  const read = () => {
    try { return validatePluginPolicy(readStoredJson(filename, { version: 1, safeMode: false, revision: 0 })); }
    catch { throw new StoredDataError('plugin policy JSON'); }
  };
  return Object.freeze({ read,
    update(raw, authorize = () => true) {
      if (!raw || Object.getPrototypeOf(raw) !== Object.prototype || Object.keys(raw).length !== 2
        || typeof raw.safeMode !== 'boolean' || !Number.isSafeInteger(raw.revision) || raw.revision < 0) {
        throw new PluginManagerError('PLUGIN_POLICY_INVALID');
      }
      const requested = { safeMode: raw.safeMode, revision: raw.revision };
      return withFileMutation(filename, async () => {
        if (authorize() !== true) throw new PluginManagerError('PLUGIN_MANAGER_OWNER_ONLY');
        const previous = read();
        if (previous.revision !== requested.revision) throw new PluginManagerError('PLUGIN_POLICY_CONFLICT');
        const next = validatePluginPolicy({ ...previous, safeMode: requested.safeMode, revision: previous.revision + 1 });
        fs.mkdirSync(path.dirname(filename), { recursive: true });
        if (authorize() !== true) throw new PluginManagerError('PLUGIN_MANAGER_OWNER_ONLY');
        await write(filename, JSON.stringify(next, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
        return next;
      });
    },
  });
}
