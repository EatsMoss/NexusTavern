import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { animateExit } from '@ui/index.js';
import { intersectMessageViewport } from '@core/chats/messageDeletion.js';

/** Animate only visible cards, without snapshots, overlays or per-frame JavaScript. */
export function useMessageDeletionMotion({ trackRef, streamRef, scopeKey, messages, onBeforeCommit }) {
  const pendingRef = useRef(null);
  const exitsRef = useRef(new Set());
  const scopeRef = useRef(scopeKey);
  scopeRef.current = scopeKey;
  useEffect(() => () => {
    pendingRef.current?.finish(false);
    for (const animation of exitsRef.current) animation.cancel();
    exitsRef.current.clear();
  }, [scopeKey]);
  useLayoutEffect(() => {
    for (const animation of exitsRef.current) {
      if (!animation.effect?.target?.isConnected) {
        animation.cancel();
        exitsRef.current.delete(animation);
      }
    }
  }, [messages]);

  const animateDeletion = useCallback((indices) => {
    pendingRef.current?.finish(false);
    const track = trackRef.current;
    const stream = streamRef.current;
    if (!track || !stream || document.hidden || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      onBeforeCommit(indices);
      return Promise.resolve(true);
    }
    const viewport = intersectMessageViewport(stream.getBoundingClientRect(), {
      left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight,
    });
    const selected = new Set(indices);
    const visible = [];
    if (viewport) {
      for (const slot of track.querySelectorAll('[data-message-id]')) {
        if (!selected.has(Number(slot.dataset.msgIndex))) continue;
        if (!intersectMessageViewport(slot.getBoundingClientRect(), viewport)) continue;
        visible.push(slot);
      }
    }
    if (!visible.length) {
      onBeforeCommit(indices);
      return Promise.resolve(true);
    }
    return new Promise((resolve) => {
      const animations = visible.map((slot) => animateExit(slot)).filter(Boolean);
      for (const animation of animations) exitsRef.current.add(animation);
      let finished = false;
      const stop = () => finish(true);
      const finish = (ok) => {
        if (finished) return;
        finished = true;
        stream.removeEventListener('scroll', stop);
        document.removeEventListener('visibilitychange', stop);
        if (ok && scopeRef.current === scopeKey) onBeforeCommit(indices);
        if (!ok || scopeRef.current !== scopeKey) {
          for (const animation of animations) {
            animation.cancel();
            exitsRef.current.delete(animation);
          }
        }
        pendingRef.current = null;
        resolve(ok && scopeRef.current === scopeKey);
      };
      pendingRef.current = { finish };
      stream.addEventListener('scroll', stop, { passive: true });
      document.addEventListener('visibilitychange', stop);
      Promise.all(animations.map((animation) => animation.finished.catch(() => {}))).then(() => finish(true));
    });
  }, [trackRef, streamRef, scopeKey, onBeforeCommit]);
  return { animateDeletion };
}