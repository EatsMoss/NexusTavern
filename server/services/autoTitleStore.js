import fs from 'node:fs';
import path from 'node:path';
import { safeWriteFileAtomic as writeFileAtomic } from '../utils/safeWriteFile.js';
import { NEXUSTAVERN_AUTO_TITLE_FILE } from '../utils/paths.js';
import { readStoredJson } from '../utils/storedJson.js';
import { withFileMutation } from '../utils/fileMutation.js';
import {
  normalizeAutoTitleConfig,
  createDefaultAutoTitleConfig,
} from '../../src/core/chats/chatAutoTitle.js';

function withAutoTitleLock(task) {
  return withFileMutation(NEXUSTAVERN_AUTO_TITLE_FILE, task);
}

/**
 * Reads persisted Chat Auto-Title configuration from
 * `data/default-user/.nexustavern/chat-auto-title.json`, falling back to defaults.
 */
export function readAutoTitleConfig() {
  if (!fs.existsSync(NEXUSTAVERN_AUTO_TITLE_FILE)) {
    return normalizeAutoTitleConfig(null);
  }
  const raw = readStoredJson(NEXUSTAVERN_AUTO_TITLE_FILE);
  return { ...raw, ...normalizeAutoTitleConfig(raw) };
}

async function writeAutoTitleConfigRaw(config) {
  const dir = path.dirname(NEXUSTAVERN_AUTO_TITLE_FILE);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const normalized = { ...config, ...normalizeAutoTitleConfig(config) };
  await writeFileAtomic(
    NEXUSTAVERN_AUTO_TITLE_FILE,
    JSON.stringify(normalized, null, 2),
    'utf8',
  );
  return normalized;
}

/**
 * Atomically patches Chat Auto-Title configuration fields.
 */
export async function saveAutoTitleConfig(patch = {}) {
  return withAutoTitleLock(async () => {
    const current = readAutoTitleConfig();
    const src = patch && typeof patch === 'object' ? patch : {};
    const merged = {
      ...current,
      ...normalizeAutoTitleConfig({
        ...current,
        ...(typeof src.enabled === 'boolean' ? { enabled: src.enabled } : {}),
        ...(typeof src.initialNamingEnabled === 'boolean'
          ? { initialNamingEnabled: src.initialNamingEnabled }
          : {}),
        ...(src.initialAiMessageNumber !== undefined
          ? { initialAiMessageNumber: src.initialAiMessageNumber }
          : {}),
        ...(typeof src.assistantImmediateEnabled === 'boolean'
          ? { assistantImmediateEnabled: src.assistantImmediateEnabled }
          : {}),
        ...(typeof src.renameDateChatsEnabled === 'boolean'
          ? { renameDateChatsEnabled: src.renameDateChatsEnabled }
          : {}),
        ...(typeof src.periodicUpdateEnabled === 'boolean'
          ? { periodicUpdateEnabled: src.periodicUpdateEnabled }
          : {}),
        ...(src.periodicUpdateInterval !== undefined
          ? { periodicUpdateInterval: src.periodicUpdateInterval }
          : {}),
        ...(typeof src.branchAndCheckpointNamingEnabled === 'boolean'
          ? { branchAndCheckpointNamingEnabled: src.branchAndCheckpointNamingEnabled }
          : {}),
        ...(typeof src.startSummaryEnabled === 'boolean'
          ? { startSummaryEnabled: src.startSummaryEnabled }
          : {}),
        ...(src.startSummaryAiMessageNumber !== undefined
          ? { startSummaryAiMessageNumber: src.startSummaryAiMessageNumber }
          : {}),
        ...(typeof src.startSummaryPrompt === 'string'
          ? { startSummaryPrompt: src.startSummaryPrompt }
          : {}),
        ...(src.instructionRole !== undefined ? { instructionRole: src.instructionRole } : {}),
        ...(src.instructionPosition !== undefined
          ? { instructionPosition: src.instructionPosition }
          : {}),
        ...(src.instructionDepth !== undefined ? { instructionDepth: src.instructionDepth } : {}),
        ...(typeof src.instructionPrompt === 'string'
          ? { instructionPrompt: src.instructionPrompt }
          : {}),
        ...(src.nudgeRole !== undefined ? { nudgeRole: src.nudgeRole } : {}),
        ...(src.nudgePosition !== undefined ? { nudgePosition: src.nudgePosition } : {}),
        ...(src.nudgeDepth !== undefined ? { nudgeDepth: src.nudgeDepth } : {}),
        ...(typeof src.nudgePrompt === 'string' ? { nudgePrompt: src.nudgePrompt } : {}),
      }),
    };
    return writeAutoTitleConfigRaw(merged);
  });
}

/**
 * Resets Chat Auto-Title settings & prompts to factory defaults.
 */
export async function resetAutoTitleConfig({ enabled } = {}) {
  return withAutoTitleLock(async () => {
    const current = readAutoTitleConfig();
    const keepEnabled = typeof enabled === 'boolean' ? enabled : current.enabled;
    const defaults = createDefaultAutoTitleConfig({ enabled: keepEnabled });
    return writeAutoTitleConfigRaw({ ...current, ...defaults });
  });
}
