import { randomUUID } from 'node:crypto';
import { appendChatMessage, patchChatMessage } from './chatMutations.js';
import { resolveChatFilePath, readParsedJsonlChat, toCompactClientMessage } from './chatJsonlCodec.js';

/** Persist one local batch without exposing its graph or media to the provider. */
export async function saveComfyChatMessage({ characterAvatar, chatFileName, requestId, result, bindings, reply = {} },
  { resolve = resolveChatFilePath, read = readParsedJsonlChat, append = appendChatMessage, patch = patchChatMessage } = {}) {
  if (!result.jobId || !result.promptId || !result.attachments?.length) {
    throw new Error('An image batch requires confirmed job identifiers and attachments.');
  }
  const parsed = read(resolve(characterAvatar, chatFileName).filePath);
  if (!parsed) throw new Error('The original image generation chat no longer exists.');
  const existingIndex = parsed.messages.findIndex((message) =>
    message.extra?.nexustavern?.plugin?.id === 'comfyui'
    && (message.extra.nexustavern.plugin.jobId === result.jobId
      || message.extra.nexustavern.plugin.variants?.some((variant) => variant.jobId === result.jobId)));
  if (existingIndex >= 0) return {
    totalMessages: parsed.messages.length,
    message: toCompactClientMessage(parsed.messages[existingIndex], existingIndex),
  };
  const plugin = {
    version: 1, id: 'comfyui', messageId: randomUUID(), variantId: randomUUID(), requestId,
    jobId: result.jobId, promptId: result.promptId,
    prompts: result.prompts, snapshot: result.snapshot,
    ...(bindings ? { bindings } : {}),
  };
  plugin.variants = [{ ...plugin, attachments: result.attachments }];
  plugin.activeVariant = 0;
  const payload = { name: reply.name || parsed.header?.character_name || 'Character',
    is_user: false, is_system: false, mes: '', reasoning: reply.reasoning || '', attachments: result.attachments,
    extra: { nexustavern: { plugin } } };
  const previousIndex = parsed.messages.findIndex((message) => !message.is_system
    && message.extra?.nexustavern?.plugin?.requestId === requestId);
  const index = previousIndex >= 0 ? previousIndex : reply.index;
  if (reply.preserveText && Number.isInteger(index) && !reply.newReplySwipe) {
    const original = parsed.messages[index];
    if (!original || original.is_user || original.is_system) throw new Error('The original image reply is unavailable.');
    payload.mes = original.mes || '';
    payload.reasoning = original.extra?.reasoning || original.reasoning || reply.reasoning || '';
  }
  return Number.isInteger(index)
    ? patch(characterAvatar, chatFileName, index, {
      ...payload, ...(reply.newReplySwipe && previousIndex < 0 ? { addSwipeText: '' } : {}),
    })
    : append(characterAvatar, chatFileName, payload);
}