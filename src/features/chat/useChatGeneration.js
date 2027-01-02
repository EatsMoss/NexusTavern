import { useEffect, useCallback, useRef } from 'react';
import { useChatStreaming } from './useChatStreaming.js';

/**
 * Adapts the generation stream and routes recoverable notices to the toast stack.
 * Dependencies and returned commands are explicit; no global workspace store.
 */
export function useChatGeneration({
  sessionState, window, selectedCardId, isGroup = false,
  activeCharacter, activeCardFull, personaName, personaDescription,
  activePersonaAvatar, activeOpenaiDoc, apiHubState, setApiHubState, pushToast,
}) {
  const { setChatFiles, setTimelineChats, activeChatFile, messages, setMessages, setChatMetaStats, mapServerMsgToUi } = sessionState;
  const { openChatFileWindow } = window;

  const setSyncedChatFiles = useCallback((files) => {
      setChatFiles(files);
      setTimelineChats(files);
    }, [setChatFiles, setTimelineChats]);

  const {
      isGenerating,
      generationError,
      setGenerationError,
      dismissGenerationError,
      generationNotice,
      dismissGenerationNotice,
      stopGeneration: handleStopGeneration,
      stopSelectedGeneration: handleStopSelectedGeneration,
      startGenerationStream: runChatGenerationStream,
      retryLastGeneration: handleRetryGeneration,
      imageReview,
      imageReviewBusy,
      respondImageReview,
    } = useChatStreaming({
      selectedCardId,
      isGroup,
      activeChatFile,
      activeCharacterName: activeCharacter?.name || 'Character',
      activeCardFull,
      activePersonaAvatar,
      personaName,
      personaDescription,
      messages,
      activeOpenaiDoc,
      apiHubState,
      setApiHubState,
      setMessages,
      setChatMetaStats,
      setChatFiles: setSyncedChatFiles,
      mapServerMsgToUi,
      openChatFileWindow,
    });

  const retryGenRef = useRef(handleRetryGeneration);

  retryGenRef.current = handleRetryGeneration;

  useEffect(() => {
      if (!generationError) return;
      pushToast({
        variant: 'error',
        message: generationError,
        actionLabel: 'Retry',
        actionIcon: 'refresh',
        onAction: () => retryGenRef.current?.(),
      });
      dismissGenerationError();
    }, [generationError, pushToast, dismissGenerationError]);

  useEffect(() => {
      if (!generationNotice) return;
      pushToast({
        variant: 'warning',
        icon: 'shieldAlert',
        message: generationNotice,
      });
      dismissGenerationNotice();
    }, [generationNotice, pushToast, dismissGenerationNotice]);

  return {
    isGenerating,
    setGenerationError,
    handleStopGeneration,
    handleStopSelectedGeneration,
    runChatGenerationStream,
    imageReview,
    imageReviewBusy,
    respondImageReview,
  };
}
