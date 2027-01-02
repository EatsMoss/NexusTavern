import { useEffect, useRef, useState } from 'react';
import { fetchChatMessageTimeline } from '@core/chats/chatsApi.js';

const EMPTY_TIMELINE = { nodes: [], roots: [], activeNodeIds: [] };
const EMPTY_STATE = { graph: EMPTY_TIMELINE, loading: false, error: '' };

/** Fetch the full graph only while its canvas is open; discard stale responses. */
export function useChatMessageTimeline({
  open,
  avatar,
  file,
  isGroup = false,
  messages,
  refreshKey = 0,
}) {
  const [state, setState] = useState(EMPTY_STATE);
  const prevTargetRef = useRef('');

  // Avoid refetching/re-rendering on every 60fps streaming chunk: only track
  // non-streaming message count + last settled message identity.
  const isStreaming = Array.isArray(messages) && messages.some((m) => m?.isStreaming);
  const settledSignature = useRef('');
  if (!isStreaming) {
    const count = Array.isArray(messages) ? messages.length : 0;
    const last = count > 0 ? messages[count - 1] : null;
    settledSignature.current = `${count}:${last?.index ?? ''}:${last?.swipeId ?? ''}:${last?.swipeCount ?? ''}:${last?.text?.length ?? 0}`;
  }
  const messageVersion = settledSignature.current;

  useEffect(() => {
    if (!open || !avatar || !file) {
      prevTargetRef.current = '';
      setState((prev) => (prev === EMPTY_STATE ? prev : EMPTY_STATE));
      return undefined;
    }
    let cancelled = false;
    const targetKey = `${avatar}::${file}::${isGroup ? '1' : '0'}`;
    const isSameTarget = prevTargetRef.current === targetKey;
    prevTargetRef.current = targetKey;

    setState((prev) => ({
      graph: isSameTarget && prev.graph.nodes.length > 0 ? prev.graph : EMPTY_TIMELINE,
      loading: !isSameTarget || prev.graph.nodes.length === 0,
      error: '',
    }));

    fetchChatMessageTimeline(avatar, file, { isGroup })
      .then((graph) => {
        if (!cancelled) setState({ graph, loading: false, error: '' });
      })
      .catch((error) => {
        if (!cancelled) {
          setState({
            graph: EMPTY_TIMELINE,
            loading: false,
            error: error.message || 'Failed to load message timeline',
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, avatar, file, isGroup, messageVersion, refreshKey]);

  return state;
}