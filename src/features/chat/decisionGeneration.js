import { streamApiHubGeneration } from '@core/api/apiHubApi.js';
import { decisionApi } from '@core/api/decisionApi.js';
import { regenerationLimit } from '@core/chats/decisionContract.js';
import { appendMessageToChat, patchMessageInChat } from '@core/chats/chatsApi.js';
import { readDecisionTree, runDecisionTree } from '@core/chats/decisionTree.js';
import { injectPrompts } from '@core/chats/ephemeralPrompts.js';
import { chatPrompts } from './ephemeral-prompts/ephemeralPromptsStore.js';
// With after-reply decisions, the server returns a pending write per attempt.
async function saveReply({ characterAvatar, chatFileName }, reply) {
  const { pending, ...done } = reply;
  if (!pending) return done;
  const { index, payload } = pending;
  const saved = index == null
    ? await appendMessageToChat(characterAvatar, chatFileName, payload)
    : await patchMessageInChat(characterAvatar, chatFileName, index, payload);
  return { ...done, message: saved.message, totalMessages: saved.totalMessages };
}

export async function generateChat(request, {
  signal, onEvent, onRequest, context, tree = readDecisionTree(),
}) {
  const { characterAvatar, chatFileName, mode, requestId, presetOverride } = request;
  onRequest?.(requestId);
  if (!request.persist || mode === 'image_swipe') {
    return streamApiHubGeneration(request, { signal, onEvent });
  }
  const store = chatPrompts(characterAvatar, chatFileName);
  const manual = store.snapshot().prompts;
  const pending = new Map();
  const selection = { connectionId: request.connectionId, modelId: request.modelId };

  const warnings = new Set();
  function warn(message) {
    if (signal.aborted || warnings.has(message)) return;
    warnings.add(message);
    onEvent({ type: 'decision_warning', message });
  }

  function evaluate(config, macros) {
    return runDecisionTree({
      config, context: macros, signal, onWarning: warn,
      decide: (body) => decisionApi.decide({ ...body, selection }, signal),
      onPrompt(prompt) {
        const key = JSON.stringify(prompt);
        if (pending.has(key)) return;
        const entry = { ...prompt, id: `${requestId}:${pending.size}` };
        pending.set(key, entry);
        store.preview(requestId, [...pending.values()]);
      },
    });
  }
  // Stop targets the current attempt. Prompt previews use the original ID.
  async function attempt(retry) {
    const id = retry ? `${requestId}:${retry}` : requestId;
    if (retry) onRequest?.(id);
    const prompts = manual.concat([...pending.values()]);
    // Forward live text, but send the UI only one final event across retries.
    let result;
    await streamApiHubGeneration({
      ...request, requestId: id, persist: !tree.enabled,
      presetOverride: injectPrompts(presetOverride, prompts),
    }, {
      signal,
      onEvent(event) {
        if (event.type === 'done' || event.type === 'error') result = event;
        else onEvent(event);
      },
    });
    return result;
  }

  let done;
  let used = 0;
  try {
    if (mode === 'reply' && tree.before?.enabled) await evaluate(tree.before, context);
    let reply = await attempt(0);
    if (!reply) return;
    if (reply.type === 'error') return onEvent(reply);
    if (mode === 'reply') used = pending.size;
    // Keep the previous reply until a retry produces a complete replacement.
    for (let retry = 0; tree.enabled && !reply.incomplete && !reply.stopped; retry++) {
      if (signal.aborted || !reply.text?.trim()) break;
      let decision;
      try {
        decision = await evaluate(tree, {
          ...context, lastMessage: reply.text, lastCharMessage: reply.text,
        });
      } catch (error) {
        if (error.name !== 'AbortError') {
          warn(`Decision failed (${error.name}). Kept the reply.`);
        }
        break;
      }
      if (!decision.regenerate) break;
      if (request.ephemeralPluginContributions?.length) {
        warn('Decision retry skipped: plugin prompts are single-use. Kept the last reply.');
        break;
      }
      if (!decision.yolo && retry >= regenerationLimit) {
        warn('Decision retry limit reached. Kept the last reply.');
        break;
      }
      onEvent({ type: 'decision_reset' });
      const next = await attempt(retry + 1).catch((error) => ({
        stopped: error.name === 'AbortError', error: error.message,
      }));
      if (next?.type === 'done' && !next.stopped && !next.incomplete &&
          !signal.aborted && next.text?.trim()) {
        reply = next;
        if (mode === 'reply') used = pending.size;
        continue;
      }
      if (!next?.stopped) {
        const reason = next?.error || (next?.incomplete ? 'Incomplete reply' : 'Empty reply');
        warn(`Decision retry failed: ${reason}. Restored the last reply.`);
      }
      onEvent({ type: 'decision_reset' });
      onEvent({ type: 'delta', textDelta: reply.appendedText });
      break;
    }
    done = await saveReply(request, reply);
    if (signal.aborted) done = { ...done, stopped: true };
    onEvent(done);
  } finally {
    store.finish(requestId, done, manual, used);
  }
}
