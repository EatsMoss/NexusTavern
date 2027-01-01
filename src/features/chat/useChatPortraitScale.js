import { useCallback, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { normalizeChatPortraitScale } from '@core/chats/chatPortraitPresentation.js';
import { getCustomizationRuntimeSnapshot, subscribeCustomizationRuntime } from '@core/customization/customizationRuntimeStore.js';

function getPortraitScaleSnapshot() {
  return normalizeChatPortraitScale(getCustomizationRuntimeSnapshot()?.chatPortraitScale);
}

/** Apply saved portrait sizing without losing the reading anchor or bottom pin. */
export function useChatPortraitScale(streamRef) {
  const previousScaleRef = useRef(getPortraitScaleSnapshot());
  const readingAnchorRef = useRef(null);
  const subscribe = useCallback((onStoreChange) => subscribeCustomizationRuntime(() => {
    const nextScale = getPortraitScaleSnapshot();
    if (nextScale === previousScaleRef.current) return;
    previousScaleRef.current = nextScale;
    const stream = streamRef.current;
    if (stream && !readingAnchorRef.current) {
      const atBottom = stream.scrollHeight - stream.scrollTop - stream.clientHeight <= 4;
      const top = stream.getBoundingClientRect().top;
      const message = atBottom ? null : Array.from(stream.querySelectorAll('.bb-chat-msg-card'))
        .find((node) => node.getBoundingClientRect().bottom > top);
      readingAnchorRef.current = { stream, atBottom, message, messageTop: message?.getBoundingClientRect().top };
    }
    onStoreChange();
  }), [streamRef]);
  const portraitScale = useSyncExternalStore(subscribe, getPortraitScaleSnapshot, getPortraitScaleSnapshot);
  useLayoutEffect(() => {
    previousScaleRef.current = portraitScale;
    const anchor = readingAnchorRef.current;
    readingAnchorRef.current = null;
    if (!anchor || anchor.stream !== streamRef.current) return;
    const { stream, atBottom, message, messageTop } = anchor;
    if (atBottom) stream.scrollTop = stream.scrollHeight - stream.clientHeight;
    else if (message?.isConnected) stream.scrollTop += message.getBoundingClientRect().top - messageTop;
  }, [portraitScale, streamRef]);
  return portraitScale;
}