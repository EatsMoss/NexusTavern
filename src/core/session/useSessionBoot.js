import { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react';
import {
  fetchSession,
  patchSession,
  saveLastChat,
  readCachedLastChat,
  writeCachedLastChat,
  readCachedLastChatsMap,
  writeCachedLastChatsMap,
  upsertCachedCharacterLastChat,
  clearCachedCharacterLastChat,
  mergeLastChatsMaps,
  readCachedUiState,
  writeCachedUiState,
  readCachedOnboardingDismissed,
  writeCachedOnboardingDismissed,
  pickNewestSessionSlice,
} from './sessionApi.js';
import { readCachedCustomization } from '@core/customization/customizationApi.js';

function isDemoAvatarId(id) {
  return /^(?:c\d+|c_\d+)$/.test(String(id || ''));
}

export const DEFAULT_STARTER_CARD_AVATARS = Object.freeze([
  'Nexus High.png',
  'Nexus Assistant.png',
]);

const STARTER_CARD_KEY_SET = new Set([
  'nexus high.png',
  'nexus high.json',
  'nexus high',
  'nexus assistant.png',
  'nexus assistant.json',
  'nexus assistant',
]);

export function isDefaultStarterCard(cardOrAvatar) {
  if (!cardOrAvatar) return false;
  if (typeof cardOrAvatar === 'string') {
    return STARTER_CARD_KEY_SET.has(cardOrAvatar.trim().toLowerCase());
  }
  const avatarKey = String(cardOrAvatar.avatar || cardOrAvatar.id || '')
    .trim()
    .toLowerCase();
  const nameKey = String(cardOrAvatar.name || '')
    .trim()
    .toLowerCase();
  return STARTER_CARD_KEY_SET.has(avatarKey) || STARTER_CARD_KEY_SET.has(nameKey);
}

/**
 * Returns `true` when the workspace library is either empty (0 cards) or contains
 * only the built-in clean-launch starter cards (`Nexus High` / `Nexus Assistant`),
 * with zero custom user personas or chat histories created yet.
 */
export function isStarterOnlyLibrary({ cards = [], personas = [] } = {}) {
  const cardList = Array.isArray(cards) ? cards : [];
  if (cardList.length > 2) return false;
  const allStarterCards = cardList.every(
    (card) => isDefaultStarterCard(card) && !(Number(card?.chatsCount) > 0),
  );
  if (!allStarterCards) return false;

  const personaList = Array.isArray(personas) ? personas : [];
  if (personaList.length > 1) return false;
  if (personaList.length === 1) {
    const onlyPersona = personaList[0];
    const pAvatar = String(onlyPersona?.avatar || '').trim().toLowerCase();
    const pDesc = String(onlyPersona?.description || '').trim();
    if ((pAvatar && pAvatar !== 'user-default.png') || pDesc.length > 0) {
      return false;
    }
  }
  return true;
}

/**
 * Coordinates the startup boot pipeline, SplashScreen lifecycle, first-run
 * WelcomeModal onboarding state, UI layout persistence, and last-opened chat
 * restoration/recording across `localStorage` and `PUT /api/system/session`.
 */
export function useSessionBoot({
  isMobile,
  uiSnapshot,
  onHydrateServerUiState,
  loadCardsAndPersonasRef,
}) {
  // Boot splash state (coordinates seamless transition from #bb-early-splash -> full hydration)
  const [bootSplashOpen, setBootSplashOpen] = useState(true);
  const [bootSplashExiting, setBootSplashExiting] = useState(false);
  const [bootStage, setBootStage] = useState({
    statusText: 'Restoring encrypted session & workspace...',
    stepLabel: 'Stage 1 / 3 · Connecting to server',
    progress: 34,
  });
  const bootCompletedRef = useRef(false);
  const bootMountedAtRef = useRef(
    typeof performance !== 'undefined' ? performance.now() : Date.now(),
  );
  const bootTimersRef = useRef([]);

  const scheduleBootVisualStep = useCallback((minElapsedMs, fn) => {
    const isReducedOrLowGpu =
      typeof document !== 'undefined' &&
      (document.documentElement.getAttribute('data-gpu-mode') === 'low' ||
        window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);

    if (isReducedOrLowGpu) {
      fn();
      return;
    }

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const elapsed = now - bootMountedAtRef.current;
    const waitMs = Math.max(0, Math.round(minElapsedMs - elapsed));
    if (waitMs === 0) {
      fn();
      return;
    }
    const timer = setTimeout(fn, waitMs);
    bootTimersRef.current.push(timer);
  }, []);

  // First-run onboarding modal state
  const [welcomeModalOpen, setWelcomeModalOpen] = useState(false);
  const onboardingDismissedRef = useRef(readCachedOnboardingDismissed());

  // Shared session fetch promise & debounced session patch queue
  const sessionPromiseRef = useRef(null);
  const pendingSessionPatchRef = useRef({});
  const sessionPatchTimerRef = useRef(null);
  const sessionBootCompletedRef = useRef(false);
  const uiBootHydratedRef = useRef(Boolean(readCachedUiState()));

  // Chat restoration & active session pointers
  const recordedSessionPointerRef = useRef(null);
  const lastChatsByAvatarRef = useRef(readCachedLastChatsMap());
  const restorePointerRef = useRef(null);
  const restoreCardAppliedRef = useRef(false);
  const restorePointerAppliedRef = useRef(false);

  const isMobileRef = useRef(isMobile);
  isMobileRef.current = isMobile;

  const onHydrateServerUiStateRef = useRef(onHydrateServerUiState);
  onHydrateServerUiStateRef.current = onHydrateServerUiState;

  const ensureSessionPromise = useCallback(() => {
    if (!sessionPromiseRef.current) {
      sessionPromiseRef.current = fetchSession().catch(() => null);
    }
    return sessionPromiseRef.current;
  }, []);

  const flushPendingSessionPatch = useCallback((preferKeepalive = false) => {
    if (sessionPatchTimerRef.current) {
      clearTimeout(sessionPatchTimerRef.current);
      sessionPatchTimerRef.current = null;
    }
    const patch = pendingSessionPatchRef.current;
    if (!patch || Object.keys(patch).length === 0) return;
    pendingSessionPatchRef.current = {};
    patchSession(patch, { preferKeepalive }).catch(() => {});
  }, []);

  const queueSessionPatch = useCallback(
    (partialPatch, options = {}) => {
      pendingSessionPatchRef.current = {
        ...pendingSessionPatchRef.current,
        ...partialPatch,
      };
      if (sessionPatchTimerRef.current) {
        clearTimeout(sessionPatchTimerRef.current);
        sessionPatchTimerRef.current = null;
      }
      if (options.immediate) {
        flushPendingSessionPatch(Boolean(options.preferKeepalive));
        return;
      }
      sessionPatchTimerRef.current = setTimeout(() => {
        flushPendingSessionPatch(false);
      }, 280);
    },
    [flushPendingSessionPatch],
  );

  useEffect(() => {
    const onPageHide = () => flushPendingSessionPatch(true);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('beforeunload', onPageHide);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('beforeunload', onPageHide);
      flushPendingSessionPatch(true);
    };
  }, [flushPendingSessionPatch]);

  useEffect(
    () => () => {
      for (const t of bootTimersRef.current) {
        clearTimeout(t);
      }
      bootTimersRef.current = [];
    },
    [],
  );

  const finishBootSplash = useCallback(() => {
    if (bootCompletedRef.current) return;
    bootCompletedRef.current = true;

    const cachedCfg = readCachedCustomization();
    const splashLowGpuOverride = Boolean(cachedCfg?.system?.lowGpuOverrides?.splashTransition);
    const isReducedOrLowGpu =
      typeof document !== 'undefined' &&
      ((document.documentElement.getAttribute('data-gpu-mode') === 'low' && !splashLowGpuOverride) ||
        window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);

    const cachedSplashStyle = cachedCfg?.splashExitStyle || 'mist';
    // Matches SPLASH_*_UNMOUNT_DELAY_MS in splashMistShader.js (fade: 340, mist: 860, oil: 1120).
    const exitUnmountDelayMs =
      isReducedOrLowGpu || cachedSplashStyle === 'fade'
        ? 340
        : cachedSplashStyle === 'oil'
          ? 1120
          : 860;

    // Ensure the vessel visibly fills through Stage 1 -> 2 -> 3 -> 100% even on
    // sub-50ms localhost SSD boots, while adding 0ms overhead on slower loads.
    scheduleBootVisualStep(960, () => {
      setBootStage((prev) => ({ ...prev, progress: 100 }));
      scheduleBootVisualStep(1420, () => {
        setBootSplashExiting(true);
        const exitTimer = setTimeout(() => {
          setBootSplashOpen(false);
          setBootSplashExiting(false);
        }, exitUnmountDelayMs);
        bootTimersRef.current.push(exitTimer);
      });
    });
  }, [scheduleBootVisualStep]);

  // Dismiss the static #bb-early-splash from index.html synchronously once React SplashScreen mounts
  useLayoutEffect(() => {
    const early = document.getElementById('bb-early-splash');
    if (early) {
      early.remove();
    }
    const earlyStyle = document.getElementById('bb-early-splash-style');
    if (earlyStyle) {
      earlyStyle.remove();
    }
  }, []);

  useEffect(() => {
    // Safety fallback so a slow or unreachable backend never locks the splash forever
    const safetyTimer = setTimeout(() => {
      finishBootSplash();
    }, 8000);
    return () => {
      clearTimeout(safetyTimer);
    };
  }, [finishBootSplash]);

  // Persist workspace UI layout slices once hydration has completed
  const {
    desktopLeftOpen,
    desktopRightOpen,
    leftOpen,
    rightOpen,
    leftTab,
    rightTab,
    activeSheetTab,
    aiSubTab,
    timelinesOpen,
    sheetExpanded,
    charSplitRatio,
  } = uiSnapshot;

  useEffect(() => {
    if (!uiBootHydratedRef.current) return;
    const nextUiState = writeCachedUiState({
      leftOpen: isMobile ? desktopLeftOpen : leftOpen,
      rightOpen: isMobile ? desktopRightOpen : rightOpen,
      leftTab,
      rightTab,
      activeSheetTab,
      aiSubTab,
      timelinesOpen,
      sheetExpanded,
      charSplitRatio,
      updatedAtMs: Date.now(),
    });
    if (nextUiState) {
      queueSessionPatch({ uiState: nextUiState });
    }
  }, [
    isMobile,
    desktopLeftOpen,
    desktopRightOpen,
    leftOpen,
    rightOpen,
    leftTab,
    rightTab,
    activeSheetTab,
    aiSubTab,
    timelinesOpen,
    sheetExpanded,
    charSplitRatio,
    queueSessionPatch,
  ]);

  const markOnboardingDismissed = useCallback(
    (options = {}) => {
      const closeModal = options?.closeModal !== false;
      const wasDismissed = onboardingDismissedRef.current;
      onboardingDismissedRef.current = true;
      writeCachedOnboardingDismissed(true);
      if (closeModal) {
        setWelcomeModalOpen(false);
      }
      if (!wasDismissed || closeModal) {
        queueSessionPatch({ onboardingDismissed: true });
      }
    },
    [queueSessionPatch],
  );

  // Boot sequence: fetch persisted session pointer and library data in parallel,
  // waiting for session hydration right before selecting the restored character.
  useEffect(() => {
    if (sessionBootCompletedRef.current) return undefined;
    const sessionPromise = ensureSessionPromise();

    let cancelled = false;
    let serverOnboardingDismissed = false;

    const sessionHydratedPromise = sessionPromise.then((res) => {
      if (cancelled || sessionBootCompletedRef.current) return undefined;
      sessionBootCompletedRef.current = true;

      serverOnboardingDismissed = Boolean(res?.onboardingDismissed);
      if (serverOnboardingDismissed) {
        onboardingDismissedRef.current = true;
        writeCachedOnboardingDismissed(true);
      }

      const localLastChat = readCachedLastChat();
      const serverLastChat = res?.lastChat || null;
      const bestLastChat = pickNewestSessionSlice(localLastChat, serverLastChat);
      const localMap = readCachedLastChatsMap();
      const { merged: mergedLastChats, localHasNewer } = mergeLastChatsMaps(
        localMap,
        res?.lastChats || null,
      );

      if (bestLastChat?.avatar && bestLastChat?.file) {
        const existingForBoot = mergedLastChats[bestLastChat.avatar];
        const bootTs = Number(bestLastChat.updatedAtMs) || 0;
        if (!existingForBoot || bootTs >= (Number(existingForBoot.updatedAtMs) || 0)) {
          mergedLastChats[bestLastChat.avatar] = {
            file: bestLastChat.file,
            updatedAtMs: bootTs,
          };
        }
      }

      lastChatsByAvatarRef.current = writeCachedLastChatsMap(mergedLastChats);
      if (localHasNewer) {
        queueSessionPatch({ lastChats: mergedLastChats });
      }

      const autoLoadEnabled =
        readCachedCustomization()?.chatAndAi?.autoLoadLastChat !== false;

      if (bestLastChat?.avatar && autoLoadEnabled) {
        restorePointerRef.current = bestLastChat;
        recordedSessionPointerRef.current = bestLastChat;
        if (!localLastChat) {
          writeCachedLastChat(bestLastChat);
        } else if (
          !serverLastChat ||
          (Number(localLastChat.updatedAtMs) || 0) > (Number(serverLastChat.updatedAtMs) || 0)
        ) {
          queueSessionPatch({ lastChat: bestLastChat });
        }
      }

      if (!readCachedUiState() && res?.uiState) {
        onHydrateServerUiStateRef.current?.(res.uiState, isMobileRef.current);
        writeCachedUiState(res.uiState);
      }

      uiBootHydratedRef.current = true;
      scheduleBootVisualStep(340, () => {
        setBootStage((prev) =>
          prev.progress >= 100
            ? prev
            : {
                statusText: 'Loading characters, personas & presets...',
                stepLabel: 'Stage 2 / 3 · Reading SillyTavern library',
                progress: 66,
              },
        );
      });
      return res;
    });

    const loader = loadCardsAndPersonasRef?.current;
    if (typeof loader !== 'function') {
      sessionHydratedPromise.then(() => {
        if (!cancelled) finishBootSplash();
      });
    } else {
      loader({ beforeSelect: sessionHydratedPromise, skipWorlds: true }).then((bootCardsInfo) => {
        if (cancelled) return undefined;
        if (bootCardsInfo?.isStarterLibrary) {
          if (!serverOnboardingDismissed) {
            onboardingDismissedRef.current = false;
            writeCachedOnboardingDismissed(false);
            setWelcomeModalOpen(true);
          }
        } else if (onboardingDismissedRef.current && !serverOnboardingDismissed) {
          queueSessionPatch({ onboardingDismissed: true });
        }
        if (!bootCardsInfo?.count) {
          finishBootSplash();
        } else {
          scheduleBootVisualStep(660, () => {
            setBootStage((prev) =>
              prev.progress >= 100
                ? prev
                : {
                    statusText: 'Opening active timeline...',
                    stepLabel: 'Stage 3 / 3 · Restoring last conversation',
                    progress: 88,
                  },
            );
          });
        }
        return bootCardsInfo;
      });
    }

    return () => {
      cancelled = true;
    };
  }, [
    ensureSessionPromise,
    loadCardsAndPersonasRef,
    queueSessionPatch,
    finishBootSplash,
    scheduleBootVisualStep,
  ]);

  /**
   * Consumes the one-time boot card pointer outside state updaters so React StrictMode
   * remains pure and never drops the restored character ID.
   */
  const consumeRestoredCardAvatar = useCallback((loadedChars) => {
    if (!Array.isArray(loadedChars) || loadedChars.length === 0) return '';
    const shouldRestoreBootCard = !restoreCardAppliedRef.current;
    if (shouldRestoreBootCard) {
      restoreCardAppliedRef.current = true;
    }
    const restoredAvatar = shouldRestoreBootCard ? restorePointerRef.current?.avatar : '';
    return restoredAvatar && loadedChars.some((c) => c.id === restoredAvatar)
      ? restoredAvatar
      : '';
  }, []);

  /**
   * Resolves the remembered chat filename for `avatarId` (preferring the one-time boot
   * pointer on initial load, then falling back to the per-character `lastChats` map).
   */
  const consumeRestoredChatFile = useCallback((avatarId) => {
    const restored = restorePointerRef.current;
    const bootRemembered =
      !restorePointerAppliedRef.current &&
      restored &&
      restored.avatar === avatarId &&
      restored.file
        ? restored.file
        : '';
    if (!restorePointerAppliedRef.current) {
      restorePointerAppliedRef.current = true;
      restorePointerRef.current = null;
    }
    return bootRemembered || lastChatsByAvatarRef.current?.[avatarId]?.file || '';
  }, []);

  const retireRestorePointers = useCallback(() => {
    restoreCardAppliedRef.current = true;
    restorePointerAppliedRef.current = true;
    restorePointerRef.current = null;
  }, []);

  const recordSessionPointer = useCallback((avatar, file = '', options = {}) => {
    const { clearCharacterChat = false } = options;
    if (!avatar || isDemoAvatarId(avatar)) return;
    const cleanFile = typeof file === 'string' ? file.trim() : '';
    const now = Date.now();

    // Any active session transition permanently retires the initial boot pointer.
    restoreCardAppliedRef.current = true;
    restorePointerAppliedRef.current = true;
    restorePointerRef.current = null;

    const prevPerChar = lastChatsByAvatarRef.current?.[avatar] || null;
    if (cleanFile) {
      lastChatsByAvatarRef.current = upsertCachedCharacterLastChat(avatar, cleanFile, now);
    } else if (clearCharacterChat) {
      lastChatsByAvatarRef.current = clearCachedCharacterLastChat(avatar);
    }

    const effectiveGlobalFile =
      cleanFile ||
      (!clearCharacterChat ? lastChatsByAvatarRef.current?.[avatar]?.file || '' : '');

    const previous = recordedSessionPointerRef.current;
    if (
      previous &&
      previous.avatar === avatar &&
      (previous.file || '') === effectiveGlobalFile &&
      (!cleanFile || prevPerChar?.file === cleanFile) &&
      (!clearCharacterChat || !prevPerChar)
    ) {
      return;
    }

    const nextPointer =
      writeCachedLastChat({
        avatar,
        file: effectiveGlobalFile,
        updatedAtMs: now,
      }) || { avatar, file: effectiveGlobalFile, updatedAtMs: now };
    recordedSessionPointerRef.current = nextPointer;
    saveLastChat(
      {
        avatar,
        file: cleanFile || effectiveGlobalFile,
        updatedAtMs: now,
      },
      { clearCharacterChat },
    ).catch(() => {
      recordedSessionPointerRef.current = previous;
    });
  }, []);

  const clearSessionPointer = useCallback(() => {
    if (recordedSessionPointerRef.current === null && !readCachedLastChat()) return;
    recordedSessionPointerRef.current = null;
    writeCachedLastChat(null);
    saveLastChat(null).catch(() => {});
  }, []);

  const forgetDeletedCharactersSession = useCallback((avatarIds) => {
    const ids = Array.isArray(avatarIds) ? avatarIds.filter(Boolean) : [avatarIds].filter(Boolean);
    if (ids.length === 0) return;
    const removeSet = new Set(ids);
    for (const cid of ids) {
      lastChatsByAvatarRef.current = clearCachedCharacterLastChat(cid);
    }
    if (
      recordedSessionPointerRef.current?.avatar &&
      removeSet.has(recordedSessionPointerRef.current.avatar)
    ) {
      recordedSessionPointerRef.current = null;
      writeCachedLastChat(null);
    }
  }, []);

  const forgetDeletedCharacterChats = useCallback((avatarId, deletedFileNames = null) => {
    if (!avatarId) return;
    if (deletedFileNames === null) {
      lastChatsByAvatarRef.current = clearCachedCharacterLastChat(avatarId);
      return;
    }
    const list = Array.isArray(deletedFileNames) ? deletedFileNames : [];
    const rememberedForCard = lastChatsByAvatarRef.current?.[avatarId]?.file || '';
    if (rememberedForCard && list.includes(rememberedForCard)) {
      lastChatsByAvatarRef.current = clearCachedCharacterLastChat(avatarId);
    }
  }, []);

  const [onboardingSetupPending, setOnboardingSetupPending] = useState(false);

  const beginOnboardingSetup = useCallback(() => {
    setOnboardingSetupPending(true);
  }, []);

  const finishOnboardingSetup = useCallback(() => {
    setOnboardingSetupPending(false);
    markOnboardingDismissed();
  }, [markOnboardingDismissed]);

  const openWelcomeModal = useCallback(() => {
    setWelcomeModalOpen(true);
  }, []);

  return {
    bootSplashOpen,
    bootSplashExiting,
    bootStage,
    finishBootSplash,
    welcomeModalOpen,
    openWelcomeModal,
    onboardingSetupPending,
    beginOnboardingSetup,
    finishOnboardingSetup,
    markOnboardingDismissed,
    ensureSessionPromise,
    queueSessionPatch,
    consumeRestoredCardAvatar,
    consumeRestoredChatFile,
    retireRestorePointers,
    recordSessionPointer,
    clearSessionPointer,
    forgetDeletedCharactersSession,
    forgetDeletedCharacterChats,
  };
}

