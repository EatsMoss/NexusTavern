import { useState, useEffect, useRef, useCallback } from 'react';
import { computePortraitFlightTransform } from '@ui/index.js';

const HOLD_ON_SWITCH_MS = 820;
const HOLD_ON_BOOT_MS = 920;
const FADE_FALLBACK_MS = 230;
const FLIGHT_SAFETY_TIMEOUT_MS = 640;
const TOP_BRANCH_HOLD_MS = 3000;
const TOP_BRANCH_EXIT_MS = 440;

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
}) {
  const heroPortraitRef = useRef(null);
  const [transition, setTransition] = useState(() => {
    const shouldStart =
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

  if ((!hasActiveCharacter || isDemoCard) && transition.phase !== 'idle') {
    setTransition({
      token: transition.token,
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

  const enterTopHold = useCallback(
    (tokenToHold) => {
      setTransition((prev) => {
        if (prev.phase === 'idle' || prev.token !== tokenToHold) return prev;
        return {
          ...prev,
          phase: 'lingering',
          flight: null,
          holdDone: false,
        };
      });
      if (tokenToHold > 0) {
        onCompleteCharacterEnter?.(tokenToHold);
      }
    },
    [onCompleteCharacterEnter],
  );
  const activeTokenRef = useRef(transition.token);
  useEffect(() => {
    activeTokenRef.current = transition.token;
  }, [transition.token]);

  useEffect(() => {
    if (transition.phase !== 'entering' || transition.holdDone) {
      return undefined;
    }
    if (bootSplashActive || switchingCharacter) {
      return undefined;
    }

    const holdMs = transition.isBootRun ? HOLD_ON_BOOT_MS : HOLD_ON_SWITCH_MS;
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
  ]);

  useEffect(() => {
    if (transition.phase !== 'entering' || !transition.holdDone) {
      return undefined;
    }
    if (bootSplashActive || switchingCharacter || loadingChat) {
      return undefined;
    }

    const runToken = transition.token;

    if (timelinesOpen) {
      setTransition((prev) =>
        prev.token === runToken ? { ...prev, phase: 'fading', flight: null } : prev,
      );
      const fadeTimer = setTimeout(() => {
        finishTransition(runToken);
      }, FADE_FALLBACK_MS);
      return () => clearTimeout(fadeTimer);
    }

    if (messagesCount <= 0 || shouldSkipPortraitFlight()) {
      setTransition((prev) =>
        prev.token === runToken ? { ...prev, phase: 'fading', flight: null } : prev,
      );
      const fadeTimer = setTimeout(() => {
        enterTopHold(runToken);
      }, FADE_FALLBACK_MS);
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
        let targetRadiusPx = 7;

        if (desktopAvatar && desktopAvatar.getBoundingClientRect().width > 0) {
          targetEl = desktopAvatar;
          targetRadiusPx = 7;
        } else if (inlineAvatar && inlineAvatar.getBoundingClientRect().width > 0) {
          targetEl = inlineAvatar;
          targetRadiusPx = 9;
        }

        const computed =
          srcEl && targetEl
            ? computePortraitFlightTransform(
                srcEl.getBoundingClientRect(),
                targetEl.getBoundingClientRect(),
                { sourceRadiusPx: 12, targetRadiusPx },
              )
            : null;

        if (!computed) {
          setTransition((prev) =>
            prev.token === runToken ? { ...prev, phase: 'fading', flight: null } : prev,
          );
          safetyTimer = setTimeout(() => enterTopHold(runToken), FADE_FALLBACK_MS);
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
    enterTopHold,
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

  // Step 3b (`settling`): smoothly dissolve the landed clone over 145ms, then keep the top branch map visible for 3s
  useEffect(() => {
    if (transition.phase !== 'settling') {
      return undefined;
    }
    const runToken = transition.token;
    const settleTimer = setTimeout(() => {
      enterTopHold(runToken);
    }, 150);
    return () => clearTimeout(settleTimer);
  }, [transition.phase, transition.token, enterTopHold]);

  // Step 4a (`lingering`): hold the top branch visual on its soft surface for 3 seconds
  useEffect(() => {
    if (transition.phase !== 'lingering') {
      return undefined;
    }
    if (timelinesOpen) {
      finishTransition(transition.token);
      return undefined;
    }
    const runToken = transition.token;
    const holdTimer = setTimeout(() => {
      setTransition((prev) =>
        prev.token === runToken && prev.phase === 'lingering'
          ? { ...prev, phase: 'lingering-out' }
          : prev,
      );
    }, TOP_BRANCH_HOLD_MS);
    return () => clearTimeout(holdTimer);
  }, [transition.phase, transition.token, timelinesOpen, finishTransition]);

  // Step 4b (`lingering-out`): fade out the top branch visual smoothly
  useEffect(() => {
    if (transition.phase !== 'lingering-out') {
      return undefined;
    }
    const runToken = transition.token;
    const exitTimer = setTimeout(() => {
      finishTransition(runToken);
    }, TOP_BRANCH_EXIT_MS);
    return () => clearTimeout(exitTimer);
  }, [transition.phase, transition.token, finishTransition]);

  const handleFlightTransitionEnd = useCallback(() => {
    beginOverlapSettle(activeTokenRef.current);
  }, [beginOverlapSettle]);

  const isOpen = transition.phase !== 'idle';
  const hideTargetPortrait =
    transition.phase === 'entering' ||
    transition.phase === 'arming' ||
    transition.phase === 'flying';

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

