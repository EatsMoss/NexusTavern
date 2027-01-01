import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { createComfyJobStore } from './comfyJobStore.js';
import { createComfyExecution } from './comfyExecution.js';
import { resolveChatFilePath, readParsedJsonlChat } from './chatJsonlCodec.js';
import { saveComfyChatMessage } from './comfyChatMessages.js';
import { readComfySwipeContext, saveComfyImageSwipe, acquireComfySwipe } from './comfyImageSwipes.js';
import { recordConsoleLog } from './consoleLogger.js';

const fingerprint = (parsed) => createHash('sha256').update(JSON.stringify({ header: parsed.header, messages: parsed.messages })).digest('hex');

export function hasComfyJobResult(parsed, jobId) {
  const contains = (plugin) => plugin?.id === 'comfyui'
    && (plugin.jobId === jobId || plugin.variants?.some((variant) => variant.jobId === jobId));
  return parsed.messages.some((message) => contains(message.extra?.nexustavern?.plugin)
    || message.swipe_info?.some((swipe) => contains(swipe.extra?.nexustavern?.plugin)));
}

export function captureComfyJobTarget({ characterAvatar, chatFileName, requestId, reply, imageSwipe, bindings },
  { resolve = resolveChatFilePath, read = readParsedJsonlChat } = {}) {
  const parsed = read(resolve(characterAvatar, chatFileName).filePath);
  if (!parsed) throw new Error('The original image generation chat no longer exists.');
  return { characterAvatar, chatFileName, requestId, fingerprint: fingerprint(parsed), bindings,
    reply: { name: reply?.name, reasoning: reply?.reasoning, index: reply?.index, newReplySwipe: reply?.newReplySwipe },
    imageSwipe: imageSwipe ? { messageId: imageSwipe.messageId, plugin: { variantId: imageSwipe.plugin.variantId } } : null };
}

export function inspectComfyJobTarget(record, { resolve = resolveChatFilePath, read = readParsedJsonlChat } = {}) {
  const target = record.target;
  if (!target || typeof target.characterAvatar !== 'string' || target.characterAvatar !== record.avatarOrFolder
    || typeof target.chatFileName !== 'string' || !target.chatFileName
    || typeof target.requestId !== 'string' || !target.requestId
    || !/^[0-9a-f]{64}$/.test(target.fingerprint || '')) throw new Error('Invalid ComfyUI recovery target.');
  const parsed = read(resolve(target.characterAvatar, target.chatFileName).filePath);
  if (!parsed) throw new Error('The original image generation chat no longer exists.');
  if (hasComfyJobResult(parsed, record.jobId)) return 'saved';
  if (fingerprint(parsed) !== target.fingerprint) throw new Error('The original chat changed during image recovery.');
  return 'pending';
}

function report(status, jobId = '') {
  recordConsoleLog({ category: 'system', level: status === 'completed' ? 'success' : 'warn',
    scope: 'ComfyUI', title: `Image recovery: ${status}`, summary: jobId ? `Job ${jobId}` : 'Private checkpoint storage',
    silentTerminal: true });
}

/** Recover only acknowledged GPU work; never invoke the LLM or submit a prompt. */
export async function recoverComfyJobs({ store = createComfyJobStore(), execution = createComfyExecution(),
  inspect = inspectComfyJobTarget, saveMessage = saveComfyChatMessage, saveSwipe = saveComfyImageSwipe,
  readSwipe = readComfySwipeContext, acquireSwipe = acquireComfySwipe, onReport = report,
  retryIntervalMs = 3000, signal } = {}) {
  const records = await store.list({ onInvalid: (jobId) => onReport('invalid_checkpoint', jobId) });
  const remaining = records.slice();
  async function worker() {
    while (remaining.length && !signal?.aborted) {
      let record = remaining.shift();
      const { jobId } = record;
      let release = () => {};
      try {
        if (inspect(record) === 'saved') {
          await store.remove(jobId);
          onReport('already_saved', jobId);
          continue;
        }
        if (!record.promptId || (!record.result && record.expiresAt <= Date.now())) {
          await store.remove(jobId);
          onReport(record.promptId ? 'expired' : 'unconfirmed', jobId);
          continue;
        }
        const target = record.target;
        if (target.imageSwipe) release = acquireSwipe(readSwipe(target.characterAvatar, target.chatFileName, target.imageSwipe.messageId));
        onReport('resuming', jobId);
        let attemptedPersistence = false;
        while (!signal?.aborted && (Date.now() < record.expiresAt || (record.result && !attemptedPersistence))) {
          try {
            if (inspect(record) === 'saved') break;
            const result = record.result || await execution.run({ resume: record, signal });
            record = await store.write({ ...record, result });
            attemptedPersistence = true;
            if (inspect(record) === 'saved') break;
            const input = { characterAvatar: target.characterAvatar, chatFileName: target.chatFileName,
              requestId: target.requestId, result, bindings: target.bindings };
            if (target.imageSwipe) await saveSwipe({ ...input, context: target.imageSwipe });
            else await saveMessage({ ...input, reply: { ...target.reply, preserveText: true } });
            break;
          } catch (error) {
            if (signal?.aborted) throw error;
            // A changed/deleted target must never be overwritten, even after a retry.
            inspect(record);
            onReport('waiting_to_retry', jobId);
            await delay(Math.max(1, Math.min(retryIntervalMs, record.expiresAt - Date.now())), undefined, { signal });
          }
        }
        if (signal?.aborted) continue;
        const saved = inspect(record) === 'saved';
        if (!saved && record.result) {
          onReport('persistence_pending', jobId);
          continue;
        }
        await store.remove(jobId);
        onReport(saved ? 'completed' : 'expired', jobId);
      } catch {
        // Keep rejected checkpoints for diagnosis, without exposing graph/prompts in logs.
        onReport(signal?.aborted ? 'paused' : 'target_unavailable', jobId);
      } finally { release(); }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, records.length) }, () => worker()));
}