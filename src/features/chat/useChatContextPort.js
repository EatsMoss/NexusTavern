import { useEffect, useMemo, useRef } from 'react';
import { isDemoCardId } from '@core/cards/cardsApi.js';
import { createSelectedChatAdapter } from '@core/plugins/chatAdapter.js';
import { createSelectedChatNotifications } from '@core/plugins/chatNotifications.js';
import { createPluginMessageIdentity } from '@core/plugins/messageIdentity.js';

/** Host-only context/command port. Reuses session admission and generation owner; owns no chat data. */
export function useChatContextPort({ sessionState, generation, selectedCardIdRef, hasActiveCharacter, refresh, composerRef }) {
  const { loadedSessionRef, chatWindowSeqRef, cardLoadSeqRef, loadingChat, loadingCardAndChats } = sessionState;
  const liveRef = useRef(true);
  const statusRef = useRef(null);
  const stopRef = useRef(null);
  const actionsRef = useRef(null); actionsRef.current = { refresh, composerRef };
  const identityRef = useRef(null);
  if (!identityRef.current) identityRef.current = createPluginMessageIdentity();
  stopRef.current = generation.handleStopSelectedGeneration;
  statusRef.current = { supported: hasActiveCharacter,
    loading: Boolean(loadingChat || loadingCardAndChats), isGenerating: Boolean(generation.isGenerating) };
  const owner = useMemo(() => {
    const notifications = createSelectedChatNotifications();
    const adapter = createSelectedChatAdapter({ getState() {
      if (!liveRef.current) throw new TypeError('The selected chat owner is not mounted.');
      const selected = selectedCardIdRef.current;
      return { selectedCardId: statusRef.current.supported && selected && !isDemoCardId(selected) ? selected : '',
        session: loadedSessionRef.current, windowRevision: chatWindowSeqRef.current, cardRevision: cardLoadSeqRef.current,
        loading: statusRef.current.loading, isGenerating: statusRef.current.isGenerating };
    }, stopGeneration({ selection, assertCurrent }) {
      assertCurrent();
      if (typeof stopRef.current !== 'function') throw new TypeError('The generation owner is unavailable.');
      return stopRef.current({ cardId: selection.cardId, chatFile: selection.chatFile });
    } });
    const port = Object.freeze({ ...adapter, async refresh() { await actionsRef.current.refresh?.(); }, insertDraft(text) {
      const composer = actionsRef.current.composerRef?.current;
      if (!composer?.setDraftText) throw new Error('Composer unavailable.');
      composer.setDraftText(`${composer.getDraftText?.() || ''}${text}`);
    }, readMessage(ownerId) {
      if (!liveRef.current || statusRef.current.loading) throw new Error('Selected message owner unavailable.');
      return identityRef.current.read(ownerId);
    }, subscribe(listener, onClose) {
      adapter.getSelection();
      return notifications.subscribe(listener, onClose);
    } });
    return { port, notifications };
  }, [selectedCardIdRef, loadedSessionRef, chatWindowSeqRef, cardLoadSeqRef]);
  const { port, notifications } = owner;
  useEffect(() => {
    liveRef.current = true;
    notifications.open();
    return () => { liveRef.current = false; notifications.close(); };
  }, [notifications]);
  // Notify only after a commit; reading during render never invokes plugin observers.
  useEffect(() => {
    const { revision } = port.getSelection();
    const { loading, isGenerating } = statusRef.current;
    notifications.publish({ revision, loading, isGenerating });
  });
  // Observe every owner render, including A -> empty/demo -> A with no intervening plugin read.
  port.getSelection();
  identityRef.current.update(sessionState.messages ?? [], JSON.stringify(port.getSelection()));
  return port;
}
