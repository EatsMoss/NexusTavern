import { readSwipeCheckpoint } from './chatCheckpoints.js';

/**
 * Read-only message graph for one chat and its reachable swipe continuations.
 * File-based Branch chats are deliberately outside this model.
 */
export async function buildChatMessageTimeline(messages, {
  loadContinuation,
  projectMessage = (message, index) => ({ ...message, index }),
  maxNodes = 100000,
} = {}) {
  if (!Array.isArray(messages)) throw new Error('Timeline messages must be an array');
  if (typeof loadContinuation !== 'function') throw new Error('Timeline continuation loader is required');
  if (!Number.isSafeInteger(maxNodes) || maxNodes < 1) throw new Error('Invalid timeline node limit');

  const nodes = [];
  const roots = [];
  const activeNodeIds = [];
  const byId = new Map();
  const tasks = [{ messages, offset: 0, index: 0, parentId: null, active: true, references: new Set() }];
  let forkCount = 0;

  while (tasks.length > 0) {
    const task = tasks.pop();
    if (task.offset >= task.messages.length) continue;
    const raw = task.messages[task.offset];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error('Timeline must contain message objects');
    }
    const swipes = Array.isArray(raw.swipes) && raw.swipes.length > 0 ? raw.swipes : [raw.mes ?? ''];
    const activeSwipeId = Math.max(0, Math.min(Number(raw.swipe_id) || 0, swipes.length - 1));
    const variants = [];
    for (let swipeId = 0; swipeId < swipes.length; swipeId += 1) {
      const checkpoint = readSwipeCheckpoint(raw, swipeId);
      if (swipeId === activeSwipeId) {
        variants.push({
          swipeId,
          messages: task.messages,
          offset: task.offset + 1,
          references: task.references,
          checkpoint,
        });
        continue;
      }
      const reference = raw.swipe_info?.[swipeId]?.extra?.nexustavern?.continuation;
      if (reference === null || reference === undefined) {
        if (checkpoint) {
          variants.push({
            swipeId,
            messages: [],
            offset: 0,
            references: task.references,
            checkpoint,
          });
        }
        continue;
      }
      if (task.references.has(reference)) throw new Error('Cyclic timeline continuation reference');
      const tail = await loadContinuation(reference);
      if (!Array.isArray(tail)) throw new Error('Timeline continuation must be an array');
      if (tail.length === 0 && !checkpoint) continue;
      variants.push({
        swipeId,
        messages: tail,
        offset: 0,
        references: new Set([...task.references, reference]),
        checkpoint,
      });
    }

    const continuedVariants = variants.filter((variant) => variant.offset < variant.messages.length);
    if (continuedVariants.length > 1) forkCount += 1;
    const visibleVariants = variants.filter((variant) => {
      const hasContinuation = variant.offset < variant.messages.length;
      const active = task.active && variant.swipeId === activeSwipeId;
      const hasCheckpoint = Boolean(variant.checkpoint);
      const isBranchTip = continuedVariants.length === 0 && variant.swipeId === activeSwipeId;
      return hasContinuation || active || hasCheckpoint || isBranchTip;
    });
    const isFork = visibleVariants.length > 1;
    for (const variant of visibleVariants) {
      // Keep the currently selected endpoint and explicit checkpoints visible,
      // while counting only swipes with actual continuations as forks.
      const hasContinuation = variant.offset < variant.messages.length;
      const active = task.active && variant.swipeId === activeSwipeId;
      if (nodes.length >= maxNodes) throw new Error('Timeline exceeds the message node limit');
      const id = `timeline-message-${nodes.length}`;
      const selected = variant.swipeId === activeSwipeId ? raw : {
        ...raw,
        mes: String(swipes[variant.swipeId] ?? ''),
        swipe_id: variant.swipeId,
        send_date: raw.swipe_info?.[variant.swipeId]?.send_date ?? raw.send_date,
        gen_started: raw.swipe_info?.[variant.swipeId]?.gen_started ?? null,
        gen_finished: raw.swipe_info?.[variant.swipeId]?.gen_finished ?? null,
        extra: raw.swipe_info?.[variant.swipeId]?.extra ?? {},
      };
      const node = {
        id,
        parentId: task.parentId,
        children: [],
        index: task.index,
        swipeId: variant.swipeId,
        active,
        hasContinuation,
        isFork,
        checkpoint: variant.checkpoint || null,
        message: projectMessage(selected, task.index),
      };
      nodes.push(node);
      byId.set(id, node);
      if (task.parentId === null) roots.push(id);
      else byId.get(task.parentId).children.push(id);
      if (active) activeNodeIds.push(id);
      if (hasContinuation) tasks.push({
        messages: variant.messages,
        offset: variant.offset,
        index: task.index + 1,
        parentId: id,
        active,
        references: variant.references,
      });
    }
  }

  return { nodes, roots, activeNodeIds, forkCount };
}