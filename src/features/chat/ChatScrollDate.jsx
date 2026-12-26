import React, { useRef, useCallback, useLayoutEffect } from 'react';
import { getMessageDay } from '@core/messages/messageTimestamp.js';
import { findTopVisibleMessageSlot, shouldRevealChatScrollDate } from '@core/chats/chatScrollDate.js';
import './ChatScrollDate.css';

const HIDE_DELAY_MS = 1200;

/** Scroll-only overlay: one frame per tick, no feed rerenders or scroll-position writes. */
export function ChatScrollDate({
  scrollRef, trackRef, messages, localDay, scopeKey, enabled = true,
  hasMoreNewer = false, programmaticScrollRef, branchSlidingRef, smoothJumpActiveRef,
}) {
  const rootRef = useRef(null);
  const timeRef = useRef(null);
  const frameRef = useRef(0);
  const hideTimerRef = useRef(0);
  const slotsRef = useRef([]);
  const dataRef = useRef({ messages: [], byId: new Map(), track: null, localDay, hasMoreNewer });
  const stateRef = useRef({
    previousScrollTop: 0, previousScrollHeight: 0,
    visible: false, pendingReveal: false, label: '', dateTime: '',
  });

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = 0;
    }
  }, []);

  const hide = useCallback(() => {
    clearHideTimer();
    const state = stateRef.current;
    state.visible = false;
    state.pendingReveal = false;
    rootRef.current?.classList.remove('is-visible');
    rootRef.current?.setAttribute('aria-hidden', 'true');
  }, [clearHideTimer]);

  const flushFrame = useCallback(() => {
    frameRef.current = 0;
    const stream = scrollRef.current;
    const root = rootRef.current;
    const time = timeRef.current;
    const state = stateRef.current;
    if (!stream || !root || !time || (!state.visible && !state.pendingReveal)) return;
    if (!dataRef.current.hasMoreNewer && stream.scrollHeight - stream.scrollTop - stream.clientHeight <= 20) {
      hide();
      return;
    }
    const slot = findTopVisibleMessageSlot(slotsRef.current, stream.getBoundingClientRect());
    const message = slot && dataRef.current.byId.get(slot.dataset.messageId);
    const day = getMessageDay(message, new Date(dataRef.current.localDay));
    if (!day) {
      hide();
      return;
    }
    if (state.label !== day.label || state.dateTime !== day.dateTime) {
      state.label = day.label;
      state.dateTime = day.dateTime;
      time.textContent = day.label;
      time.setAttribute('datetime', day.dateTime);
    }
    if (!state.visible) {
      state.visible = true;
      root.classList.add('is-visible');
      root.setAttribute('aria-hidden', 'false');
    }
    if (state.pendingReveal) {
      state.pendingReveal = false;
      clearHideTimer();
      hideTimerRef.current = setTimeout(hide, HIDE_DELAY_MS);
    }
  }, [scrollRef, hide, clearHideTimer]);

  const scheduleFrame = useCallback(() => {
    if (!frameRef.current) frameRef.current = requestAnimationFrame(flushFrame);
  }, [flushFrame]);

  // Token deltas only refresh a cheap ID lookup; slot queries are structural, not per-scroll.
  useLayoutEffect(() => {
    const previous = dataRef.current;
    const track = trackRef.current;
    const changedSlots = track !== previous.track || enabled !== previous.enabled || scopeKey !== previous.scopeKey
      || slotsRef.current.length !== messages.length
      || messages.some((message, index) => message.id !== previous.messages[index]?.id);
    if (changedSlots) slotsRef.current = track?.querySelectorAll(':scope > [data-message-id]') || [];
    dataRef.current = {
      messages, byId: new Map(messages.map((message) => [String(message.id), message])),
      track, localDay, hasMoreNewer, enabled, scopeKey,
    };
    if (stateRef.current.visible) scheduleFrame();
  }, [messages, localDay, hasMoreNewer, enabled, scopeKey, trackRef, scheduleFrame]);

  useLayoutEffect(() => {
    hide();
    const stream = scrollRef.current;
    const state = stateRef.current;
    state.previousScrollTop = stream?.scrollTop || 0;
    state.previousScrollHeight = stream?.scrollHeight || 0;
    if (!enabled || !stream) return undefined;

    const handleScroll = () => {
      const automatic = programmaticScrollRef?.current || branchSlidingRef?.current
        || smoothJumpActiveRef?.current || stream.scrollHeight < state.previousScrollHeight - 1;
      if (shouldRevealChatScrollDate({
        scrollTop: stream.scrollTop, previousScrollTop: state.previousScrollTop,
        scrollHeight: stream.scrollHeight, clientHeight: stream.clientHeight,
        programmatic: Boolean(automatic), hasMoreNewer: dataRef.current.hasMoreNewer,
      })) state.pendingReveal = true;
      state.previousScrollTop = stream.scrollTop;
      state.previousScrollHeight = stream.scrollHeight;
      if (state.visible || state.pendingReveal) scheduleFrame();
    };
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
      if (state.visible) scheduleFrame();
    });
    observer?.observe(stream);
    if (trackRef.current) observer?.observe(trackRef.current);
    stream.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      stream.removeEventListener('scroll', handleScroll);
      observer?.disconnect();
      if (frameRef.current) cancelAnimationFrame(frameRef.current);
      frameRef.current = 0;
      hide();
    };
  }, [scopeKey, enabled, scrollRef, trackRef, programmaticScrollRef, branchSlidingRef,
    smoothJumpActiveRef, hide, scheduleFrame]);

  return (
    <div ref={rootRef} className="bb-chat-viewport__scroll-date" aria-hidden="true">
      <time ref={timeRef} />
    </div>
  );
}