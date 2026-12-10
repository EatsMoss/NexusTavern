import { buildToolContinuation } from '../tools/protocols.js';

/** Resolve only confirmed images linked to this reply within the same user turn. */
export function resolveComfyTextSwipeImages(messages, replyIndex) {
  const reply = messages?.[replyIndex];
  if (!reply || reply.is_user || reply.is_system) return [];
  const root = reply.extra?.nexustavern?.plugin;
  if (root?.id === 'comfyui') {
    return [];
  }
  const ids = reply.swipe_info?.[reply.swipe_id || 0]?.extra?.nexustavern?.imageReply?.messageIds
    ?? reply.extra?.nexustavern?.imageReply?.messageIds;
  if (!Array.isArray(ids) || !ids.length) return [];
  const images = [];
  for (let index = replyIndex - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message.is_user) break;
    if (!message.is_system) continue;
    const plugin = message.swipe_info?.[message.swipe_id || 0]?.extra?.nexustavern?.plugin
      ?? message.extra?.nexustavern?.plugin;
    if (plugin?.id !== 'comfyui' || !ids.includes(plugin.messageId)) continue;
    if (!plugin.jobId || !plugin.promptId || !plugin.variantId) continue;
    const extra = message.swipe_info?.[message.swipe_id || 0]?.extra ?? message.extra;
    const count = Array.isArray(extra?.media) ? extra.media.filter((media) => media.type === 'image').length : 0;
    if (!count) continue;
    images.unshift({ messageId: plugin.messageId, imageCount: count });
  }
  return images;
}

/** Resume the successful operation, not a new image request; never include prompts or paths. */
export function applyComfyTextSwipeResults(payload, protocol, images) {
  if (!images?.length) return payload;
  const calls = images.map((image, index) => ({ id: `completed-image-${index}`, name: 'generate_image', arguments: {} }));
  const turn = { text: '', calls,
    blocks: calls.map((call) => ({ type: 'tool_use', id: call.id, name: call.name, input: call.arguments })),
    parts: calls.map((call) => ({ functionCall: { name: call.name, args: call.arguments } })),
  };
  const results = calls.map((call, index) => ({ id: call.id,
    output: { status: 'completed', image_count: images[index].imageCount } }));
  const conversation = payload[protocol === 'gemini' ? 'contents' : 'messages'];
  // Keep a configured Anthropic assistant prefill at the end of the conversation.
  const prefill = protocol === 'anthropic' && conversation.at(-1)?.role === 'assistant' ? conversation.pop() : null;
  conversation.push(...buildToolContinuation(protocol, turn, results));
  if (prefill) conversation.push(prefill);
  return payload;
}