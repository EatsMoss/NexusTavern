import fs from 'node:fs/promises';
import path from 'node:path';
import { NEXUSTAVERN_DIR } from '../utils/paths.js';
import { safeWriteFileAtomic } from '../utils/safeWriteFile.js';
import { normalizeToolsConfig } from '../../src/core/tools/settings.js';
import { readStoredJson } from '../utils/storedJson.js';
import { withFileMutation } from '../utils/fileMutation.js';

export function createToolsStore(directory = NEXUSTAVERN_DIR) {
  const filename = path.join(directory, 'tools.json');
  return {
    async read() {
      try { return normalizeToolsConfig(readStoredJson(filename, normalizeToolsConfig)); }
      catch (error) {
        if (error.code === 'ENOENT') return normalizeToolsConfig();
        throw new Error('Failed to read Tools configuration', { cause: error });
      }
    },
    async update(enabled) {
      if (typeof enabled !== 'boolean') throw new Error('Tools enabled must be a boolean');
      return withFileMutation(filename, async () => {
      const current = readStoredJson(filename);
      const config = { ...current, ...normalizeToolsConfig({ ...current, enabled }) };
      await fs.mkdir(directory, { recursive: true });
      await safeWriteFileAtomic(filename, JSON.stringify(config), 'utf8');
      return config;
      });
    },
  };
}

export const toolsStore = createToolsStore();