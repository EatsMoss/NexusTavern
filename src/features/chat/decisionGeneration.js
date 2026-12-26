import { streamApiHubGeneration } from '@core/api/apiHubApi.js';
import { decisionApi } from '@core/api/decisionApi.js';
import { regenerationLimit } from '@core/api/decisionContract.js';
import { appendMessageToChat, patchMessageInChat } from '@core/chats/chatsApi.js';
import { readDecisionTree, runDecisionTree } from '@core/chats/decisionTree.js';
import { injectPrompts } from '@core/chats/ephemeralPrompts.js';
import { chatPrompts } from './ephemeral-prompts/ephemeralPromptsStore.js';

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
  if (!request.persist) return streamApiHubGeneration(request, { signal, onEvent });
  const store = chatPrompts(characterAvatar, chatFileName);
  const manual = store.snapshot().prompts;
  const pending = new Map();
  const headers = presetOverride?.data?.custom_include_headers;
  const selection = { connectionId: request.connectionId, modelId: request.modelId };

  function evaluate(config, macros) {
    return runDecisionTree({
      config, context: macros, signal,
      decide: (body) => decisionApi.decide({ ...body, headers, selection }, signal),
      onPrompt(prompt) {
        const key = JSON.stringify(prompt);
        if (pending.has(key)) return;
        const entry = { ...prompt, id: `${requestId}:${pending.size}` };
        pending.set(key, entry);
        store.preview(requestId, [...pending.values()]);
      },
    });
  }

  async function attempt(retry) {
    const id = retry ? `${requestId}:${retry}` : requestId;
    if (retry) onRequest?.(id);
    const prompts = manual.concat([...pending.values()]);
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
    if (!reply || reply.type === 'error') {
      if (reply) onEvent(reply);
      return;
    }
    if (mode === 'reply') used = pending.size;

    for (let retry = 0; tree.enabled && !reply.incomplete && !reply.stopped; retry++) {
      if (signal.aborted || !reply.text?.trim()) break;
      let decision;
      try {
        decision = await evaluate(tree, {
          ...context, lastMessage: reply.text, lastCharMessage: reply.text,
        });
      } catch {
        if (!signal.aborted) console.warn('Decision failed. Keep the completed reply.');
        break;
      }
      if (!decision.regenerate || (!decision.yolo && retry >= regenerationLimit)) break;
      onEvent({ type: 'decision_reset' });
      try {
        const next = await attempt(retry + 1);
        if (next?.type === 'done' && !next.stopped && !next.incomplete &&
            !signal.aborted && next.text?.trim()) {
          reply = next;
          if (mode === 'reply') used = pending.size;
          continue;
        }
      } catch {
        // Restore the last complete reply if the retry fails or stops.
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
