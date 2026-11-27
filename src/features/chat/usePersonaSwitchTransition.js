import { useState, useReducer, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  createInitialPersonaSwitchState,
  isEntryChoreographyBlocking,
  reducePersonaSwitchChoreography,
  resolveComposerPersonaPresentation,
} from '@core/personas/personaSwitchChoreography.js';

const INLINE_HOLD_MS = 2850;
const INLINE_COLLAPSE_MS = 320;

/**
 * Coordinates the inline composer `PersonaChip` switch choreography with
 * `ScenarioEnterStage` and chat window loading so the M3 tonal capsule expansion
 * fires right after the character / chat entry animation finishes, holds cleanly,
 * and smoothly collapses back into the resting chip.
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
  switchingScenario = false,
  loadingChat = false,
  chatListOpen = false,
  timelinesOpen = false,
}) {
  const [state, dispatch] = useReducer(
    reducePersonaSwitchChoreography,
    undefined,
    createInitialPersonaSwitchState,
  );
  const [collapsingKey, setCollapsingKey] = useState(0);

  const localBootSettledRef = useRef(false);
  const bootSettledRef = personaBootSettledRef || localBootSettledRef;
  if (
    !bootSettledRef.current &&
    !loadingCards &&
    !bootSplashActive &&
    !switchingScenario &&
    !loadingChat &&
    Boolean(activePersonaAvatar)
  ) {
    bootSettledRef.current = true;
  }
  const isInitialBoot = !bootSettledRef.current;

  const entryGateOpen = !isEntryChoreographyBlocking({
    enterStageOpen,
    enterStagePhase,
    switchingScenario,
    loadingChat,
    chatListOpen,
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
    if (!activeKey) {
      setCollapsingKey(0);
      return undefined;
    }
    setCollapsingKey(0);
    let collapseTimer = null;
    const holdTimer = setTimeout(() => {
      setCollapsingKey(activeKey);
      collapseTimer = setTimeout(() => {
        dispatch({ type: 'DISMISS', key: activeKey });
      }, INLINE_COLLAPSE_MS);
    }, INLINE_HOLD_MS);

    return () => {
      clearTimeout(holdTimer);
      if (collapseTimer) clearTimeout(collapseTimer);
    };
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

  const presentation = useMemo(() => {
    const base = resolveComposerPersonaPresentation(state, currentPersona);
    if (base.chipTransition && collapsingKey === base.chipTransition.key) {
      return {
        ...base,
        chipTransition: {
          ...base.chipTransition,
          collapsing: true,
        },
      };
    }
    return base;
  }, [state, currentPersona, collapsingKey]);

  return {
    displayPersonaName: presentation.displayName,
    displayPersonaAvatarUrl: presentation.displayAvatarUrl,
    personaChipTransition: presentation.chipTransition,
    dismissPersonaSwitch,
  };
}

