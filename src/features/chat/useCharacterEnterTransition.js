import { useState, useEffect, useRef, useCallback } from 'react';
import { computePortraitFlightTransform } from '@ui/index.js';

const HOLD_ON_SWITCH_MS = 820;
const HOLD_ON_BOOT_MS = 920;
const HOLD_FAST_SWITCH_MS = 260;
const HOLD_FAST_BOOT_MS = 320;
const FADE_FALLBACK_MS = 230;
const FAST_FADE_MS = 160;
const FLIGHT_SAFETY_TIMEOUT_MS = 640;

function shouldSkipPortraitFlight() {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return true;
  }
  const root = document.documentElement;
  if (
    root.getAttribute('data-reduced-motion') === 'true' ||
    root.getAttribute('data-hide-chat-avatars') === 'true'
  ) {
    return true;
  }
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) {
    return true;
  }
  return false;
}

export function useCharacterEnterTransition({
  characterEnterToken = 0,
  completedCharacterEnterToken = 0,
  onCompleteCharacterEnter,
  hasActiveCharacter = false,
  isDemoCard = false,
  bootSplashActive = false,
  switchingCharacter = false,
  loadingChat = false,
  timelinesOpen = false,
  messagesCount = 0,
  streamRef,
  animationsEnabled = true,
  portraitMode = 'full', // 'full' | 'fast'
}) {
  const isFastMode = portraitMode === 'fast';
  const heroPortraitRef = useRef(null);
  const [transition, setTransition] = useState(() => {
    const shouldStart =
      animationsEnabled &&
      characterEnterToken > 0 &&
      characterEnterToken !== completedCharacterEnterToken &&
      hasActiveCharacter &&
      !isDemoCard;
    return {
      token: shouldStart ? characterEnterToken : 0,
      phase: shouldStart ? 'entering' : 'idle',
      isBootRun: Boolean(shouldStart && bootSplashActive),
      flight: null,
      holdDone: false,
    };
  });

  const pendingNewToken =
    animationsEnabled &&
    hasActiveCharacter &&
    !isDemoCard &&
    characterEnterToken > 0 &&
    characterEnterToken !== completedCharacterEnterToken &&
    transition.token !== characterEnterToken;

  if (pendingNewToken) {
    setTransition({
      token: characterEnterToken,
      phase: 'entering',
      isBootRun: Boolean(bootSplashActive),
      flight: null,
      holdDone: false,
    });
  }

  if ((!hasActiveCharacter || isDemoCard || !animationsEnabled) && transition.phase !== 'idle') {
    setTransition({
      token: characterEnterToken || transition.token,
      phase: 'idle',
      isBootRun: false,
      flight: null,
      holdDone: false,
    });
  }

  const finishTransition = useCallback(
    (tokenToFinish) => {
      setTransition((prev) => {
        if (prev.phase === 'idle') return prev;
        return {
          ...prev,
          phase: 'idle',
          flight: null,
          holdDone: false,
        };
      });
      if (tokenToFinish > 0) {
        onCompleteCharacterEnter?.(tokenToFinish);
      }
    },
    [onCompleteCharacterEnter],
  );
  const activeTokenRef = useRef(transition.token);
  useEffect(() => {
    activeTokenRef.current = transition.token;
  }, [transition.token]);

  // If character entry animations are disabled, mark token completed immediately
  useEffect(() => {
    if (
      !animationsEnabled &&
      hasActiveCharacter &&
      !isDemoCard &&
      characterEnterToken > 0 &&
      characterEnterToken !== completedCharacterEnterToken
    ) {
      onCompleteCharacterEnter?.(characterEnterToken);
    }
  }, [
    animationsEnabled,
    hasActiveCharacter,
    isDemoCard,
    characterEnterToken,
    completedCharacterEnterToken,
    onCompleteCharacterEnter,
  ]);

  useEffect(() => {
    if (transition.phase !== 'entering' || transition.holdDone) {
      return undefined;
    }
    if (bootSplashActive || switchingCharacter) {
      return undefined;
    }

    const holdMs = isFastMode
      ? transition.isBootRun
        ? HOLD_FAST_BOOT_MS
        : HOLD_FAST_SWITCH_MS
      : transition.isBootRun
        ? HOLD_ON_BOOT_MS
        : HOLD_ON_SWITCH_MS;
    const timer = setTimeout(() => {
      setTransition((prev) =>
        prev.phase === 'entering' && prev.token === transition.token
          ? { ...prev, holdDone: true }
          : prev,
      );
    }, holdMs);

    return () => clearTimeout(timer);
  }, [
    transition.phase,
    transition.holdDone,
    transition.isBootRun,
    transition.token,
    bootSplashActive,
    switchingCharacter,
    isFastMode,
  ]);

  useEffect(() => {
    if (transition.phase !== 'entering' || !transition.holdDone) {
      return undefined;
    }
    if (bootSplashActive || switchingCharacter || loadingChat) {
      return undefined;
    }

    const runToken = transition.token;

    if (timelinesOpen || messagesCount <= 0 || isFastMode || shouldSkipPortraitFlight()) {
      setTransition((prev) =>
        prev.token === runToken ? { ...prev, phase: 'fading', flight: null } : prev,
      );
      const fadeTimer = setTimeout(() => {
        finishTransition(runToken);
      }, isFastMode ? FAST_FADE_MS : FADE_FALLBACK_MS);
      return () => clearTimeout(fadeTimer);
    }

    let raf1 = 0;
    let raf2 = 0;
    let safetyTimer = 0;

    raf1 = requestAnimationFrame(() => {
      const streamEl = streamRef?.current;
      if (streamEl && streamEl.scrollHeight > streamEl.clientHeight) {
        streamEl.scrollTop = streamEl.scrollHeight;
      }

      raf2 = requestAnimationFrame(() => {
        const sEl = streamRef?.current;
        if (sEl && sEl.scrollHeight > sEl.clientHeight) {
          sEl.scrollTop = sEl.scrollHeight;
        }

        const srcEl = heroPortraitRef.current;
        const lastSlotEl = sEl?.querySelector?.('.bb-chat-viewport__slot--last') || null;
        const desktopAvatar = lastSlotEl?.querySelector?.('.bb-chat-msg-card__avatar') || null;
        const inlineAvatar =
          lastSlotEl?.querySelector?.('.bb-chat-msg-card__inline-avatar') || null;

        let targetEl = null;

        if (desktopAvatar && desktopAvatar.getBoundingClientRect().width > 0) {
          targetEl = desktopAvatar;
        } else if (inlineAvatar && inlineAvatar.getBoundingClientRect().width > 0) {
          targetEl = inlineAvatar;
        }

        const computed =
          srcEl && targetEl
            ? computePortraitFlightTransform(
                srcEl.getBoundingClientRect(),
                targetEl.getBoundingClientRect(),
                {
                  targetIsCircular: targetEl === inlineAvatar && Boolean(targetEl.closest('.bb-chat-msg-card--header')),
                },
              )
            : null;

        if (!computed) {
          setTransition((prev) =>
            prev.token === runToken ? { ...prev, phase: 'fading', flight: null } : prev,
          );
          safetyTimer = setTimeout(() => finishTransition(runToken), FADE_FALLBACK_MS);
          return;
        }

        // Frame 1 of 2-frame FLIP: arm CSS transition with explicit resting `fromTransform`
        setTransition((prev) =>
          prev.token === runToken ? { ...prev, phase: 'arming', flight: computed } : prev,
        );
      });
    });

    return () => {
      if (raf1) cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
      if (safetyTimer) clearTimeout(safetyTimer);
    };
  }, [
    transition.phase,
    transition.holdDone,
    transition.token,
    bootSplashActive,
    switchingCharacter,
    loadingChat,
    timelinesOpen,
    messagesCount,
    streamRef,
    finishTransition,
    isFastMode,
  ]);

  // Frame 2 of 2-frame FLIP: flush the armed resting styles, then trigger `flying`
  useEffect(() => {
    if (transition.phase !== 'arming' || !transition.flight) {
      return undefined;
    }
    const runToken = transition.token;
    const raf = requestAnimationFrame(() => {
      heroPortraitRef.current?.getBoundingClientRect();
      setTransition((prev) =>
        prev.token === runToken && prev.phase === 'arming'
          ? { ...prev, phase: 'flying' }
          : prev,
      );
    });

    return () => cancelAnimationFrame(raf);
  }, [transition.phase, transition.flight, transition.token]);

  const beginOverlapSettle = useCallback((tokenToSettle) => {
    setTransition((prev) => {
      if (prev.token !== tokenToSettle) return prev;
      if (prev.phase !== 'flying') return prev;
      return { ...prev, phase: 'reveal-underneath' };
    });
  }, []);

  // Safety timeout while `flying` in case `transitionend` is suppressed in background tabs
  useEffect(() => {
    if (transition.phase !== 'flying') {
      return undefined;
    }
    const runToken = transition.token;
    const safetyTimer = setTimeout(() => {
      beginOverlapSettle(runToken);
    }, FLIGHT_SAFETY_TIMEOUT_MS);
    return () => clearTimeout(safetyTimer);
  }, [transition.phase, transition.token, beginOverlapSettle]);

  // Step 3a (`reveal-underneath`): unhide the real portrait beneath while keeping the
  // landed clone at `opacity: 1` for 2 animation frames so GPU rasterization completes.
  useEffect(() => {
    if (transition.phase !== 'reveal-underneath') {
      return undefined;
    }
    const runToken = transition.token;
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        setTransition((prev) =>
          prev.token === runToken && prev.phase === 'reveal-underneath'
            ? { ...prev, phase: 'settling' }
            : prev,
        );
      });
    });
    return () => {
      cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
    };
  }, [transition.phase, transition.token]);

  // Step 3b (`settling`): smoothly dissolve the landed clone over 150ms, then complete entry
  useEffect(() => {
    if (transition.phase !== 'settling') {
      return undefined;
    }
    const runToken = transition.token;
    const settleTimer = setTimeout(() => {
      finishTransition(runToken);
    }, 150);
    return () => clearTimeout(settleTimer);
  }, [transition.phase, transition.token, finishTransition]);

  const handleFlightTransitionEnd = useCallback(() => {
    beginOverlapSettle(activeTokenRef.current);
  }, [beginOverlapSettle]);

  const isOpen = transition.phase !== 'idle';
  const hideTargetPortrait =
    !isFastMode &&
    (transition.phase === 'entering' ||
      transition.phase === 'arming' ||
      transition.phase === 'flying');

  return {
    heroPortraitRef,
    enterStageOpen: isOpen,
    enterStagePhase: transition.phase === 'idle' ? 'entering' : transition.phase,
    enterStageReplayKey: transition.token,
    enterStageFlight: transition.flight,
    hideTargetPortrait,
    handleFlightTransitionEnd,
  };
}

