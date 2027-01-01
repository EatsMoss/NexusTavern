import { performance } from 'node:perf_hooks';
import { readComfySwipeContext, acquireComfySwipe } from './comfyImageSwipes.js';
import { createComfyToolRuntime } from './comfyToolRuntime.js';
import { compileChatPrompt } from './promptCompiler.js';
import { resolveActiveGenerationTarget } from './apiHubStore.js';
import { resolveModelCapabilities } from './modelCapabilities.js';
import { buildProviderRequestPayload } from './llmProviderAdapters.js';
import { createToolExecution, sumToolTurnUsage } from './toolExecution.js';
import { createToolTurnTransport } from './toolTurnTransport.js';
import { finalizeAndPersistStreamResponse } from './llmResponsePersistence.js';
import { forceComfyImageCall, createSavedImageToolTurn } from '../../src/core/comfyui/swipes.js';
import { createInlineThinkSplitter } from './llmReasoningParser.js';

/** Regenerate an image variant in the existing session without touching its reply. */
export async function streamComfyImageSwipe({ requestId, characterAvatar, chatFileName, imageMessageId,
  presetOverride, personaAvatar, connectionId, modelId, signal, onEvent, persist = true }, {
  readContext = readComfySwipeContext, acquire = acquireComfySwipe, createRuntime = createComfyToolRuntime,
  resolveTarget = resolveActiveGenerationTarget, compile = compileChatPrompt,
  buildPayload = buildProviderRequestPayload, createTransport = createToolTurnTransport,
  finalize = finalizeAndPersistStreamResponse,
} = {}) {
  if (!persist) throw new Error('Image variants require a saved chat.');
  const context = readContext(characterAvatar, chatFileName, imageMessageId);
  const release = acquire(context);
  try {
    const started = performance.now();
    const genStartedIso = new Date().toISOString();
    const runtime = await createRuntime({ requestId, characterAvatar, chatFileName, mode: 'reply', persist, onEvent, imageSwipe: context });
    if (!runtime.registry.list().length) throw new Error('The ComfyUI image tool is unavailable.');
    if (context.inline) {
      const output = await runtime.handlers.get('generate_image')({}, { signal });
      if (output.status !== 'completed' || !runtime.imageMessages.length) throw new Error('The image variant was not generated.');
      const saved = runtime.imageMessages.at(-1);
      const done = { type: 'done', mode: 'image_swipe', imageSwipe: true, ...saved };
      onEvent(done);
      return done;
    }
    const target = resolveTarget({ connectionId, modelId });
    const compiled = compile({ characterAvatar, chatFileName, presetOverride, personaAvatar,
      historyEndExclusiveIndex: context.index, targetModel: target,
      applicationToolDefinitions: runtime.registry.list(), imagePromptInstruction: runtime.promptInstruction });
    const caps = resolveModelCapabilities({ modelId: target.upstreamModelId, protocol: target.protocol,
      routeId: target.routeId, connectionType: target.connectionType });
    const payload = buildPayload(target, compiled, caps, false);
    let text = '';
    let reasoning = '';
    const emitReasoning = (delta) => { if (!context.hasReply) reasoning += delta; };
    let splitter = createInlineThinkSplitter({ onText: (delta) => { if (!context.hasReply) text += delta; }, onReasoning: emitReasoning });
    const transport = createTransport({ target, customHeaders: compiled.samplers.custom_include_headers,
      pushText: (delta) => splitter.push(delta), emitReasoning });
    let first = true;
    const execution = createToolExecution({ registry: runtime.registry, handlers: runtime.handlers, timeoutMs: 900000, maxCalls: 1 });
    const result = await execution.run({ protocol: target.protocol, payload, enabled: true, signal,
      stopAfterTools: () => context.hasReply && runtime.imageMessages.length > 0,
      requestTurn: async (options) => {
        if (first) {
          first = false;
          if (!runtime.regeneratePrompt) return createSavedImageToolTurn(target.protocol, context.plugin.prompts);
          forceComfyImageCall(options.payload, target.protocol);
        }
        // Preserve provider transport settings across JSON-compatible conversation clones.
        for (const key of ['_upstreamStream', '_cacheBreakpointsCount']) {
          if (Object.hasOwn(payload, key)) Object.defineProperty(options.payload, key, { value: payload[key], configurable: true });
        }
        try { return await transport(options); }
        finally {
          splitter.finish();
          splitter = createInlineThinkSplitter({ onText: (delta) => { if (!context.hasReply) text += delta; }, onReasoning: emitReasoning });
        }
      } });
    if (!runtime.imageMessages.length) throw new Error('The image variant was not generated.');
    const done = await finalize({
      attemptResult: { generatedText: context.hasReply ? '' : text, generatedReasoning: context.hasReply ? '' : reasoning,
        stoppedByUser: false, imageMessages: runtime.imageMessages, genStartedIso, genFinishedIso: new Date().toISOString(),
        durationMs: Math.max(1, Math.round(performance.now() - started)),
        tokenUsage: sumToolTurnUsage([...result.transcript.map((entry) => entry.turn), result.turn]) },
      characterAvatar, chatFileName, compiled, normalizedMode: 'reply', resolvedIdx: null,
      baseContinueText: '', persist, activeTarget: target, fallbackInfo: null,
    });
    onEvent({ ...done, imageSwipe: true });
    return done;
  } finally { release(); }
}