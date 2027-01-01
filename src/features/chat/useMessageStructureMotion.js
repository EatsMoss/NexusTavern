import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { getMessageStructureKeyframes, resolveMessageStructureMotionTokens } from '@core/chats/messageStructureMotion.js';
import { intersectMessageViewport } from '@core/chats/messageDeletion.js';

/** Animate only explicit structural commits, never streaming, pagination or swipe updates. */
export function useMessageStructureMotion({ trackRef, streamRef, messages, scopeKey, onDuplicate, onMove, onBeforeStructureCommit }) {
  const pendingRef = useRef(null);
  const animationsRef = useRef(new Set());
  const cancelAnimations = useCallback(() => {
    for (const animation of animationsRef.current) animation.cancel();
    animationsRef.current.clear();
  }, []);

  useEffect(() => {
    pendingRef.current = null;
    cancelAnimations();
    return cancelAnimations;
  }, [scopeKey, cancelAnimations]);

  const captureCommit = useCallback((kind, result, sourceIndex) => {
    const track = trackRef.current;
    if (!track) return;
    onBeforeStructureCommit?.();
    const origin = track.getBoundingClientRect().top;
    const positions = new Map();
    const screenPositions = new Map();
    const visibleIds = new Set();
    const viewport = streamRef.current?.getBoundingClientRect();
    let anchorId = null;
    for (const node of track.querySelectorAll('[data-message-id]')) {
      const rect = node.getBoundingClientRect();
      positions.set(node.dataset.messageId, rect.top - origin);
      if (kind === 'delete') {
        screenPositions.set(node.dataset.messageId, rect.top);
        if (viewport && intersectMessageViewport(rect, viewport)) visibleIds.add(node.dataset.messageId);
      }
      const index = Number(node.dataset.msgIndex);
      const excluded = kind === 'delete' ? result.deletedIndices.includes(index)
        : index === sourceIndex || (kind === 'move' && index === result.targetMessageIndex);
      if (!anchorId && !excluded && streamRef.current &&
        intersectMessageViewport(node.getBoundingClientRect(), streamRef.current.getBoundingClientRect())) {
        anchorId = node.dataset.messageId;
      }
    }
    cancelAnimations();
    pendingRef.current = { positions, screenPositions, visibleIds, kind, targetIndex: result.targetMessageIndex, scopeKey,
      scrollTop: streamRef.current?.scrollTop, anchorId };
  }, [trackRef, streamRef, cancelAnimations, scopeKey, onBeforeStructureCommit]);

  useLayoutEffect(() => {
    const pending = pendingRef.current;
    if (!pending) return;
    pendingRef.current = null;
    const track = trackRef.current;
    if (!track || pending.scopeKey !== scopeKey) return;
    const origin = track.getBoundingClientRect().top;
    const nodes = [...track.querySelectorAll('[data-message-id]')];
    const anchor = nodes.find((node) => node.dataset.messageId === pending.anchorId);
    const anchorDelta = anchor ? anchor.getBoundingClientRect().top - origin - pending.positions.get(pending.anchorId) : 0;
    if (streamRef.current && Number.isFinite(pending.scrollTop)) {
      streamRef.current.scrollTop = pending.scrollTop + anchorDelta;
    }
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return;
    const options = resolveMessageStructureMotionTokens(getComputedStyle(track));
    const motions = [];
    for (const node of nodes) {
      if (pending.kind === 'delete' && !pending.visibleIds.has(node.dataset.messageId) && streamRef.current &&
        !intersectMessageViewport(node.getBoundingClientRect(), streamRef.current.getBoundingClientRect())) continue;
      const entering = pending.kind === 'duplicate' && Number(node.dataset.msgIndex) === pending.targetIndex;
      const keyframes = pending.kind === 'delete'
        ? getMessageStructureKeyframes(pending.screenPositions.get(node.dataset.messageId), node.getBoundingClientRect().top)
        : getMessageStructureKeyframes(pending.positions.get(node.dataset.messageId),
          node.getBoundingClientRect().top - track.getBoundingClientRect().top - anchorDelta, entering);
      if (keyframes && typeof node.animate === 'function') motions.push({ node, keyframes });
    }
    for (const { node, keyframes } of motions) {
      const animation = node.animate(keyframes, options);
      animationsRef.current.add(animation);
      animation.onfinish = () => animationsRef.current.delete(animation);
      animation.oncancel = () => animationsRef.current.delete(animation);
    }
  }, [messages, scopeKey, trackRef, streamRef]);

  const duplicateWithMotion = useCallback((index) => onDuplicate?.(index, {
    onBeforeCommit: (result) => captureCommit('duplicate', result, index),
  }), [onDuplicate, captureCommit]);
  const moveWithMotion = useCallback((index, direction) => onMove?.(index, direction, {
    onBeforeCommit: (result) => captureCommit('move', result, index),
  }), [onMove, captureCommit]);

  const captureDeletionCommit = useCallback((deletedIndices) =>
    captureCommit('delete', { deletedIndices }, null), [captureCommit]);
  return { duplicateWithMotion, moveWithMotion, captureDeletionCommit };
}