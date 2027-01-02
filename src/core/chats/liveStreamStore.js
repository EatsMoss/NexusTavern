/**
 * Lightweight external store for live 60fps LLM streaming content.
 * Isolates token-by-token updates so only the single streaming ChatMessageCard
 * (and ChatViewport's pinned auto-scroll listener) updates at 60fps, avoiding
 * whole-AppShell React re-renders during generation.
 */

let currentOverlay = null;
const listeners = new Set();

function emit() {
  for (const listener of listeners) {
    listener();
  }
}

export function publishLiveStreamOverlay(overlay) {
  currentOverlay = overlay || null;
  emit();
}

export function publishLiveStreamFrame({
  mode,
  tempStreamId,
  targetMessageIndex,
  baseText = '',
  baseReasoning = '',
  streamText = '',
  streamReasoning = '',
  reasoningDurationMs = null,
  streamPhase = null,
  streamStalled = false,
  streamStatus = null,
  streamApiName = '',
  streamModelName = '',
  streamFallbackInfo = null,
  streamWorldInfoInfo = null,
}) {
  const displayBody = mode === 'continue' ? `${baseText}${streamText}` : streamText;
  const displayReasoning =
    mode === 'continue'
      ? [baseReasoning, streamReasoning].filter(Boolean).join('\n\n')
      : streamReasoning;
  const approxTok = displayBody ? Math.max(1, Math.ceil(displayBody.length / 3.8)) : 0;

  publishLiveStreamOverlay({
    mode,
    matchId: mode === 'reply' ? tempStreamId : null,
    matchIndex: mode !== 'reply' ? targetMessageIndex : null,
    matchLast: mode !== 'reply' && targetMessageIndex === null,
    streamPhase,
    streamStalled,
    streamStatus,
    text: displayBody,
    reasoning: displayReasoning,
    reasoningDurationMs,
    tokens: approxTok,
    api: streamApiName,
    model: streamModelName,
    fallbackInfo: streamFallbackInfo,
    worldInfoInfo: streamWorldInfoInfo,
  });
}

export function clearLiveStreamOverlay() {
  if (currentOverlay === null) return;
  currentOverlay = null;
  emit();
}

export function getLiveStreamOverlay() {
  return currentOverlay;
}

export function subscribeLiveStreamOverlay(listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function mergeLiveStreamOverlay(message, overlay, isLast = false) {
  if (!message?.isStreaming || !overlay) return message;
  const matches =
    (overlay.matchId && message.id === overlay.matchId) ||
    (overlay.matchIndex !== null && overlay.matchIndex !== undefined && message.index === overlay.matchIndex) ||
    (overlay.matchLast && isLast);
  if (!matches) return message;
  return {
    ...message,
    streamPhase: overlay.streamPhase,
    streamStalled: overlay.streamStalled,
    streamStatus: overlay.streamStatus,
    text: overlay.text,
    reasoning: overlay.reasoning,
    reasoningDurationMs: overlay.reasoningDurationMs,
    tokens: overlay.tokens,
    api: overlay.api || message.api,
    model: overlay.model || message.model,
    fallbackInfo:
      overlay.fallbackInfo || (overlay.mode === 'continue' ? message.fallbackInfo || null : null),
    worldInfoInfo:
      overlay.worldInfoInfo || (overlay.mode === 'continue' ? message.worldInfoInfo || null : null),
  };
}
