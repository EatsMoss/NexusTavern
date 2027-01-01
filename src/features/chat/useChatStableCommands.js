import { useCallback, useRef } from 'react';

/**
 * Keeps public command identities stable while invoking current scenario callbacks.
 * Dependencies and returned commands are explicit; no global workspace store.
 */
export function useChatStableCommands({ messageMutations, composerActions, attachments, timelines }) {
  const { handleSwipeMessage, handleDeleteSwipe, handleSaveEditedMessage, handleDeleteMessage, handleDuplicateMessage, handleMoveMessage, handleDeleteMessagesBatch } = messageMutations;
  const { handleGenerateSwipe, handleContinueMessage, handleSend } = composerActions;
  const { handleSaveImagePrompt, handleRemoveMessageAttachment } = attachments;
  const { handleCreateBranchAtMessage, handleManageMessageCheckpoint } = timelines;

  const chatMsgHandlersRef = useRef({});

  chatMsgHandlersRef.current = {
      swipe: handleSwipeMessage,
      generateSwipe: handleGenerateSwipe,
      continueMsg: handleContinueMessage,
      deleteSwipe: handleDeleteSwipe,
      saveEdit: handleSaveEditedMessage,
      saveImagePrompt: handleSaveImagePrompt,
      removeAttachment: handleRemoveMessageAttachment,
      deleteMsg: handleDeleteMessage,
      duplicateMsg: handleDuplicateMessage,
      moveMsg: handleMoveMessage,
      deleteBatch: handleDeleteMessagesBatch,
      createBranch: handleCreateBranchAtMessage,
      manageCheckpoint: handleManageMessageCheckpoint,
    };

  const stableHandleSwipeMessage = useCallback(
      (mes, nextId, options) => chatMsgHandlersRef.current.swipe(mes, nextId, options),
      [],
    );

  const stableHandleGenerateSwipe = useCallback(
      (mes) => chatMsgHandlersRef.current.generateSwipe(mes),
      [],
    );

  const stableHandleContinueMessage = useCallback(
      (mes) => chatMsgHandlersRef.current.continueMsg(mes),
      [],
    );

  const stableHandleDeleteSwipe = useCallback(
      (mIdx, swipeId) => chatMsgHandlersRef.current.deleteSwipe(mIdx, swipeId),
      [],
    );

  const stableHandleSaveEditedMessage = useCallback(
      (mIdx, txt, asSwipe, rsn, options) => chatMsgHandlersRef.current.saveEdit(mIdx, txt, asSwipe, rsn, options),
      [],
    );

  const stableHandleSaveImagePrompt = useCallback(
      (mes, prompt) => chatMsgHandlersRef.current.saveImagePrompt(mes, prompt),
      [],
    );

  const stableHandleRemoveMessageAttachment = useCallback(
      (mIdx, attIdx, msgObj) => chatMsgHandlersRef.current.removeAttachment(mIdx, attIdx, msgObj),
      [],
    );

  const stableHandleDeleteMessage = useCallback(
      (mIdx, truncate, options) => chatMsgHandlersRef.current.deleteMsg(mIdx, truncate, options),
      [],
    );

  const stableHandleDuplicateMessage = useCallback(
      (index, options) => chatMsgHandlersRef.current.duplicateMsg(index, options),
      [],
    );

  const stableHandleMoveMessage = useCallback(
      (index, direction, options) => chatMsgHandlersRef.current.moveMsg(index, direction, options),
      [],
    );

  const stableHandleDeleteMessagesBatch = useCallback(
      (indices, options) => chatMsgHandlersRef.current.deleteBatch(indices, options),
      [],
    );

  const stableHandleCreateBranchAtMessage = useCallback(
      (mIdx, opts) => chatMsgHandlersRef.current.createBranch(mIdx, opts),
      [],
    );

  const stableHandleManageCheckpoint = useCallback(
      (payload) => chatMsgHandlersRef.current.manageCheckpoint(payload),
      [],
    );

  const handleSendRef = useRef(handleSend);

  handleSendRef.current = handleSend;

  const stableHandleSend = useCallback((payload) => handleSendRef.current(payload), []);

  return {
    stableHandleSwipeMessage,
    stableHandleGenerateSwipe,
    stableHandleContinueMessage,
    stableHandleDeleteSwipe,
    stableHandleSaveEditedMessage,
    stableHandleSaveImagePrompt,
    stableHandleRemoveMessageAttachment,
    stableHandleDeleteMessage,
    stableHandleDuplicateMessage,
    stableHandleMoveMessage,
    stableHandleDeleteMessagesBatch,
    stableHandleCreateBranchAtMessage,
    stableHandleManageCheckpoint,
    stableHandleSend,
  };
}
