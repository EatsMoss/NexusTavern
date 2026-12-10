import { randomUUID } from 'node:crypto';
import { resolveComfyMessageImages } from '../../src/core/comfyui/messageImages.js';
import { resolveChatFilePath, readParsedJsonlChat, writeParsedJsonlChat, toCompactClientMessage } from './chatJsonlCodec.js';
import { ensureChatBackup, buildSillyTavernAttachmentExtra } from './chatAttachmentsAndBackups.js';
import { withChatMutation } from './chatMutationQueue.js';

const activeSwipes = new Set();

export function readComfySwipeContext(characterAvatar, chatFileName, messageId,
  { resolve = resolveChatFilePath, read = readParsedJsonlChat } = {}) {
  if (typeof messageId !== 'string' || !messageId || messageId.length > 100) throw new Error('Invalid image message identifier.');
  const resolved = resolve(characterAvatar, chatFileName);
  const parsed = read(resolved.filePath);
  const index = parsed?.messages.findIndex((message) => resolveComfyMessageImages(message)?.id === 'comfyui'
    && resolveComfyMessageImages(message).messageId === messageId) ?? -1;
  if (index < 0) throw new Error('The original image message no longer exists.');
  const message = parsed.messages[index];
  const root = resolveComfyMessageImages(message);
  const plugin = !message.is_system ? root.variants?.[root.activeVariant || 0] || root
    : message.swipe_info?.[message.swipe_id || 0]?.extra?.nexustavern?.plugin
    || message.extra.nexustavern.plugin;
  let hasReply = !message.is_system;
  for (const following of parsed.messages.slice(index + 1)) {
    if (following.is_user) break;
    if (following.extra?.nexustavern?.imageReply?.messageIds?.includes(messageId)) hasReply = true;
  }
  return { ...resolved, index, messageId, plugin: structuredClone(plugin), hasReply, inline: !message.is_system };
}

export function acquireComfySwipe(context) {
  const key = `${context.filePath.toLowerCase()}::${context.messageId}`;
  if (activeSwipes.has(key)) throw new Error('This image message is already generating a variant.');
  activeSwipes.add(key);
  return () => activeSwipes.delete(key);
}

export async function saveComfyImageSwipe({ characterAvatar, chatFileName, context, requestId, result, bindings },
  { resolve = resolveChatFilePath, read = readParsedJsonlChat, write = writeParsedJsonlChat, backup = ensureChatBackup } = {}) {
  return withChatMutation(resolve(characterAvatar, chatFileName).filePath, () => saveComfyImageSwipeUnlocked(
    { characterAvatar, chatFileName, context, requestId, result, bindings }, { resolve, read, write, backup },
  ));
}

async function saveComfyImageSwipeUnlocked({ characterAvatar, chatFileName, context, requestId, result, bindings },
  { resolve, read, write, backup }) {
  if (!result?.jobId || !result.promptId || !result.attachments?.length) throw new Error('An image variant requires a confirmed batch.');
  const existing = read(resolve(characterAvatar, chatFileName).filePath);
  const matchesJob = (plugin) => plugin?.id === 'comfyui' && (plugin.jobId === result.jobId
    || plugin.variants?.some((variant) => variant.jobId === result.jobId));
  const existingIndex = existing?.messages.findIndex((message) => matchesJob(message.extra?.nexustavern?.plugin)
    || message.swipe_info?.some((swipe) => matchesJob(swipe.extra?.nexustavern?.plugin))) ?? -1;
  if (existingIndex >= 0) return { totalMessages: existing.messages.length,
    message: toCompactClientMessage(existing.messages[existingIndex], existingIndex), imageSwipe: true };
  const current = readComfySwipeContext(characterAvatar, chatFileName, context.messageId, { resolve, read });
  if (current.plugin.variantId !== context.plugin.variantId) throw new Error('The selected image variant changed during generation.');
  await backup(current.filePath, current.chatFolder, false);
  const parsed = read(current.filePath);
  const message = structuredClone(parsed.messages[current.index]);
  const prompts = current.plugin.promptEditRevision !== context.plugin.promptEditRevision
    ? { ...result.prompts, positive: current.plugin.prompts.positive } : result.prompts;
  const promptMetadata = { generatedFromVariantId: context.plugin.variantId,
    ...(current.plugin.promptEditRevision ? { promptEditRevision: current.plugin.promptEditRevision } : {}) };
  if (current.inline) {
    const root = resolveComfyMessageImages(message);
    root.variants ||= [{ ...root, attachments: toCompactClientMessage(message, current.index).attachments }];
    root.variants.push({ version: 1, id: 'comfyui', messageId: context.messageId, variantId: randomUUID(),
      requestId, jobId: result.jobId, promptId: result.promptId, prompts, ...promptMetadata,
      snapshot: result.snapshot, bindings, attachments: result.attachments });
    root.activeVariant = root.variants.length - 1;
    Object.assign(message.extra, buildSillyTavernAttachmentExtra(result.attachments));
    const messages = parsed.messages.slice();
    messages[current.index] = message;
    await write(current.filePath, parsed.header, messages);
    return { totalMessages: messages.length, message: toCompactClientMessage(message, current.index), imageSwipe: true };
  }
  if (!Array.isArray(message.swipes)) message.swipes = [''];
  if (!Array.isArray(message.swipe_info)) message.swipe_info = [];
  // Archive the original batch before the first variant is added.
  if (!message.swipe_info[0]?.extra?.nexustavern?.plugin) {
    message.swipe_info[0] = { send_date: message.send_date, extra: structuredClone(message.extra) };
  }
  const plugin = { version: 1, id: 'comfyui', messageId: context.messageId, variantId: randomUUID(),
    requestId, jobId: result.jobId, promptId: result.promptId, prompts, ...promptMetadata, snapshot: result.snapshot, bindings };
  const extra = { ...buildSillyTavernAttachmentExtra(result.attachments), nexustavern: { plugin } };
  message.swipes.push('');
  message.swipe_id = message.swipes.length - 1;
  message.swipe_info.push({ send_date: new Date().toISOString(), extra });
  const messages = parsed.messages.slice();
  messages[current.index] = message;
  await write(current.filePath, parsed.header, messages);
  return { totalMessages: messages.length, message: toCompactClientMessage(message, current.index), imageSwipe: true };
}

export async function selectComfyImageVariant(characterAvatar, chatFileName, messageId, variantIndex,
  { resolve = resolveChatFilePath, read = readParsedJsonlChat, write = writeParsedJsonlChat, backup = ensureChatBackup } = {}) {
  const context = readComfySwipeContext(characterAvatar, chatFileName, messageId, { resolve, read });
  if (!context.inline) throw new Error('Inline image variants are required.');
  if (activeSwipes.has(`${context.filePath.toLowerCase()}::${context.messageId}`)) {
    throw new Error('This image message is already generating a variant.');
  }
  const parsed = read(context.filePath);
  const message = structuredClone(parsed.messages[context.index]);
  const root = resolveComfyMessageImages(message);
  if (!Number.isInteger(variantIndex) || !root.variants?.[variantIndex]) throw new Error('Invalid image variant.');
  await backup(context.filePath, context.chatFolder, false);
  root.activeVariant = variantIndex;
  Object.assign(message.extra, buildSillyTavernAttachmentExtra(root.variants[variantIndex].attachments));
  const messages = parsed.messages.slice();
  messages[context.index] = message;
  await write(context.filePath, parsed.header, messages);
  return { totalMessages: messages.length, message: toCompactClientMessage(message, context.index) };
}