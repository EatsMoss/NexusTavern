import { resolveActiveGenerationTarget, getApiHubState } from './apiHubStore.js';
import { openUpstreamStreamWithFailover, readUpstreamSseBody } from './llmProviderAdapters.js';
import { generationFail, PluginGenerationError } from '../../src/core/plugins/generationContracts.js';
import { resolveModelCapabilities } from '../../src/core/models/modelCapabilities.js';

export function listPluginGenerationTargets(hub = getApiHubState()) {
  return (hub.connections || []).flatMap((connection) => (connection.models || []).map((model) => ({
    connectionId: connection.id, modelId: model.id, label: `${connection.name} / ${model.name || model.id}`,
    connectionName: connection.name, protocol: model.protocol || connection.protocol || 'openai', modelName: model.name || model.id,
    current: connection.id === hub.activeConnectionId && model.id === hub.activeModelId,
  })));
}

/** No prompt compiler, preset, memory, tools, chat persistence or global selection mutation. */
export async function runPluginGenerationProvider(request, signal, emit, {
  resolveTarget = resolveActiveGenerationTarget, open = openUpstreamStreamWithFailover, read = readUpstreamSseBody,
} = {}) {
  let target;
  try { target = resolveTarget({ connectionId: request.connectionId, modelId: request.modelId }); }
  catch { generationFail('PLUGIN_GENERATION_NO_CONNECTION'); }
  if (target.connectionId !== request.connectionId || target.modelId !== request.modelId) generationFail('PLUGIN_GENERATION_NO_CONNECTION');
  const caps = resolveModelCapabilities({ modelId: target.upstreamModelId, protocol: target.protocol, routeId: target.routeId });
  if (request.temperature !== undefined && (caps.supported?.temperature === false || caps.samplers?.temperature === false || request.temperature > (caps.maxTemperature ?? 2))
    || request.stop?.length && /^(?:o1|o3|o4|gpt-5)(?:[-_.]|$)/i.test(target.upstreamModelId)) generationFail('PLUGIN_GENERATION_UNSUPPORTED');
  const messages = [...(request.instruction ? [{ role: 'system', content: request.instruction }] : []), ...request.messages];
  let payload;
  const tuning = { ...(request.temperature !== undefined ? { temperature: request.temperature } : {}) };
  if (target.protocol === 'openai') {
    payload = { model: target.upstreamModelId, messages,
      ...(/^(?:o1|o3|o4|gpt-5)(?:[-_.]|$)/i.test(target.upstreamModelId) ? { max_completion_tokens: request.maxTokens } : { max_tokens: request.maxTokens }), stream: request.stream,
      ...tuning, ...(request.stop?.length ? { stop: request.stop } : {}), ...(request.stream ? { stream_options: { include_usage: true } } : {}) };
  } else if (target.protocol === 'anthropic') {
    payload = { model: target.upstreamModelId, system: messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n'),
      messages: messages.filter((m) => m.role !== 'system'), max_tokens: request.maxTokens, stream: request.stream,
      ...tuning, ...(request.stop?.length ? { stop_sequences: request.stop } : {}) };
  } else if (target.protocol === 'gemini') {
    payload = { contents: messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
      systemInstruction: { parts: [{ text: messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n') }] },
      generationConfig: { maxOutputTokens: request.maxTokens, ...tuning, ...(request.stop?.length ? { stopSequences: request.stop } : {}) } };
  } else generationFail('PLUGIN_GENERATION_UNSUPPORTED');
  Object.defineProperty(payload, '_upstreamStream', { value: request.stream });
  let finishReason = null;
  let reportedUsage = null;
  try {
    const opened = await open(target, payload, signal, '', { serverManagedTimeout: true });
    const response = opened.res;
    let result;
    try { result = await read({ res: response, protocol: target.protocol, signal, emitReasoning() {},
      inlineSplitter: { push(text) { emit(text); } }, onPayload(json) {
        const usage = json.usage ?? json.usageMetadata;
        if (usage && typeof usage === 'object') {
          reportedUsage = Object.fromEntries(['prompt_tokens', 'completion_tokens', 'total_tokens', 'input_tokens', 'output_tokens',
            'promptTokenCount', 'candidatesTokenCount', 'totalTokenCount', 'thoughtsTokenCount', 'cachedContentTokenCount']
            .filter((key) => Number.isSafeInteger(usage[key]) && usage[key] >= 0).map((key) => [key, usage[key]]));
        }
        const reason = json.choices?.[0]?.finish_reason ?? json.candidates?.[0]?.finishReason ?? json.delta?.stop_reason ?? json.stop_reason;
        if (reason) finishReason = String(reason);
      } }); } finally { signal.removeEventListener('abort', opened.onExternalAbort); }
    signal.throwIfAborted();
    if (!finishReason) generationFail('PLUGIN_GENERATION_INTERRUPTED');
    return { finishReason, tokenUsage: result.tokenUsage ?? reportedUsage };
  } catch (error) {
    if (signal.aborted) generationFail('PLUGIN_GENERATION_CANCELLED');
    if (error instanceof PluginGenerationError) throw error;
    const status = error.httpStatus ?? error.status;
    generationFail(status === 401 || status === 403 ? 'PLUGIN_GENERATION_DENIED'
      : status === 429 ? 'PLUGIN_GENERATION_PROVIDER_LIMIT'
        : status === 413 || /context.*(?:length|limit)|too many tokens/i.test(error.message || '') ? 'PLUGIN_GENERATION_CONTEXT'
          : 'PLUGIN_GENERATION_INTERRUPTED');
  }
}