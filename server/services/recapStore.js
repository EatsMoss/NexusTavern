import fs from 'node:fs';
import path from 'node:path';
import { safeWriteFileAtomic as writeFileAtomic } from '../utils/safeWriteFile.js';
import { NEXUSTAVERN_RECAP_FILE } from '../utils/paths.js';
import { readStoredJson } from '../utils/storedJson.js';
import { withFileMutation } from '../utils/fileMutation.js';
import {
  normalizeRecapConfig,
  createDefaultRecapConfig,
} from '../../src/core/recap/recapEngine.js';

function withRecapLock(task) {
  return withFileMutation(NEXUSTAVERN_RECAP_FILE, task);
}

/**
 * Reads persisted Message Recap configuration from
 * `data/default-user/.nexustavern/message-recap.json`, falling back to defaults.
 */
export function readMessageRecapConfig() {
  if (!fs.existsSync(NEXUSTAVERN_RECAP_FILE)) {
    return normalizeRecapConfig(null);
  }
  const raw = readStoredJson(NEXUSTAVERN_RECAP_FILE);
  return { ...raw, ...normalizeRecapConfig(raw) };
}

async function writeMessageRecapConfigRaw(config) {
  const dir = path.dirname(NEXUSTAVERN_RECAP_FILE);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const normalized = { ...config, ...normalizeRecapConfig(config) };
  await writeFileAtomic(
    NEXUSTAVERN_RECAP_FILE,
    JSON.stringify(normalized, null, 2),
    'utf8',
  );
  return normalized;
}

/**
 * Atomically patches Message Recap configuration fields.
 */
export async function saveMessageRecapConfig(patch = {}) {
  return withRecapLock(async () => {
    const current = readMessageRecapConfig();
    const src = patch && typeof patch === 'object' ? patch : {};
    const merged = { ...current, ...normalizeRecapConfig({
      ...current,
      ...(typeof src.enabled === 'boolean' ? { enabled: src.enabled } : {}),
      ...(typeof src.openingEnabled === 'boolean'
        ? { openingEnabled: src.openingEnabled }
        : {}),
      ...(src.openingRole !== undefined ? { openingRole: src.openingRole } : {}),
      ...(src.openingPosition !== undefined
        ? { openingPosition: src.openingPosition }
        : {}),
      ...(src.openingDepth !== undefined ? { openingDepth: src.openingDepth } : {}),
      ...(typeof src.openingPrompt === 'string'
        ? { openingPrompt: src.openingPrompt }
        : {}),
      ...(typeof src.closingEnabled === 'boolean'
        ? { closingEnabled: src.closingEnabled }
        : {}),
      ...(src.closingRole !== undefined ? { closingRole: src.closingRole } : {}),
      ...(src.closingPosition !== undefined
        ? { closingPosition: src.closingPosition }
        : {}),
      ...(src.closingDepth !== undefined ? { closingDepth: src.closingDepth } : {}),
      ...(typeof src.closingPrompt === 'string'
        ? { closingPrompt: src.closingPrompt }
        : {}),
      ...(typeof src.stripEnabled === 'boolean'
        ? { stripEnabled: src.stripEnabled }
        : {}),
      ...(src.keepFullDepth !== undefined ? { keepFullDepth: src.keepFullDepth } : {}),
      ...(typeof src.stripFindRegex === 'string'
        ? { stripFindRegex: src.stripFindRegex }
        : {}),
    }) };
    return writeMessageRecapConfigRaw(merged);
  });
}

/**
 * Resets Message Recap prompts, depth, and strip regex to factory defaults.
 */
export async function resetMessageRecapConfig({ enabled } = {}) {
  return withRecapLock(async () => {
    const current = readMessageRecapConfig();
    const keepEnabled = typeof enabled === 'boolean' ? enabled : current.enabled;
    const defaults = createDefaultRecapConfig({ enabled: keepEnabled });
    return writeMessageRecapConfigRaw({ ...current, ...defaults });
  });
}
