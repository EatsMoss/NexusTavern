import { extractMessageAttachments } from './chatJsonlCodec.js';
import { resolveComfyMessageImages } from '../../src/core/comfyui/messageImages.js';

export function isComfyImageMessage(message) {
  return resolveComfyMessageImages(message)?.id === 'comfyui' || message?.plugin?.id === 'comfyui';
}

/** Select only the active reply and image variant, never an archived batch. */
export function resolvePromptAttachments(message) {
  const plugin = resolveComfyMessageImages(message);
  if (!message.is_system && plugin === null) return [];
  if (!message.is_system && plugin?.id === 'comfyui') {
    const variant = plugin.variants?.[plugin.activeVariant || 0];
    if (Array.isArray(variant?.attachments)) return variant.attachments;
    if (Array.isArray(plugin.variants)) return [];
  }
  if (Array.isArray(message.attachments)) return message.attachments;
  return extractMessageAttachments(message, message.swipe_info?.[message.swipe_id || 0]);
}