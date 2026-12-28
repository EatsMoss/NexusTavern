import path from 'node:path';
import { resolveChatFilePath, readParsedJsonlChat } from './chatJsonlCodec.js';
import { pluginHistoryRevision } from './pluginHistory.js';
import { pluginChatEvents } from './pluginChatEvents.js';

/** Observe the canonical generation boundary; never include prompt/output or provider credentials. */
export async function observePluginChatGeneration(options, run, {
  resolve = resolveChatFilePath, read = readParsedJsonlChat, events = pluginChatEvents,
} = {}) {
  let file;
  if (options.persist !== false && options.characterAvatar && options.chatFileName && !options.messagesOverride) {
    // Observation must not replace the native generation owner's diagnostics.
    try { file = resolve(options.characterAvatar, options.chatFileName, false).filePath; } catch { /* Native owner validates. */ }
  }
  const publish = (type) => {
    if (!file) return;
    try {
      const parsed = read(file); if (!parsed) return;
      const key = process.platform === 'win32' ? path.resolve(file).toLowerCase() : path.resolve(file);
      events.publish(key, type, pluginHistoryRevision(parsed.messages), { type: 'app' });
    } catch { /* A metadata observer must not fail or retry a paid generation. */ }
  };
  publish('generation.started');
  try {
    const result = await run(options);
    publish(options.signal?.aborted || result?.stopped || result?.abortedBeforeStart ? 'generation.cancelled' : 'generation.completed');
    return result;
  } catch (error) {
    publish(options.signal?.aborted || error?.name === 'AbortError' ? 'generation.cancelled' : 'generation.failed');
    throw error;
  }
}