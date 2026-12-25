import { randomUUID } from 'node:crypto';
import { lstatSync } from 'node:fs';
import {
  invalidateChatSummaryFileCache,
  readParsedJsonlChat,
  resolveChatFilePath,
  writeParsedJsonlChat,
} from './chatJsonlCodec.js';

const ROLES = new Set(['system', 'user', 'assistant']);
const ID_PATTERN = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;
const chatMutations = new Map();

export class EphemeralPromptError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function isPromptId(id) {
  return typeof id === 'string' && id.length === 36 && ID_PATTERN.test(id);
}

function isValidTtl(ttl) {
  return Number.isSafeInteger(ttl) && ttl > 0;
}

function promptFields(prompt) {
  if (!prompt || typeof prompt !== 'object' || Array.isArray(prompt)) {
    throw new EphemeralPromptError('A prompt object is required');
  }

  const { role, depth, content, ttl = 2 } = prompt;
  if (!ROLES.has(role)) {
    throw new EphemeralPromptError('Prompt role must be system, user, or assistant');
  }
  if (!Number.isSafeInteger(depth) || depth >= 0) {
    throw new EphemeralPromptError('Prompt depth must be a negative integer');
  }
  if (typeof content !== 'string' || !content.trim()) {
    throw new EphemeralPromptError('Prompt content must be a non-empty string');
  }
  if (!isValidTtl(ttl)) {
    throw new EphemeralPromptError('Prompt TTL must be a positive integer');
  }
  return { role, depth, content, ttl };
}

export function normalizePendingEphemeralPrompts(prompts = []) {
  if (!Array.isArray(prompts)) {
    throw new EphemeralPromptError('Ephemeral prompts must be an array');
  }
  return Array.from(prompts, promptFields);
}

export function readEphemeralPrompts(chatMetadata) {
  const stored = chatMetadata?.ephemeralPrompts;
  if (!Array.isArray(stored)) return [];

  const prompts = [];
  const seen = new Set();
  for (const prompt of stored) {
    if (!isPromptId(prompt?.id) || !isValidTtl(prompt.ttl)) continue;
    const id = prompt.id.toLowerCase();
    if (seen.has(id)) continue;
    try {
      prompts.push({ id, ...promptFields(prompt) });
      seen.add(id);
    } catch (error) {
      if (!(error instanceof EphemeralPromptError)) throw error;
    }
  }
  return prompts;
}

function headerWithPrompts(header, prompts) {
  return {
    ...header,
    chat_metadata: { ...header?.chat_metadata, ephemeralPrompts: prompts },
  };
}

export function updateEphemeralPromptHeader(header, pending, { age = false } = {}) {
  const additions = normalizePendingEphemeralPrompts(pending);
  if (!age && additions.length === 0) return header;

  const metadata = header?.chat_metadata;
  const stored = metadata?.ephemeralPrompts;
  if (additions.length === 0 &&
      (stored === undefined || (Array.isArray(stored) && stored.length === 0))) {
    return header;
  }

  const active = readEphemeralPrompts(metadata);
  const retained = age
    ? active.filter(({ ttl }) => ttl > 1).map((p) => ({ ...p, ttl: p.ttl - 1 }))
    : active;
  const created = additions.map((prompt) => ({ id: randomUUID(), ...prompt }));
  return headerWithPrompts(header, [...retained, ...created]);
}

// Queue the read and write together so adjacent saves use the latest TTLs.
export async function withChatFileMutation(filePath, operation) {
  const key = process.platform === 'win32' ? filePath.toLowerCase() : filePath;
  const run = (chatMutations.get(key) || Promise.resolve()).then(operation);
  const settled = run.catch(() => {});
  chatMutations.set(key, settled);
  try {
    return await run;
  } finally {
    if (chatMutations.get(key) === settled) chatMutations.delete(key);
  }
}

function isFileComponent(value) {
  return typeof value === 'string' && value.trim() === value &&
    value.length > 0 && value !== '.' && value !== '..' &&
    ![...value].some((char) => '/\\:'.includes(char) || char.charCodeAt(0) < 32);
}

function resolvePromptFile(characterAvatar, chatFileName) {
  if (!isFileComponent(characterAvatar) ||
      !isFileComponent(characterAvatar.replace(/\.(png|json)$/i, '').trim())) {
    throw new EphemeralPromptError('A valid characterAvatar is required');
  }
  if (!isFileComponent(chatFileName) || !chatFileName.toLowerCase().endsWith('.jsonl')) {
    throw new EphemeralPromptError('A valid .jsonl chatFileName is required');
  }
  return resolveChatFilePath(characterAvatar, chatFileName).filePath;
}

function readPromptChat(filePath) {
  const chat = lstatSync(filePath, { throwIfNoEntry: false })?.isFile()
    ? readParsedJsonlChat(filePath)
    : null;
  if (!chat) throw new EphemeralPromptError('Chat file not found', 404);
  return chat;
}

export function listChatEphemeralPrompts({ characterAvatar, chatFileName }) {
  const chat = readPromptChat(resolvePromptFile(characterAvatar, chatFileName));
  return { prompts: readEphemeralPrompts(chat.header?.chat_metadata) };
}

function mutatePrompts({ characterAvatar, chatFileName }, change) {
  const filePath = resolvePromptFile(characterAvatar, chatFileName);
  return withChatFileMutation(filePath, async () => {
    const { header, messages } = readPromptChat(filePath);
    const prompts = change(readEphemeralPrompts(header?.chat_metadata));
    await writeParsedJsonlChat(filePath, headerWithPrompts(header, prompts), messages);
    invalidateChatSummaryFileCache(filePath);
    return { prompts };
  });
}

export function createChatEphemeralPrompt(chat) {
  const fields = promptFields(chat.prompt);
  return mutatePrompts(chat, (prompts) => [...prompts, { id: randomUUID(), ...fields }]);
}

function modifyPrompt(chat, id, update) {
  if (!isPromptId(id)) throw new EphemeralPromptError('Invalid prompt ID');
  const key = id.toLowerCase();
  return mutatePrompts(chat, (prompts) => {
    const index = prompts.findIndex((prompt) => prompt.id === key);
    if (index === -1) throw new EphemeralPromptError('Prompt not found', 404);
    return update(prompts, index);
  });
}

export function replaceChatEphemeralPrompt(chat, id) {
  const fields = promptFields(chat.prompt);
  return modifyPrompt(chat, id, (prompts, index) => prompts.map((prompt, i) =>
    i === index ? { id: prompt.id, ...fields } : prompt,
  ));
}

export function deleteChatEphemeralPrompt(chat, id) {
  return modifyPrompt(chat, id, (prompts, index) => prompts.filter((_, i) => i !== index));
}
