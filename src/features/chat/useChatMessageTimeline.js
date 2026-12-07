import { useEffect, useRef, useState } from 'react';
import { fetchChatMessageTimeline } from '@core/chats/chatsApi.js';

const EMPTY_TIMELINE = { nodes: [], roots: [], activeNodeIds: [] };

/** Fetch the full graph only while its canvas is open; discard stale responses. */
export function useChatMessageTimeline({
  open,
  avatar,
  file,
  isGroup = false,
  messages,
  refreshKey = 0,
}) {
  const [state, setState] = useState({ graph: EMPTY_TIMELINE, loading: false, error: '' });
  const prevTargetRef = useRef('');

  useEffect(() => {
    if (!open || !avatar || !file) {
      prevTargetRef.current = '';
      setState({ graph: EMPTY_TIMELINE, loading: false, error: '' });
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
  }, [open, avatar, file, isGroup, messages, refreshKey]);

  return state;
}