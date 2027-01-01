/** Explicit per-reply snapshots override the legacy message-level image batch. */
export function resolveComfyMessageImages(message) {
  const swipe = message.swipe_info?.[message.swipe_id || 0];
  const metadata = swipe?.extra?.nexustavern;
  return metadata && Object.hasOwn(metadata, 'plugin') ? metadata.plugin : message.extra?.nexustavern?.plugin;
}

/** Snapshot image batches before creating a new complete reply swipe. */
export function archiveComfyMessageImages(message) {
  const plugin = resolveComfyMessageImages(message);
  if (message.is_system || plugin?.id !== 'comfyui') return;
  const index = message.swipe_id || 0;
  message.swipe_info ||= [];
  const info = message.swipe_info[index] ||= { send_date: message.send_date, extra: {} };
  info.extra ||= {};
  info.extra.nexustavern = { ...info.extra.nexustavern, plugin: structuredClone(plugin) };
}