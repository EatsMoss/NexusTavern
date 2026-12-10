import { randomUUID } from 'node:crypto';
import { readComfySwipeContext } from './comfyImageSwipes.js';
import { resolveChatFilePath, readParsedJsonlChat, writeParsedJsonlChat, toCompactClientMessage } from './chatJsonlCodec.js';
import { ensureChatBackup } from './chatAttachmentsAndBackups.js';
import { validateComfyFinalPrompts } from '../../src/core/comfyui/generation.js';
import { resolveComfyMessageImages } from '../../src/core/comfyui/messageImages.js';
import { withChatMutation } from './chatMutationQueue.js';

/** Save the selected image variant's next-generation prompt without changing its batch. */
export async function saveComfyImagePrompt({ characterAvatar, chatFileName, messageId, variantId, positivePrompt },
  { resolve = resolveChatFilePath, read = readParsedJsonlChat, write = writeParsedJsonlChat, backup = ensureChatBackup } = {}) {
  if (typeof variantId !== 'string' || !variantId || variantId.length > 100) throw new Error('Invalid image variant identifier.');
  validateComfyFinalPrompts({ positive: positivePrompt, negative: '' });
  const context = readComfySwipeContext(characterAvatar, chatFileName, messageId, { resolve, read });
    return await withChatMutation(context.filePath, async () => {
      await backup(context.filePath, context.chatFolder, false);
      const current = readComfySwipeContext(characterAvatar, chatFileName, messageId, { resolve, read });
      const parsed = read(current.filePath);
      const message = structuredClone(parsed.messages[current.index]);
      const root = resolveComfyMessageImages(message);
      const active = current.inline ? root.variants?.[root.activeVariant || 0] || root
        : message.swipe_info?.[message.swipe_id || 0]?.extra?.nexustavern?.plugin || root;
      const plugin = active.variantId === variantId ? active
        : active.generatedFromVariantId === variantId
          ? (current.inline ? root.variants : message.swipe_info?.map((swipe) => swipe.extra?.nexustavern?.plugin))
            ?.find((variant) => variant?.variantId === variantId) : null;
      if (!plugin) throw new Error('The selected image variant changed. Reopen its prompt before editing.');
      plugin.prompts = { ...plugin.prompts, positive: positivePrompt };
      plugin.promptEditRevision = randomUUID();
      if (active !== plugin) {
        active.prompts = { ...active.prompts, positive: positivePrompt };
        active.promptEditRevision = plugin.promptEditRevision;
      }
      const messages = parsed.messages.slice();
      messages[current.index] = message;
      await write(current.filePath, parsed.header, messages);
      return { totalMessages: messages.length, message: toCompactClientMessage(message, current.index) };
    });
}