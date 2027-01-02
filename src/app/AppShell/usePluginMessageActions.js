import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';

const empty = () => null;
/** Narrow presentation port only; never exposes registration, grants or message owners to UI. */
export function usePluginMessageActions(owner, chatContext, messages) {
  const actions = useSyncExternalStore(owner.subscribe, owner.getMessageActions, empty);
  const revision = useSyncExternalStore(actions?.subscribe ?? (() => () => {}), actions?.getRevision ?? (() => 0), () => 0);
  const selectionKey = JSON.stringify(chatContext.getSelection());
  const isStreaming = Array.isArray(messages) && messages.some((m) => m?.isStreaming);
  const settledMessagesRef = useRef(messages);
  if (!isStreaming) settledMessagesRef.current = messages;
  const settledMessages = settledMessagesRef.current;
  useEffect(() => { actions?.invalidate(); owner.getGenerationTasks()?.invalidate(); }, [owner, actions, settledMessages, chatContext, revision, selectionKey]);
  return useMemo(() => actions ? { list: actions.list, getTasks: actions.getTasks, invoke: actions.invoke, cancel: actions.cancel, revision } : null,
    [actions, revision]);
}