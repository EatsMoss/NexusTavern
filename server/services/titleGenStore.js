import fs from 'node:fs';
import path from 'node:path';
import { safeWriteFileAtomic as writeFileAtomic } from '../utils/safeWriteFile.js';
import { NEXUSTAVERN_TITLE_GEN_FILE } from '../utils/paths.js';
import { resolveActiveGenerationTarget } from './apiHubStore.js';
import { resolveModelCapabilities } from './modelCapabilities.js';
import {
  buildProviderRequestPayload,
  openUpstreamStreamWithFailover,
  readUpstreamSseBody,
} from './llmProviderAdapters.js';
import { createInlineThinkSplitter } from './llmReasoningParser.js';
import { resolveChatFilePath, readParsedJsonlChat } from './chatStore.js';
import {
  normalizeTitleGenConfig,
  createDefaultTitleGenConfig,
  buildTitleGenMessages,
  sanitizeGeneratedTitle,
} from '../../src/core/titleGen/titleGenEngine.js';

let writeChain = Promise.resolve();

function withTitleGenLock(task) {
  const run = writeChain.then(task, task);
  writeChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export function readTitleGenConfig() {
  if (!fs.existsSync(NEXUSTAVERN_TITLE_GEN_FILE)) {
    return normalizeTitleGenConfig(null);
  }
  try {
    const raw = JSON.parse(fs.readFileSync(NEXUSTAVERN_TITLE_GEN_FILE, 'utf8'));
    return normalizeTitleGenConfig(raw);
  } catch {
    return normalizeTitleGenConfig(null);
  }
}

async function writeTitleGenConfigRaw(config) {
  const dir = path.dirname(NEXUSTAVERN_TITLE_GEN_FILE);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const normalized = normalizeTitleGenConfig(config);
  await writeFileAtomic(
    NEXUSTAVERN_TITLE_GEN_FILE,
    JSON.stringify(normalized, null, 2),
    'utf8',
  );
  return normalized;
}

export async function saveTitleGenConfig(patch = {}) {
  return withTitleGenLock(async () => {
    const current = readTitleGenConfig();
    const src = patch && typeof patch === 'object' ? patch : {};
    const merged = normalizeTitleGenConfig({
      ...current,
      ...(typeof src.enabled === 'boolean' ? { enabled: src.enabled } : {}),
      ...(typeof src.useCustomModel === 'boolean'
        ? { useCustomModel: src.useCustomModel }
        : {}),
      ...(typeof src.customConnectionId === 'string'
        ? { customConnectionId: src.customConnectionId }
        : {}),
      ...(typeof src.customModelId === 'string'
        ? { customModelId: src.customModelId }
        : {}),
      ...(src.contextMessages !== undefined
        ? { contextMessages: src.contextMessages }
        : {}),
      ...(typeof src.prompt === 'string' ? { prompt: src.prompt } : {}),
    });
    return writeTitleGenConfigRaw(merged);
  });
}

export async function resetTitleGenConfig({ enabled } = {}) {
  return withTitleGenLock(async () => {
    const current = readTitleGenConfig();
    const keepEnabled = typeof enabled === 'boolean' ? enabled : current.enabled;
    const defaults = createDefaultTitleGenConfig({
      enabled: keepEnabled,
      useCustomModel: current.useCustomModel,
      customConnectionId: current.customConnectionId,
      customModelId: current.customModelId,
    });
    return writeTitleGenConfigRaw(defaults);
  });
}

/**
 * Generates (or regenerates) a short title for a `.jsonl` chat branch or timeline
 * using either the active chat model or the configured custom model in API Hub.
 */
export async function generateChatOrTimelineTitle({
  avatarOrFolder,
  fileName,
  kind = 'branch',
  previousTitle = '',
  isGroup = false,
} = {}) {
  const config = readTitleGenConfig();
  if (!config.enabled) {
    throw new Error('Title Generator extension is currently disabled');
  }
  if (!avatarOrFolder || !fileName) {
    throw new Error('Character avatar and chat file are required');
  }

  const { chatFolder, filePath, card } = resolveChatFilePath(
    avatarOrFolder,
    fileName,
    Boolean(isGroup),
  );
  const parsed = readParsedJsonlChat(filePath);
  if (!parsed) {
    throw new Error(`Chat file "${fileName}" not found`);
  }

  const charName = card?.name || parsed.header?.character_name || chatFolder || 'Character';
  const userName = parsed.header?.user_name || 'User';

  const target = config.useCustomModel && config.customConnectionId
    ? resolveActiveGenerationTarget({
        connectionId: config.customConnectionId,
        modelId: config.customModelId || undefined,
      })
    : resolveActiveGenerationTarget();

  const caps = resolveModelCapabilities({
    modelId: target.upstreamModelId,
    protocol: target.protocol,
    routeId: target.routeId,
    connectionType: target.connectionType,
  });

  const messages = buildTitleGenMessages({
    config,
    kind: kind === 'timeline' ? 'timeline' : 'branch',
    charName,
    userName,
    messages: parsed.messages || [],
    previousTitle,
  });

  const compiled = {
    charName,
    userName,
    presetName: 'Title Generator',
    messages,
    samplers: {
      temperature: previousTitle ? 0.85 : 0.65,
      max_tokens: 1024,
      stream: true,
      show_thoughts: false,
      reasoning_effort: 'min',
    },
  };

  const payload = buildProviderRequestPayload(target, compiled, caps, false);
  let bodyAcc = '';
  const inlineSplitter = createInlineThinkSplitter({
    onReasoning: () => {},
    onText: (chunk) => {
      bodyAcc += chunk;
    },
  });

  const { res } = await openUpstreamStreamWithFailover(target, payload, null);
  await readUpstreamSseBody({
    res,
    protocol: target.protocol,
    signal: null,
    emitReasoning: () => {},
    inlineSplitter,
  });
  inlineSplitter.finish();

  const cleanTitle = sanitizeGeneratedTitle(bodyAcc);
  if (!cleanTitle) {
    throw new Error('Model returned an empty title — try regenerating or adjusting the prompt');
  }

  return {
    title: cleanTitle,
    modelName: target.modelName || target.upstreamModelId,
    connectionName: target.connectionName,
  };
}
