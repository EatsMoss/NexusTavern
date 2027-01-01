import { createComfyStore } from './comfyStore.js';
import { toolsStore } from './toolsStore.js';
import { connectComfy } from './comfyClient.js';
import { createComfyExecution } from './comfyExecution.js';
import { requestGenerationReview } from './generationReview.js';
import { createGenerateImageTool } from '../../src/core/tools/imageTool.js';
import { createToolRegistry } from '../../src/core/tools/registry.js';
import { prepareComfyPrompts, buildComfyGenerationSnapshot } from '../../src/core/comfyui/generation.js';
import { resolveComfySettings } from '../../src/core/comfyui/fields.js';
import { inspectComfyDependencies } from '../../src/core/comfyui/workflow.js';
import { saveComfyChatMessage } from './comfyChatMessages.js';
import { randomInt } from 'node:crypto';
import { prepareComfySwipeConfig } from '../../src/core/comfyui/swipes.js';
import { saveComfyImageSwipe } from './comfyImageSwipes.js';
import { resolveComfyDimensions } from '../../src/core/comfyui/presentation.js';
import { applyComfyAspectRatio, describeComfyAspectRatio } from '../../src/core/comfyui/aspectRatio.js';
import { createComfyJobStore } from './comfyJobStore.js';
import { captureComfyJobTarget } from './comfyJobRecovery.js';

export async function createComfyToolRuntime({ requestId, characterAvatar, chatFileName, mode, persist, onEvent, imageSwipe = null, textSwipeImages = [],
  tools = toolsStore, store = createComfyStore(), connect = connectComfy,
  execution = createComfyExecution(), review = requestGenerationReview, saveMessage = saveComfyChatMessage,
  jobStore = createComfyJobStore(), captureTarget = captureComfyJobTarget } = {}) {
  const empty = { registry: createToolRegistry(), handlers: new Map(), sideEffectsStarted: false };
  // A text swipe needs no ComfyUI connection, settings, review, or executable image tool.
  if (mode === 'swipe' && textSwipeImages.length) return { ...empty, textSwipeImages };
  const global = await tools.read();
  if (!global.enabled || !requestId || !characterAvatar || !chatFileName || !persist
    || !['reply', 'swipe', 'continue'].includes(mode)) return empty;
  let config = await store.read();
  if (config.enabled !== true || config.useFunctionTool !== true || !config.imported?.prompt) return empty;
  let connection;
  try {
    connection = await connect(config.address, config.imported);
    if (imageSwipe) config = prepareComfySwipeConfig(config, imageSwipe.plugin, connection.definitions, randomInt);
    const settings = resolveComfySettings(config.imported, config.workflowSettings);
    buildComfyGenerationSnapshot(config.imported, connection.definitions, settings, { positive: 'Validation', negative: '' });
  } catch {
    onEvent({ type: 'image_status', status: 'unavailable' });
    return empty;
  }
  const ratioOptions = describeComfyAspectRatio(config.imported, connection.definitions)?.options.map((option) => option.value) || [];
  const runtime = { registry: createToolRegistry([createGenerateImageTool(config.promptInstruction, ratioOptions)]), handlers: new Map(),
    promptInstruction: config.promptInstruction || '', sideEffectsStarted: false, imageMessages: [],
    imageSwipe, regeneratePrompt: false };
  runtime.handlers.set('generate_image', async (args, { signal }) => {
    const savedPrompts = imageSwipe && !runtime.regeneratePrompt ? imageSwipe.plugin.prompts : null;
    const generationConfig = applyComfyAspectRatio(config, connection.definitions, imageSwipe ? null : args.aspect_ratio);
    const snapshot = buildComfyGenerationSnapshot(generationConfig.imported, connection.definitions, generationConfig.workflowSettings, savedPrompts || prepareComfyPrompts(args, config.prefixes));
    if (inspectComfyDependencies({ prompt: snapshot }, connection.definitions).some((issue) => ['node', 'option'].includes(issue.kind))) {
      onEvent({ type: 'image_status', status: 'unavailable' });
      return { status: 'failed', code: 'workflow_unavailable' };
    }
    let prompts = savedPrompts || prepareComfyPrompts(args, config.prefixes);
    if (!imageSwipe && config.reviewPromptBeforeGeneration === true) {
      prompts = await review(requestId, prompts, {
        negativeAvailable: Boolean(resolveComfySettings(config.imported, config.workflowSettings).bindings.negative), signal, onEvent,
      });
      if (!prompts) return { status: 'cancelled' };
    }
    signal.throwIfAborted();
    runtime.sideEffectsStarted = true;
    const dimensions = resolveComfyDimensions({ prompt: snapshot })[0];
    const aspectRatio = dimensions?.width > 0 && dimensions?.height > 0 ? dimensions.width / dimensions.height : 1;
    const reply = runtime.beginImage?.({ aspectRatio }) || {};
    const bindings = resolveComfySettings(generationConfig.imported, generationConfig.workflowSettings).bindings;
    let checkpoint = null;
    let downloaded = false;
    try {
      const result = await execution.run({ config: generationConfig, definitions: connection.definitions, prompts,
        avatarOrFolder: characterAvatar, signal,
        onCheckpoint: async (record) => {
          const target = checkpoint?.target || captureTarget({ characterAvatar, chatFileName, requestId, reply, imageSwipe, bindings });
          checkpoint = await jobStore.write({ ...record, target });
        },
        onStatus: (event) => onEvent({ type: 'image_status', ...event }) });
      downloaded = true;
      if (checkpoint) checkpoint = await jobStore.write({ ...checkpoint, result });
      const saved = imageSwipe
        ? await saveComfyImageSwipe({ characterAvatar, chatFileName, context: imageSwipe, requestId, result, bindings })
        : await saveMessage({ characterAvatar, chatFileName, requestId, result, bindings, reply });
      runtime.imageMessages.push(saved);
      if (checkpoint) await jobStore.remove(checkpoint.jobId);
      onEvent({ type: 'image_message', ...saved });
      // Only the authorized client receives the local message; providers receive a count.
      return { status: 'completed', image_count: result.attachments.length };
    } catch (error) {
      if (checkpoint && !downloaded) {
        try { await jobStore.remove(checkpoint.jobId); }
        catch { onEvent({ type: 'image_status', status: 'checkpoint_cleanup_failed' }); }
      }
      if (signal.aborted || error.name === 'AbortError') throw error;
      onEvent({ type: 'image_status', status: 'failed' });
      return { status: 'failed', code: 'image_generation_failed' };
    }
  });
  return runtime;
}