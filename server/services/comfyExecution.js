import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { createComfyTransport } from './comfyTransport.js';
import { saveChatAttachments } from './chatAttachmentsAndBackups.js';
import { validatePngBuffer } from './pngCodec.js';
import { buildComfyGenerationSnapshot } from '../../src/core/comfyui/generation.js';
import { inspectComfyDependencies } from '../../src/core/comfyui/workflow.js';
import { observeComfyProgress } from './comfyProgress.js';
import { validateComfyJob } from './comfyJobStore.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function imageReference(value) {
  if (!value || typeof value.filename !== 'string' || !value.filename || value.filename.length > 255
    || /[<>:"/\\|?*\x00-\x1f]/.test(value.filename) || value.filename.startsWith('.')
    || !/\.png$/i.test(value.filename) || !['output', 'temp'].includes(value.type)) {
    throw new Error('ComfyUI returned an invalid image reference.');
  }
  const subfolder = value.subfolder ?? '';
  if (typeof subfolder !== 'string' || subfolder.length > 1024 || /[<>:"\\|?*\x00-\x1f]/.test(subfolder)
    || (subfolder && subfolder.split('/').some((part) => !part || part === '.' || part === '..'))) {
    throw new Error('ComfyUI returned an invalid image subfolder.');
  }
  return { filename: value.filename, subfolder, type: value.type };
}

async function cancelOwnJob(transport, promptId) {
  try {
    const result = await transport.request(`api/jobs/${promptId}/cancel`, { body: {}, allowNotFound: true });
    if (result !== null) return result.cancelled === true ? 'cancelled' : 'not_running';
    // Older servers can safely remove a pending job, but cannot atomically interrupt one.
    await transport.request('queue', { body: { delete: [promptId] }, raw: true });
    return 'pending_deleted_running_not_interrupted';
  } catch { return 'unconfirmed'; }
}

export function createComfyExecution({ fetchImpl = fetch, saveAttachments = saveChatAttachments,
  pollIntervalMs = 1000, timeoutMs = 600000, requestTimeoutMs = 10000,
  maxImageBytes = 20 * 1024 * 1024, maxTotalBytes = 80 * 1024 * 1024, maxImages = 16,
  maxPollFailures = 3, observeProgress = observeComfyProgress } = {}) {
  for (const limit of [pollIntervalMs, timeoutMs, requestTimeoutMs, maxImageBytes, maxTotalBytes, maxImages, maxPollFailures]) {
    if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('Invalid ComfyUI execution limit.');
  }
  return {
    async run({ config, definitions, prompts, avatarOrFolder, signal, onStatus = () => {},
      resume = null, onCheckpoint = async () => {} }) {
      signal?.throwIfAborted();
      const restored = resume ? validateComfyJob(resume) : null;
      if (restored && (!restored.promptId || restored.expiresAt <= Date.now())) {
        throw new Error('The ComfyUI job is unconfirmed or expired and cannot be resumed.');
      }
      if (restored) {
        avatarOrFolder = restored.avatarOrFolder;
        prompts = restored.prompts;
      }
      if (!avatarOrFolder || typeof avatarOrFolder !== 'string') throw new Error('A chat attachment destination is required.');
      if (!restored && (config?.enabled !== true || config?.useFunctionTool !== true)) throw new Error('ComfyUI function tool is disabled.');
      const snapshot = restored?.snapshot || buildComfyGenerationSnapshot(config.imported, definitions, config.workflowSettings, prompts);
      if (!restored && inspectComfyDependencies({ prompt: snapshot }, definitions).some((issue) => ['node', 'option'].includes(issue.kind))) {
        throw new Error('The workflow has unavailable nodes or input values.');
      }
      const address = restored?.address || config.address;
      const transport = createComfyTransport(address, { fetchImpl, requestTimeoutMs });
      const jobId = restored?.jobId || randomUUID();
      const clientId = restored?.clientId || randomUUID();
      const createdAt = restored?.createdAt ?? Date.now();
      const expiresAt = restored?.expiresAt ?? createdAt + timeoutMs;
      const deadline = AbortSignal.timeout(Math.max(1, expiresAt - Date.now()));
      const operationSignal = signal ? AbortSignal.any([signal, deadline]) : deadline;
      let promptId = restored?.promptId || null;
      const checkpoint = () => onCheckpoint(validateComfyJob({ version: 1, jobId, clientId, promptId,
        address, createdAt, expiresAt, avatarOrFolder, snapshot, prompts }));
      const emit = (status, extra = {}) => onStatus({ jobId, promptId, status, ...extra });
      const stopProgress = await observeProgress({ address, clientId, signal: operationSignal,
        getPromptId: () => promptId, onProgress: (progress) => emit('running', { progress }) });
      try {
        if (!restored) {
          await checkpoint();
          operationSignal.throwIfAborted();
          emit('submitting');
          // Never retry POST /prompt: a lost acknowledgement may already have queued GPU work.
          const submitted = await transport.request('prompt', {
            signal: operationSignal, body: { prompt: snapshot, client_id: clientId },
          });
          if (!UUID.test(submitted?.prompt_id || '')) throw new Error('ComfyUI returned an invalid prompt ID.');
          promptId = submitted.prompt_id;
          await checkpoint();
        }
        emit('queued');
        let failures = 0;
        let state = 'queued';
        let history;
        while (!history) {
          operationSignal.throwIfAborted();
          let response;
          let queue;
          try {
            response = await transport.request(`history/${promptId}`, { signal: operationSignal });
            if (!response || typeof response !== 'object' || Array.isArray(response)) throw new Error('Invalid ComfyUI history.');
            if (!Object.hasOwn(response, promptId)) queue = await transport.request('queue', { signal: operationSignal });
            failures = 0;
          } catch (error) {
            operationSignal.throwIfAborted();
            failures += 1;
            if (failures > maxPollFailures) throw error;
            emit('reconnecting');
            await delay(pollIntervalMs, undefined, { signal: operationSignal });
            continue;
          }
          if (Object.hasOwn(response, promptId)) {
            history = response[promptId];
            if (history?.prompt?.[1] !== promptId) throw new Error('ComfyUI history does not match the submitted job.');
            if (history.status?.status_str === 'error') throw new Error('ComfyUI workflow execution failed.');
            if (history.status?.completed !== true || history.status?.status_str !== 'success') throw new Error('ComfyUI returned an incomplete job result.');
          } else {
            if (!Array.isArray(queue?.queue_running) || !Array.isArray(queue?.queue_pending)) throw new Error('Invalid ComfyUI queue.');
            const next = queue.queue_running.some((item) => item?.[1] === promptId) ? 'running' : 'queued';
            if (next !== state) { state = next; emit(state); }
            await delay(pollIntervalMs, undefined, { signal: operationSignal });
          }
        }
        stopProgress();
        if (!history.outputs || typeof history.outputs !== 'object' || Array.isArray(history.outputs)) throw new Error('Invalid ComfyUI outputs.');
        const images = [];
        for (const [nodeId, output] of Object.entries(history.outputs)) {
          if (!Object.hasOwn(snapshot, nodeId)) throw new Error('ComfyUI returned an unknown output node.');
          if (output?.images !== undefined) {
            if (!Array.isArray(output.images)) throw new Error('Invalid ComfyUI image outputs.');
            images.push(...output.images.map(imageReference));
          }
        }
        const unique = [...new Map(images.map((image) => [JSON.stringify(image), image])).values()];
        if (!unique.length || unique.length > maxImages) throw new Error('ComfyUI returned no images or too many images.');
        emit('downloading');
        let total = 0;
        const attachments = [];
        for (const [index, image] of unique.entries()) {
          const query = new URLSearchParams(image);
          const buffer = await transport.request(`view?${query}`, { signal: operationSignal, raw: true, maxBytes: Math.min(maxImageBytes, maxTotalBytes - total) });
          validatePngBuffer(buffer);
          total += buffer.length;
          attachments.push({ name: `comfyui-${jobId}-${index + 1}.png`, mimeType: 'image/png', dataUrl: `data:image/png;base64,${buffer.toString('base64')}`,
            width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) });
        }
        operationSignal.throwIfAborted();
        emit('saving');
        const saved = await saveAttachments(avatarOrFolder, attachments, { reuseExisting: true });
        for (const [index, attachment] of saved.entries()) {
          attachment.width = attachments[index].width;
          attachment.height = attachments[index].height;
        }
        emit('completed', { imageCount: saved.length });
        return { jobId, promptId, attachments: saved, snapshot, prompts: structuredClone(prompts) };
      } catch (error) {
        const cancellation = restored && !operationSignal.aborted ? 'recovery_pending'
          : promptId ? await cancelOwnJob(transport, promptId) : 'not_submitted_or_unconfirmed';
        emit(operationSignal.aborted ? (signal?.aborted ? 'cancelled' : 'timed_out') : 'failed', { cancellation });
        throw error;
      } finally {
        stopProgress();
      }
    },
  };
}