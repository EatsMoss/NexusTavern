import { useEffect, useCallback } from 'react';
import { getAuthorizedAssetUrl } from '@core/api/apiClient.js';
import { fetchCharacterCard, isDemoCardId } from '@core/cards/cardsApi.js';
import { fetchCharacterChats, fetchChatWindow } from '@core/chats/chatsApi.js';
import { resolvePreferredCharacterChatFile } from '@core/chats/timelineForest.js';
import { getCustomizationRuntimeSnapshot } from '@core/customization/customizationRuntimeStore.js';

/**
 * Loads chat windows and older/newer pages; commits only the current session.
 * Dependencies and returned commands are explicit; no global workspace store.
 */
export function useChatWindow({ sessionState, catalog, setTimelinesOpen, selectedCardIdRef, sessionPersonaHintRef, syncSessionPersona, recordSessionPointer, scrollToChatBottom, selectedCardId, isGroup = false, isGroupRef = null, groups = [], commitLoadedActiveCard, consumeRestoredChatFile, finishBootSplash, pushToast, activeCardFull }) {
  const { olderPrefetchEpochRef, olderPrefetchRef, loadingOlderRef, setLoadingOlderMessages, mapServerMsgToUi, loadedSessionRef, setCommittedChatCardId, setActiveChatFile, setChatFiles, setTimelineChats, setMessages, chatWindowSeqRef, setLoadingChat, setActiveChatWorld, setActiveChatPortraitUrl, setChatMetaStats, setLoadingCardAndChats, cardLoadSeqRef, setChatListMeta, setSwipeIdx, committedChatCardId, activeChatFile, chatFiles, loadingCardAndChats, loadingChat, swipeIdx, paginationStateRef, loadingNewerRef, chatMetaStats } = sessionState;
  const { refreshTimelineChats } = catalog;

  const clearOlderPrefetch = useCallback(() => {
      olderPrefetchEpochRef.current += 1;
      olderPrefetchRef.current = { key: '', limit: 0, promise: null, data: null };
      if (loadingOlderRef.current) {
        loadingOlderRef.current = false;
        setLoadingOlderMessages(false);
      }
    }, [loadingOlderRef, olderPrefetchEpochRef, olderPrefetchRef, setLoadingOlderMessages]);

  const primeOlderMessagesPrefetch = useCallback(
      (cardId, chatFile, beforeIndex, customLimit = null) => {
        if (!cardId || isDemoCardId(cardId) || !chatFile || !(beforeIndex > 0)) {
          return null;
        }
        const baseLimit =
          getCustomizationRuntimeSnapshot()?.chatAndAi?.tailLoadCount || 20;
        const resolvedLimit = Math.min(
          100,
          Math.max(baseLimit, Number(customLimit) || baseLimit),
        );
        const key = `${cardId}::${chatFile}::${beforeIndex}`;
        const existing = olderPrefetchRef.current;
        if (
          existing.key === key &&
          existing.limit >= resolvedLimit &&
          (existing.data || existing.promise)
        ) {
          return existing;
        }

        const epoch = olderPrefetchEpochRef.current;
        const entry = {
          key,
          limit: resolvedLimit,
          data: null,
          promise: null,
        };
        entry.promise = fetchChatWindow(cardId, {
          file: chatFile,
          beforeIndex,
          limit: resolvedLimit,
          isGroup: isGroupRef ? Boolean(isGroupRef.current) : Boolean(isGroup),
        })
          .then((win) => {
            if (
              olderPrefetchEpochRef.current === epoch &&
              win?.found &&
              Array.isArray(win.messages)
            ) {
              const prepared = {
                raw: win,
                mappedMessages: win.messages.map(mapServerMsgToUi),
              };
              if (olderPrefetchRef.current === entry) {
                entry.data = prepared;
                entry.promise = null;
              }
              return prepared;
            }
            if (olderPrefetchRef.current === entry) {
              olderPrefetchRef.current = {
                key: '',
                limit: 0,
                promise: null,
                data: null,
              };
            }
            return null;
          })
          .catch(() => {
            if (olderPrefetchRef.current === entry) {
              olderPrefetchRef.current = {
                key: '',
                limit: 0,
                promise: null,
                data: null,
              };
            }
            return null;
          });

        olderPrefetchRef.current = entry;
        return entry;
      },
      [isGroup, isGroupRef, mapServerMsgToUi, olderPrefetchEpochRef, olderPrefetchRef],
    );

  const resetActiveCardChatSession = useCallback(() => {
      clearOlderPrefetch();
      loadedSessionRef.current = { cardId: null, chatFile: '' };
      setCommittedChatCardId('');
      setActiveChatFile('');
      setChatFiles([]);
      setTimelineChats([]);
      setMessages([]);
      setTimelinesOpen(false);
    }, [clearOlderPrefetch, loadedSessionRef, setActiveChatFile, setChatFiles, setCommittedChatCardId, setMessages, setTimelineChats, setTimelinesOpen]);

  const openChatFileWindow = useCallback(
      async (avatarId, targetFile = null, options = {}) => {
        const { force = false, onBeforeCommit = null } = options;
        if (!avatarId || isDemoCardId(avatarId)) return null;

        // Skip re-fetching if the exact same character and chat file are already open
        if (
          !force &&
          targetFile &&
          loadedSessionRef.current.cardId === avatarId &&
          loadedSessionRef.current.chatFile === targetFile
        ) {
          return null;
        }

        const reqSeq = ++chatWindowSeqRef.current;
        clearOlderPrefetch();
        setLoadingChat(true);
        try {
          const tailLimit =
            getCustomizationRuntimeSnapshot()?.chatAndAi?.tailLoadCount || 20;
          const win = await fetchChatWindow(avatarId, {
            file: targetFile,
            limit: tailLimit,
            isGroup: isGroupRef ? Boolean(isGroupRef.current) : Boolean(isGroup),
          });
          // Ignore late resolution if the user has already switched to another character or chat
          if (selectedCardIdRef.current !== avatarId || chatWindowSeqRef.current !== reqSeq) {
            return null;
          }
          if (win?.found && Array.isArray(win.messages)) {
            onBeforeCommit?.();
            const resolvedName = win.fileName || '';
            loadedSessionRef.current = {
              cardId: avatarId,
              chatFile: resolvedName,
            };
            setActiveChatFile(resolvedName);
            setActiveChatWorld(String(win.chatMetadata?.world_info || ''));
            const storedPortraitUrl =
              win.chatMetadata?.character_portrait_url ||
              win.chatMetadata?.scenario_portrait_url ||
              null;
            setActiveChatPortraitUrl(
              storedPortraitUrl ? getAuthorizedAssetUrl(storedPortraitUrl) : null,
            );
            setCommittedChatCardId(avatarId);
            setMessages(win.messages.map(mapServerMsgToUi));
            setChatMetaStats({
              chatMetadata: win.chatMetadata || {},
              macroHistory: win.macroHistory || null,
              globalMacroVariables: win.globalMacroVariables || {},
              totalMessages: win.totalMessages || 0,
              startIndex: win.startIndex || 0,
              endIndex: win.endIndex || 0,
              hasMoreOlder: Boolean(win.hasMoreOlder),
              olderCount: win.olderCount || 0,
              olderHistoryTokens: Number(win.olderHistoryTokens || 0),
              olderHistoryRawTokens: Number(
                win.olderHistoryRawTokens ?? win.olderHistoryTokens ?? 0,
              ),
              hasUserMessages: Boolean(win.hasUserMessages),
              userMessageCount: Number(win.userMessageCount || 0),
              fileSize: win.fileSize || 0,
              elapsedMs: win.elapsedMs || 0,
              syncStatus: `Tail-First loaded (${win.elapsedMs || 0} ms)`,
            });
            if (win.hasMoreOlder && (win.startIndex || 0) > 0) {
              const warmEpoch = olderPrefetchEpochRef.current;
              setTimeout(() => {
                if (olderPrefetchEpochRef.current === warmEpoch) {
                  primeOlderMessagesPrefetch(avatarId, resolvedName, win.startIndex, tailLimit);
                }
              }, 0);
            }
            const nextHint = {
              chatPersonaAvatar: win.chatPersonaAvatar || null,
              hasUserMessages: Boolean(win.hasUserMessages),
              cardAvatar: avatarId,
            };
            sessionPersonaHintRef.current = nextHint;
            syncSessionPersona(nextHint);
            recordSessionPointer(avatarId, resolvedName);
            scrollToChatBottom();
            return win;
          }
          return null;
        } catch {
          return null;
        } finally {
          if (chatWindowSeqRef.current === reqSeq) {
            setLoadingChat(false);
          }
        }
      },
      [isGroup, isGroupRef, loadedSessionRef, chatWindowSeqRef, clearOlderPrefetch, setLoadingChat, selectedCardIdRef, setActiveChatFile, setActiveChatWorld, setActiveChatPortraitUrl, setCommittedChatCardId, setMessages, mapServerMsgToUi, setChatMetaStats, sessionPersonaHintRef, syncSessionPersona, recordSessionPointer, scrollToChatBottom, olderPrefetchEpochRef, primeOlderMessagesPrefetch],
    );

  useEffect(() => {
      if (!selectedCardId || isDemoCardId(selectedCardId)) {
        setLoadingCardAndChats(false);
        return undefined;
      }
      // Skip re-loading if this character is already the active loaded session
      if (loadedSessionRef.current.cardId === selectedCardId) {
        setCommittedChatCardId(selectedCardId);
        setLoadingCardAndChats(false);
        return undefined;
      }

      let cancelled = false;
      const loadSeq = ++cardLoadSeqRef.current;
      clearOlderPrefetch();
      setLoadingCardAndChats(true);

      const groupMatch = isGroup
        ? (Array.isArray(groups) ? groups.find((g) => g.id === selectedCardId) || null : null)
        : null;

      Promise.all([
        isGroup ? Promise.resolve(groupMatch ? { ...groupMatch, isGroup: true, avatar: groupMatch.id } : null) : fetchCharacterCard(selectedCardId),
        fetchCharacterChats(selectedCardId, { offset: 0, limit: null, isGroup }),
      ])
        .then(async ([full, chatListRes]) => {
          if (cancelled || cardLoadSeqRef.current !== loadSeq || !full) return;

          const files = chatListRes?.chats || [];
          let didCommitCardAndChatList = false;
          const commitCardAndChatList = () => {
            if (didCommitCardAndChatList) return;
            didCommitCardAndChatList = true;
            if (!isGroup) {
              commitLoadedActiveCard(full, { resetIntroState: true });
            }
            setChatFiles(files);
            setTimelineChats(files);
            if ((chatListRes?.totalChats ?? files.length) > files.length) {
              refreshTimelineChats(selectedCardId, { isGroup });
            }
            setChatListMeta({
              totalChats: chatListRes?.totalChats ?? files.length,
              hasMore: Boolean(chatListRes?.hasMore),
              nextOffset: chatListRes?.nextOffset ?? files.length,
              loadingMore: false,
            });
          };

          if (files.length > 0) {
            // Honour the boot pointer or the per-character last-opened chat (`lastChats`),
            // falling back to SillyTavern's `card.chat` / freshest substantive conversation.
            const perCharRemembered = consumeRestoredChatFile(selectedCardId);

            const targetFileName =
              resolvePreferredCharacterChatFile(files, {
                rememberedFile: perCharRemembered,
                cardChat: full.chat || '',
              }) ||
              chatListRes?.defaultChatFile ||
              files[0].fileName;

            const opened = await openChatFileWindow(selectedCardId, targetFileName, {
              force: true,
              onBeforeCommit: commitCardAndChatList,
            });
            if (cancelled || cardLoadSeqRef.current !== loadSeq) return;
            // A stale pointer whose file vanished between listing and opening still
            // needs a working chat, so retry once with the fallback chat.
            if (!opened) {
              const fallbackFileName =
                resolvePreferredCharacterChatFile(
                  files.filter((f) => f.fileName !== targetFileName),
                  { rememberedFile: '', cardChat: full.chat || '' },
                ) || files[0]?.fileName;
              if (fallbackFileName && fallbackFileName !== targetFileName) {
                await openChatFileWindow(selectedCardId, fallbackFileName, {
                  force: true,
                  onBeforeCommit: commitCardAndChatList,
                });
              } else if (fallbackFileName) {
                await openChatFileWindow(selectedCardId, fallbackFileName, {
                  force: true,
                  onBeforeCommit: commitCardAndChatList,
                });
              }
              if (cancelled || cardLoadSeqRef.current !== loadSeq) return;
            }
            if (!didCommitCardAndChatList) {
              commitCardAndChatList();
              clearOlderPrefetch();
              loadedSessionRef.current = { cardId: selectedCardId, chatFile: '' };
              setActiveChatFile('');
              setActiveChatWorld('');
              setActiveChatPortraitUrl(null);
              setMessages([]);
              setChatMetaStats({
                totalMessages: 0,
                startIndex: 0,
                endIndex: 0,
                hasMoreOlder: false,
                olderCount: 0,
                olderHistoryTokens: 0,
                olderHistoryRawTokens: 0,
                hasUserMessages: false,
                userMessageCount: 0,
                fileSize: 0,
                elapsedMs: 0,
                syncStatus: '',
              });
              setCommittedChatCardId(selectedCardId);
            }
          } else {
            commitCardAndChatList();
            clearOlderPrefetch();
            loadedSessionRef.current = { cardId: selectedCardId, chatFile: '' };
            setActiveChatFile('');
            setActiveChatWorld('');
            setActiveChatPortraitUrl(null);
            recordSessionPointer(selectedCardId, '', { clearCharacterChat: true });
            const allGreetings = [
              full.first_mes,
              ...(full.alternate_greetings || []),
            ].filter((g) => g !== undefined && g !== null && g !== '');
            setSwipeIdx(0);
            setChatMetaStats({
              totalMessages: allGreetings.length > 0 ? 1 : 0,
              startIndex: 0,
              endIndex: allGreetings.length > 0 ? 1 : 0,
              hasMoreOlder: false,
              olderCount: 0,
              olderHistoryTokens: 0,
              hasUserMessages: false,
              userMessageCount: 0,
              fileSize: 0,
              elapsedMs: 0,
              syncStatus: 'Previewing card greetings (no .jsonl yet)',
            });
            const emptyHint = {
              chatPersonaAvatar: null,
              hasUserMessages: false,
              cardAvatar: selectedCardId,
            };
            sessionPersonaHintRef.current = emptyHint;
            syncSessionPersona(emptyHint);
            setCommittedChatCardId(selectedCardId);
            if (allGreetings.length > 0) {
              setMessages([
                {
                  id: `intro-${full.avatar}`,
                  index: 0,
                  sender: full.name,
                  isUser: false,
                  time: 'Intro',
                  tokens: Math.max(12, Math.ceil((allGreetings[0] || '').length / 3.8)),
                  text: allGreetings[0],
                  swipes: allGreetings,
                  swipeId: 0,
                  swipeCount: allGreetings.length,
                },
              ]);
            } else {
              setMessages([]);
            }
          }
          if (!cancelled && cardLoadSeqRef.current === loadSeq) {
            setLoadingCardAndChats(false);
            finishBootSplash();
          }
        })
        .catch((err) => {
          if (!cancelled && cardLoadSeqRef.current === loadSeq) {
            setLoadingCardAndChats(false);
            finishBootSplash();
            pushToast({
              variant: 'error',
              message: err?.message || 'Failed to load character chats',
            });
          }
        });

      return () => {
        cancelled = true;
      };
    }, [selectedCardId, isGroup, groups, clearOlderPrefetch, commitLoadedActiveCard, consumeRestoredChatFile, openChatFileWindow, refreshTimelineChats, sessionPersonaHintRef, syncSessionPersona, recordSessionPointer, finishBootSplash, pushToast, loadedSessionRef, cardLoadSeqRef, setLoadingCardAndChats, setCommittedChatCardId, setChatFiles, setTimelineChats, setChatListMeta, setActiveChatFile, setActiveChatWorld, setActiveChatPortraitUrl, setSwipeIdx, setChatMetaStats, setMessages]);

  useEffect(() => {
      if (
        !selectedCardId ||
        committedChatCardId !== selectedCardId ||
        activeChatFile ||
        chatFiles.length > 0 ||
        loadingCardAndChats ||
        loadingChat ||
        !activeCardFull ||
        activeCardFull.avatar !== selectedCardId
      ) {
        return;
      }
      const allGreetings = [
        activeCardFull.first_mes,
        ...(activeCardFull.alternate_greetings || []),
      ].filter((g) => g !== undefined && g !== null && g !== '');

      setMessages((prev) => {
        if (chatMetaStats.syncStatus === 'Unsaved new chat') return prev;
        if (allGreetings.length === 0) {
          return prev.length === 0 ? prev : [];
        }
        const clampedSwipe = Math.max(0, Math.min(swipeIdx, allGreetings.length - 1));
        const curText = allGreetings[clampedSwipe] || allGreetings[0] || '';
        if (
          prev.length === 1 &&
          prev[0]?.id === `intro-${activeCardFull.avatar}` &&
          prev[0]?.text === curText &&
          prev[0]?.swipeCount === allGreetings.length &&
          Array.isArray(prev[0]?.swipes) &&
          prev[0].swipes.length === allGreetings.length &&
          prev[0].swipes.every((s, idx) => s === allGreetings[idx])
        ) {
          return prev;
        }
        return [
          {
            id: `intro-${activeCardFull.avatar}`,
            index: 0,
            sender: activeCardFull.name,
            isUser: false,
            time: 'Intro',
            tokens: Math.max(12, Math.ceil(curText.length / 3.8)),
            text: curText,
            swipes: allGreetings,
            swipeId: clampedSwipe,
            swipeCount: allGreetings.length,
          },
        ];
      });
    }, [selectedCardId, committedChatCardId, activeChatFile, chatFiles.length, loadingCardAndChats, loadingChat, activeCardFull, swipeIdx, setMessages, chatMetaStats.syncStatus]);

  const handleLoadOlderMessages = useCallback(
      async (options = {}) => {
        const { limit: requestedLimit = null, onBeforeCommit = null } = options || {};
        const snap = paginationStateRef.current;
        if (
          !snap.selectedCardId ||
          !snap.activeChatFile ||
          !snap.hasMoreOlder ||
          snap.loadingChat ||
          loadingOlderRef.current ||
          loadedSessionRef.current.cardId !== snap.selectedCardId ||
          loadedSessionRef.current.chatFile !== snap.activeChatFile
        ) {
          return false;
        }

        const cardId = snap.selectedCardId;
        const chatFile = snap.activeChatFile;
        const beforeIndex = snap.startIndex;
        const baseLimit =
          getCustomizationRuntimeSnapshot()?.chatAndAi?.tailLoadCount || 20;
        const desiredLimit = Math.min(
          100,
          Math.max(baseLimit, Number(requestedLimit) || baseLimit),
        );
        const cacheKey = `${cardId}::${chatFile}::${beforeIndex}`;
        const epoch = olderPrefetchEpochRef.current;

        const commitPreparedBatch = (prepared) => {
          if (!prepared?.raw || !Array.isArray(prepared.mappedMessages)) {
            return false;
          }
          if (
            olderPrefetchEpochRef.current !== epoch ||
            loadedSessionRef.current.cardId !== cardId ||
            loadedSessionRef.current.chatFile !== chatFile ||
            paginationStateRef.current.selectedCardId !== cardId ||
            paginationStateRef.current.activeChatFile !== chatFile ||
            paginationStateRef.current.startIndex !== beforeIndex
          ) {
            return false;
          }

          const olderWin = prepared.raw;
          const olderMapped = prepared.mappedMessages;
          if (olderMapped.length === 0) {
            return false;
          }

          onBeforeCommit?.();

          paginationStateRef.current = {
            ...paginationStateRef.current,
            startIndex: olderWin.startIndex,
            hasMoreOlder: Boolean(olderWin.hasMoreOlder),
          };

          if (olderPrefetchRef.current.key === cacheKey) {
            olderPrefetchRef.current = {
              key: '',
              limit: 0,
              promise: null,
              data: null,
            };
          }

          setMessages((prev) => [...olderMapped, ...prev]);
          setChatMetaStats((prev) => ({
            ...prev,
            startIndex: olderWin.startIndex,
            chatMetadata: olderWin.chatMetadata || prev.chatMetadata,
            macroHistory: olderWin.macroHistory || prev.macroHistory,
            globalMacroVariables: olderWin.globalMacroVariables || prev.globalMacroVariables,
            hasMoreOlder: Boolean(olderWin.hasMoreOlder),
            olderCount: olderWin.olderCount || 0,
            olderHistoryTokens: Number(olderWin.olderHistoryTokens || 0),
            olderHistoryRawTokens: Number(
              olderWin.olderHistoryRawTokens ?? olderWin.olderHistoryTokens ?? 0,
            ),
            elapsedMs: olderWin.elapsedMs || 0,
            syncStatus: `Prepended #${olderWin.startIndex + 1}..${olderWin.endIndex} (${olderWin.elapsedMs || 0} ms)`,
          }));

          if (olderWin.hasMoreOlder && olderWin.startIndex > 0) {
            primeOlderMessagesPrefetch(
              cardId,
              chatFile,
              olderWin.startIndex,
              desiredLimit,
            );
          }
          return true;
        };

        // Zero-latency path: the next older window is already warm in memory!
        const cached = olderPrefetchRef.current;
        if (cached.key === cacheKey && cached.data) {
          return commitPreparedBatch(cached.data);
        }

        loadingOlderRef.current = true;
        setLoadingOlderMessages(true);
        try {
          const entry =
            cached.key === cacheKey && cached.promise
              ? cached
              : primeOlderMessagesPrefetch(cardId, chatFile, beforeIndex, desiredLimit);
          const prepared = entry?.promise ? await entry.promise : entry?.data || null;
          return commitPreparedBatch(prepared);
        } finally {
          loadingOlderRef.current = false;
          setLoadingOlderMessages(false);
        }
      },
      [loadedSessionRef, loadingOlderRef, olderPrefetchEpochRef, olderPrefetchRef, paginationStateRef, primeOlderMessagesPrefetch, setChatMetaStats, setLoadingOlderMessages, setMessages],
    );

  const handleLoadNewerMessages = useCallback(async ({ onBeforeCommit } = {}) => {
      if (loadingNewerRef.current || loadingChat || !chatMetaStats.hasMoreNewer) return;
      loadingNewerRef.current = true;
      const epoch = olderPrefetchEpochRef.current;
      const endIndex = chatMetaStats.endIndex;
      try {
        const win = await fetchChatWindow(selectedCardId, {
          file: activeChatFile, afterIndex: endIndex,
          limit: getCustomizationRuntimeSnapshot()?.chatAndAi?.tailLoadCount || 20,
        });
        if (epoch !== olderPrefetchEpochRef.current || selectedCardIdRef.current !== selectedCardId) return;
        onBeforeCommit?.();
        setMessages((prev) => [...prev, ...win.messages.map(mapServerMsgToUi)]);
        setChatMetaStats((prev) => ({ ...prev, endIndex: win.endIndex, hasMoreNewer: Boolean(win.hasMoreNewer) }));
      } catch (err) {
        pushToast({ variant: 'error', message: err?.message || 'Failed to load continuation' });
      } finally {
        loadingNewerRef.current = false;
      }
    }, [loadingNewerRef, loadingChat, chatMetaStats.hasMoreNewer, chatMetaStats.endIndex, olderPrefetchEpochRef, selectedCardId, activeChatFile, selectedCardIdRef, setMessages, setChatMetaStats, mapServerMsgToUi, pushToast]);

  return {
    clearOlderPrefetch,
    primeOlderMessagesPrefetch,
    resetActiveCardChatSession,
    openChatFileWindow,
    handleLoadOlderMessages,
    handleLoadNewerMessages,
  };
}
