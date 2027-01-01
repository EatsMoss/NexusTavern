import { useReducer, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  createInitialPersonaSwitchState,
  isEntryChoreographyBlocking,
  reducePersonaSwitchChoreography,
  resolveComposerPersonaPresentation,
} from '@core/personas/personaSwitchChoreography.js';

const INLINE_SWITCH_MS = 300;

/**
 * Coordinates the inline composer `PersonaChip` switch choreography with
 * `CharacterEnterStage` and chat window loading so the short M3 crossfade
 * fires right after the character / chat entry animation finishes.
 */
export function usePersonaSwitchTransition({
  activePersonaAvatar = '',
  personaName = 'User',
  personaAvatarUrl = null,
  personaTransitionEvent = null,
  personaBootSettledRef = null,
  handledPersonaTransitionSeqRef = null,
  loadingCards = false,
  bootSplashActive = false,
  enterStageOpen = false,
  enterStagePhase = 'idle',
  switchingCharacter = false,
  loadingChat = false,
  timelinesOpen = false,
}) {
  const [state, dispatch] = useReducer(
    reducePersonaSwitchChoreography,
    undefined,
    createInitialPersonaSwitchState,
  );

  const localBootSettledRef = useRef(false);
  const bootSettledRef = personaBootSettledRef || localBootSettledRef;
  if (
    !bootSettledRef.current &&
    !loadingCards &&
    !bootSplashActive &&
    !switchingCharacter &&
    !loadingChat &&
    Boolean(activePersonaAvatar)
  ) {
    bootSettledRef.current = true;
  }
  const isInitialBoot = !bootSettledRef.current;

  const entryGateOpen = !isEntryChoreographyBlocking({
    enterStageOpen,
    enterStagePhase,
    switchingCharacter,
    loadingChat,
    timelinesOpen,
  });

  const localHandledSeqRef = useRef(0);
  const handledSeqRef = handledPersonaTransitionSeqRef || localHandledSeqRef;
  const eventSeq = personaTransitionEvent?.seq || 0;
  const eventSource = personaTransitionEvent?.source || 'session';
  const eventFromPersona = personaTransitionEvent?.fromPersona || null;

  useEffect(() => {
    if (!activePersonaAvatar && !personaName) return;

    let resolvedSource = 'refresh';
    let resolvedFromPersona = null;
    if (eventSeq > 0 && eventSeq !== handledSeqRef.current) {
      handledSeqRef.current = eventSeq;
      resolvedSource = eventSource;
      resolvedFromPersona = eventFromPersona;
    } else if (!state.baseline) {
      resolvedSource = 'init';
    }

    dispatch({
      type: 'SYNC',
      persona: {
        avatar: activePersonaAvatar,
        name: personaName,
        avatarUrl: personaAvatarUrl,
      },
      fromPersona: resolvedFromPersona,
      source: resolvedSource,
      isInitialBoot,
      entryGateOpen,
    });
  }, [
    activePersonaAvatar,
    personaName,
    personaAvatarUrl,
    eventSeq,
    eventSource,
    eventFromPersona,
    handledSeqRef,
    isInitialBoot,
    entryGateOpen,
    state.baseline,
  ]);

  useEffect(() => {
    dispatch({
      type: 'GATE_CHANGED',
      entryGateOpen,
      isInitialBoot,
    });
  }, [entryGateOpen, isInitialBoot]);

  const activeKey = state.active?.key || 0;
  useEffect(() => {
    if (!activeKey) return undefined;
    const timer = setTimeout(() => {
      dispatch({ type: 'DISMISS', key: activeKey });
    }, INLINE_SWITCH_MS);
    return () => clearTimeout(timer);
  }, [activeKey]);

  const dismissPersonaSwitch = useCallback((key) => {
    dispatch({ type: 'DISMISS', key });
  }, []);

  const currentPersona = useMemo(
    () => ({
      avatar: activePersonaAvatar,
      name: personaName,
      avatarUrl: personaAvatarUrl,
    }),
    [activePersonaAvatar, personaName, personaAvatarUrl],
  );

  const presentation = useMemo(
    () => resolveComposerPersonaPresentation(state, currentPersona),
    [state, currentPersona],
  );

  return {
    displayPersonaName: presentation.displayName,
    displayPersonaAvatarUrl: presentation.displayAvatarUrl,
    personaChipTransition: presentation.chipTransition,
    dismissPersonaSwitch,
  };
}

