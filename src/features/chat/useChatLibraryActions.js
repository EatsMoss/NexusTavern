import { useCallback } from 'react';
import { getAuthorizedAssetUrl } from '@core/api/apiClient.js';
import { isDemoCardId, deriveCardChatSummaryPatch } from '@core/cards/cardsApi.js';
import { fetchCharacterChats, createNewChat, branchCharacterChat, deleteCharacterChats, deleteAllCharacterChats, deduplicateCharacterChats, cleanDeadEndCharacterChats, downloadCharacterChatsZip, importCharacterChats } from '@core/chats/chatsApi.js';
import { resolvePreferredCharacterChatFile } from '@core/chats/timelineForest.js';
import { readFileAsBase64 } from '@core/utils/imageCodec.js';
import { useLegacyBranchMigration } from './useLegacyBranchMigration.js';

/**
 * Creates, branches, imports, exports, and removes chat files and legacy branches.
 * Dependencies and returned commands are explicit; no global workspace store.
 */
export function useChatLibraryActions({ sessionState, window, catalog, generation, selectedCardId, sessionPersonaHintRef, syncSessionPersona, recordSessionPointer, patchCardChatSummary, pushToast, forgetDeletedCharacterChats, activeCardFull, groups, handleDeleteCard, setTimelinesOpen, activeIntroIdx, setActiveIntroIdx, scrollToChatBottom, selectedCardIdRef }) {
  const { loadingChat, setLoadingChat, setChatFiles, setTimelineChats, setChatListMeta, loadedSessionRef, setActiveChatFile, setActiveChatWorld, setActiveChatPortraitUrl, setCommittedChatCardId, mapServerMsgToUi, setMessages, setChatMetaStats, activeChatFile, chatBulkBusy, setChatBulkBusy, deduplicating, setDuplicatePlanDialog, duplicatePlanDialog, setDeduplicating, cleaningDeadEnds, setDeadEndPlanDialog, deadEndPlanDialog, setCleaningDeadEnds, creatingNewChatRef, chatWindowSeqRef, setActiveCheckpointId, setTimelineRefreshKey } = sessionState;
  const { openChatFileWindow } = window;
  const { reloadActiveCharacterChatList } = catalog;
  const { isGenerating } = generation;

  const handleBranchChatFromList = useCallback(
      async (fileName) => {
        if (!fileName || !selectedCardId || isDemoCardId(selectedCardId) || loadingChat) {
          return;
        }
        setLoadingChat(true);
        try {
          const branched = await branchCharacterChat(selectedCardId, fileName);
          const chatListRes = await fetchCharacterChats(selectedCardId, {
            offset: 0,
            limit: null,
          });
          const files = chatListRes?.chats || [];
          setChatFiles(files);
          setTimelineChats(files);
          setChatListMeta({
            totalChats: chatListRes?.totalChats ?? files.length,
            hasMore: Boolean(chatListRes?.hasMore),
            nextOffset: chatListRes?.nextOffset ?? files.length,
            loadingMore: false,
          });
          if (branched?.fileName) {
            const targetCardId = selectedCardId;
            loadedSessionRef.current = {
              cardId: targetCardId,
              chatFile: branched.fileName,
            };
            setActiveChatFile(branched.fileName);
            setActiveChatWorld(String(branched.chatMetadata?.world_info || ''));
            const branchedPortraitUrl =
              branched.chatMetadata?.character_portrait_url ||
              branched.chatMetadata?.scenario_portrait_url ||
              null;
            setActiveChatPortraitUrl(
              branchedPortraitUrl ? getAuthorizedAssetUrl(branchedPortraitUrl) : null,
            );
            setCommittedChatCardId(targetCardId);
            const branchedUiMessages = (branched.messages || []).map(mapServerMsgToUi);
            setMessages(branchedUiMessages);
            setChatMetaStats({
              totalMessages: branched.totalMessages || 0,
              chatMetadata: branched.chatMetadata || {},
              macroHistory: branched.macroHistory || null,
              globalMacroVariables: branched.globalMacroVariables || {},
              startIndex: branched.startIndex || 0,
              endIndex: branched.endIndex || 0,
              hasMoreOlder: Boolean(branched.hasMoreOlder),
              olderCount: branched.olderCount || 0,
              olderHistoryTokens: Number(branched.olderHistoryTokens || 0),
              olderHistoryRawTokens: Number(
                branched.olderHistoryRawTokens ?? branched.olderHistoryTokens ?? 0,
              ),
              hasUserMessages: Boolean(branched.hasUserMessages),
              userMessageCount: Number(branched.userMessageCount || 0),
              fileSize: branched.fileSize || 0,
              elapsedMs: branched.elapsedMs || 0,
              syncStatus: `Branched chat ${branched.fileName} (${branched.elapsedMs || 0} ms)`,
            });
            const nextHint = {
              chatPersonaAvatar: branched.chatPersonaAvatar || null,
              hasUserMessages: Boolean(branched.hasUserMessages),
              cardAvatar: targetCardId,
            };
            sessionPersonaHintRef.current = nextHint;
            syncSessionPersona(nextHint);
            recordSessionPointer(targetCardId, branched.fileName);
            patchCardChatSummary(
              targetCardId,
              deriveCardChatSummaryPatch({
                chatsCount: chatListRes?.totalChats ?? files.length,
                chats: files,
                activeChatFile: branched.fileName,
                activeMessages: branchedUiMessages,
                activeTotalMessages: branched.totalMessages ?? branchedUiMessages.length,
                fallbackMtimeIso: new Date().toISOString(),
              }),
            );
          }
        } catch (err) {
          pushToast({
            variant: 'error',
            message: err?.message || 'Failed to create chat branch',
          });
        } finally {
          setLoadingChat(false);
        }
      },
      [selectedCardId, loadingChat, setLoadingChat, setChatFiles, setTimelineChats, setChatListMeta, loadedSessionRef, setActiveChatFile, setActiveChatWorld, setActiveChatPortraitUrl, setCommittedChatCardId, mapServerMsgToUi, setMessages, setChatMetaStats, sessionPersonaHintRef, syncSessionPersona, recordSessionPointer, patchCardChatSummary, pushToast],
    );

  const handleDeleteChatsFromList = useCallback(
      async (fileNames) => {
        const list = Array.isArray(fileNames) ? fileNames.filter(Boolean) : [];
        if (list.length === 0 || !selectedCardId || isDemoCardId(selectedCardId)) {
          return;
        }
        try {
          await deleteCharacterChats(selectedCardId, list);
          const chatListRes = await fetchCharacterChats(selectedCardId, {
            offset: 0,
            limit: null,
          });
          const files = chatListRes?.chats || [];
          setChatFiles(files);
          setTimelineChats(files);
          setChatListMeta({
            totalChats: chatListRes?.totalChats ?? files.length,
            hasMore: Boolean(chatListRes?.hasMore),
            nextOffset: chatListRes?.nextOffset ?? files.length,
            loadingMore: false,
          });

          forgetDeletedCharacterChats(selectedCardId, list);

          let nextActiveChatFile = activeChatFile;
          if (list.includes(activeChatFile)) {
            if (files.length > 0) {
              const nextTarget =
                resolvePreferredCharacterChatFile(files, {
                  rememberedFile: '',
                  cardChat: activeCardFull?.chat || '',
                }) || files[0].fileName;
              nextActiveChatFile = nextTarget;
              // Opening the replacement chat records the new pointer itself.
              await openChatFileWindow(selectedCardId, nextTarget, { force: true });
            } else {
              nextActiveChatFile = '';
              loadedSessionRef.current = { cardId: selectedCardId, chatFile: '' };
              setActiveChatFile('');
              setMessages([]);
              setChatMetaStats((prev) => ({
                ...prev,
                totalMessages: 0,
                startIndex: 0,
                endIndex: 0,
                hasMoreOlder: false,
                olderCount: 0,
                olderHistoryTokens: 0,
              }));
              recordSessionPointer(selectedCardId, '', { clearCharacterChat: true });
            }
          }
          patchCardChatSummary(
            selectedCardId,
            deriveCardChatSummaryPatch({
              chatsCount: chatListRes?.totalChats ?? files.length,
              chats: files,
              activeChatFile: nextActiveChatFile,
            }),
          );
          pushToast({
            variant: 'info',
            icon: 'trash',
            message: `Deleted ${list.length} chat${list.length === 1 ? '' : 's'}`,
          });
        } catch (err) {
          pushToast({
            variant: 'error',
            message: err?.message || 'Failed to delete chats',
          });
        }
      },
      [selectedCardId, setChatFiles, setTimelineChats, setChatListMeta, forgetDeletedCharacterChats, activeChatFile, patchCardChatSummary, pushToast, activeCardFull?.chat, openChatFileWindow, loadedSessionRef, setActiveChatFile, setMessages, setChatMetaStats, recordSessionPointer],
    );

  const handleExportAllCharacterChats = useCallback(async () => {
      if (!selectedCardId || isDemoCardId(selectedCardId) || chatBulkBusy) return;
      setChatBulkBusy(true);
      try {
        const exported = await downloadCharacterChatsZip(selectedCardId);
        pushToast({
          variant: 'success',
          icon: 'fileExport',
          message: `Exported ${exported.count || 0} chat${exported.count === 1 ? '' : 's'} (${exported.fileName})`,
        });
      } catch (err) {
        pushToast({
          variant: 'error',
          message: `Export failed: ${err?.message || 'Unable to export chats'}`,
        });
      } finally {
        setChatBulkBusy(false);
      }
    }, [selectedCardId, chatBulkBusy, setChatBulkBusy, pushToast]);

  const handleImportCharacterChats = useCallback(
      async (pickedFiles) => {
        const filesArr = Array.from(pickedFiles || []);
        if (filesArr.length === 0 || !selectedCardId || isDemoCardId(selectedCardId) || chatBulkBusy) {
          return;
        }
        setChatBulkBusy(true);
        try {
          const items = [];
          for (const file of filesArr) {
            const contentBase64 = await readFileAsBase64(file);
            items.push({ fileName: file.name, contentBase64 });
          }

          const res = await importCharacterChats(selectedCardId, items);
          const files = Array.isArray(res?.chats) ? res.chats : [];
          setChatFiles(files);
          setTimelineChats(files);
          setChatListMeta({
            totalChats: res?.totalChats ?? files.length,
            hasMore: false,
            nextOffset: files.length,
            loadingMore: false,
          });

          const firstImported = res?.imported?.[0] || '';
          if (firstImported) {
            await openChatFileWindow(selectedCardId, firstImported, { force: true });
          }

          patchCardChatSummary(
            selectedCardId,
            deriveCardChatSummaryPatch({
              chatsCount: res?.totalChats ?? files.length,
              chats: files,
              activeChatFile: firstImported || activeChatFile,
              fallbackMtimeIso: new Date().toISOString(),
            }),
          );
          const count = res?.count || res?.imported?.length || 0;
          const skippedNote =
            res?.skippedCount > 0 ? ` (${res.skippedCount} skipped)` : '';
          pushToast({
            variant: 'success',
            icon: 'fileImport',
            message: `Imported ${count} chat${count === 1 ? '' : 's'}${skippedNote}`,
          });
        } catch (err) {
          pushToast({
            variant: 'error',
            message: `Import failed: ${err?.message || 'Unable to import chat files'}`,
          });
        } finally {
          setChatBulkBusy(false);
        }
      },
      [selectedCardId, chatBulkBusy, setChatBulkBusy, setChatFiles, setTimelineChats, setChatListMeta, patchCardChatSummary, activeChatFile, pushToast, openChatFileWindow],
    );

  const handleDeleteAllCharacterChats = useCallback(
      async ({ deleteCharacter = false } = {}) => {
        if (!selectedCardId || isDemoCardId(selectedCardId) || chatBulkBusy) return;
        if (deleteCharacter) {
          const isGroup = groups.some((g) => g.id === selectedCardId);
          await handleDeleteCard(selectedCardId, { deleteChats: true, isGroup });
          return;
        }

        setChatBulkBusy(true);
        try {
          const res = await deleteAllCharacterChats(selectedCardId);
          setChatFiles([]);
          setTimelineChats([]);
          setChatListMeta({
            totalChats: 0,
            hasMore: false,
            nextOffset: 0,
            loadingMore: false,
          });
          setTimelinesOpen(false);
          forgetDeletedCharacterChats(selectedCardId);
          loadedSessionRef.current = { cardId: selectedCardId, chatFile: '' };
          setActiveChatFile('');
          setMessages([]);
          recordSessionPointer(selectedCardId, '', { clearCharacterChat: true });

          patchCardChatSummary(
            selectedCardId,
            deriveCardChatSummaryPatch({ chatsCount: 0, chats: [] }),
          );
          const deletedCount = res?.deletedCount ?? 0;
          pushToast({
            variant: 'info',
            icon: 'trash',
            message: `Deleted all ${deletedCount} chat${deletedCount === 1 ? '' : 's'}`,
          });
        } catch (err) {
          pushToast({
            variant: 'error',
            message: `Delete failed: ${err?.message || 'Unable to delete chats'}`,
          });
        } finally {
          setChatBulkBusy(false);
        }
      },
      [selectedCardId, chatBulkBusy, setChatBulkBusy, groups, handleDeleteCard, setChatFiles, setTimelineChats, setChatListMeta, setTimelinesOpen, forgetDeletedCharacterChats, loadedSessionRef, setActiveChatFile, setMessages, recordSessionPointer, patchCardChatSummary, pushToast],
    );

  const handleInspectDuplicateChats = useCallback(
      async ({ rootFile = null, scopeTitle = '' } = {}) => {
        if (!selectedCardId || isDemoCardId(selectedCardId) || chatBulkBusy || deduplicating) {
          return;
        }
        setChatBulkBusy(true);
        try {
          const res = await deduplicateCharacterChats(selectedCardId, {
            dryRun: true,
            rootFile: rootFile || null,
            activeChatFile,
          });
          const count = Number(res?.duplicateCount) || 0;
          if (count === 0) {
            pushToast({
              variant: 'info',
              icon: 'check',
              message: scopeTitle
                ? `No duplicate branches in "${scopeTitle}"`
                : 'No duplicate branches found — every chat is unique',
            });
            return;
          }
          setDuplicatePlanDialog({
            ...res,
            rootFile: rootFile || null,
            scopeTitle: scopeTitle || '',
          });
        } catch (err) {
          pushToast({
            variant: 'error',
            message: err?.message || 'Failed to inspect duplicate branches',
          });
        } finally {
          setChatBulkBusy(false);
        }
      },
      [selectedCardId, chatBulkBusy, deduplicating, setChatBulkBusy, activeChatFile, setDuplicatePlanDialog, pushToast],
    );

  const handleConfirmRemoveDuplicates = useCallback(async () => {
      if (
        !duplicatePlanDialog ||
        !selectedCardId ||
        isDemoCardId(selectedCardId) ||
        deduplicating
      ) {
        return;
      }
      setDeduplicating(true);
      try {
        const res = await deduplicateCharacterChats(selectedCardId, {
          dryRun: false,
          rootFile: duplicatePlanDialog.rootFile || null,
          activeChatFile,
        });
        const deletedList = Array.isArray(res?.deleted) ? res.deleted : [];
        if (deletedList.length > 0) {
          forgetDeletedCharacterChats(selectedCardId, deletedList);
        }
        const files = Array.isArray(res?.chats) ? res.chats : [];
        setChatFiles(files);
        setTimelineChats(files);
        setChatListMeta({
          totalChats: res?.totalChats ?? files.length,
          hasMore: false,
          nextOffset: files.length,
          loadingMore: false,
        });

        let nextActiveChatFile = activeChatFile;
        if (deletedList.includes(activeChatFile)) {
          const fallbackTarget =
            res?.replacementActiveFile ||
            resolvePreferredCharacterChatFile(files, {
              cardChat: activeCardFull?.chat || '',
            });
          if (fallbackTarget) {
            nextActiveChatFile = fallbackTarget;
            await openChatFileWindow(selectedCardId, fallbackTarget, { force: true });
          } else {
            nextActiveChatFile = '';
            loadedSessionRef.current = { cardId: selectedCardId, chatFile: '' };
            setActiveChatFile('');
            setMessages([]);
            recordSessionPointer(selectedCardId, '', { clearCharacterChat: true });
          }
        }

        patchCardChatSummary(
          selectedCardId,
          deriveCardChatSummaryPatch({
            chatsCount: res?.totalChats ?? files.length,
            chats: files,
            activeChatFile: nextActiveChatFile,
          }),
        );

        setDuplicatePlanDialog(null);
        const removedCount = Number(res?.duplicateCount) || deletedList.length;
        pushToast({
          variant: 'success',
          icon: 'deduplicate',
          message: `Removed ${removedCount} duplicate ${removedCount === 1 ? 'branch' : 'branches'}`,
        });
      } catch (err) {
        pushToast({
          variant: 'error',
          message: err?.message || 'Failed to remove duplicate branches',
        });
      } finally {
        setDeduplicating(false);
      }
    }, [duplicatePlanDialog, selectedCardId, deduplicating, setDeduplicating, activeChatFile, setChatFiles, setTimelineChats, setChatListMeta, patchCardChatSummary, setDuplicatePlanDialog, pushToast, forgetDeletedCharacterChats, activeCardFull?.chat, openChatFileWindow, loadedSessionRef, setActiveChatFile, setMessages, recordSessionPointer]);

  const handleInspectDeadEndChats = useCallback(
      async ({ rootFile = null, scopeTitle = '' } = {}) => {
        if (
          !selectedCardId ||
          isDemoCardId(selectedCardId) ||
          chatBulkBusy ||
          cleaningDeadEnds
        ) {
          return;
        }
        setChatBulkBusy(true);
        try {
          const res = await cleanDeadEndCharacterChats(selectedCardId, {
            dryRun: true,
            rootFile: rootFile || null,
            activeChatFile,
          });
          const allLeafCandidates = Array.isArray(res?.candidates) ? res.candidates : [];
          // Even if default (>=7d, <=2 new) has 0 matches, open modal if any <=4-new leaf exists so user can adjust age/count filters!
          const hasAnyLowMessageLeaf = allLeafCandidates.some(
            (c) => Number(c?.newMessagesCount ?? 99) <= 4,
          );
          if (!hasAnyLowMessageLeaf) {
            pushToast({
              variant: 'info',
              icon: 'check',
              message: scopeTitle
                ? `No dead-end leaf branches found in "${scopeTitle}"`
                : 'No dead-end leaf branches found',
            });
            return;
          }
          setDeadEndPlanDialog({
            ...res,
            rootFile: rootFile || null,
            scopeTitle: scopeTitle || '',
          });
        } catch (err) {
          pushToast({
            variant: 'error',
            message: err?.message || 'Failed to inspect dead-end branches',
          });
        } finally {
          setChatBulkBusy(false);
        }
      },
      [selectedCardId, chatBulkBusy, cleaningDeadEnds, setChatBulkBusy, activeChatFile, setDeadEndPlanDialog, pushToast],
    );

  const handleConfirmCleanDeadEnds = useCallback(
      async (filesToDelete = []) => {
        if (
          !deadEndPlanDialog ||
          !selectedCardId ||
          isDemoCardId(selectedCardId) ||
          cleaningDeadEnds ||
          !Array.isArray(filesToDelete) ||
          filesToDelete.length === 0
        ) {
          return;
        }
        setCleaningDeadEnds(true);
        try {
          const res = await cleanDeadEndCharacterChats(selectedCardId, {
            dryRun: false,
            rootFile: deadEndPlanDialog.rootFile || null,
            activeChatFile,
            filesToDelete,
          });
          const deletedList = Array.isArray(res?.deleted) ? res.deleted : [];
          if (deletedList.length > 0) {
            forgetDeletedCharacterChats(selectedCardId, deletedList);
          }
          const files = Array.isArray(res?.chats) ? res.chats : [];
          setChatFiles(files);
          setTimelineChats(files);
          setChatListMeta({
            totalChats: res?.totalChats ?? files.length,
            hasMore: false,
            nextOffset: files.length,
            loadingMore: false,
          });

          patchCardChatSummary(
            selectedCardId,
            deriveCardChatSummaryPatch({
              chatsCount: res?.totalChats ?? files.length,
              chats: files,
              activeChatFile,
            }),
          );

          setDeadEndPlanDialog(null);
          const count = Number(res?.deletedCount) || deletedList.length;
          pushToast({
            variant: 'success',
            icon: 'cleanBranches',
            message: `Cleaned ${count} dead-end ${count === 1 ? 'branch' : 'branches'}`,
          });
        } catch (err) {
          pushToast({
            variant: 'error',
            message: err?.message || 'Failed to clean dead-end branches',
          });
        } finally {
          setCleaningDeadEnds(false);
        }
      },
      [deadEndPlanDialog, selectedCardId, cleaningDeadEnds, setCleaningDeadEnds, activeChatFile, setChatFiles, setTimelineChats, setChatListMeta, patchCardChatSummary, setDeadEndPlanDialog, pushToast, forgetDeletedCharacterChats],
    );

  const handleCreateNewChat = useCallback(
      async (introOverride = null) => {
        if (!selectedCardId || isDemoCardId(selectedCardId) || creatingNewChatRef.current) return;
        creatingNewChatRef.current = true;
        const reqSeq = ++chatWindowSeqRef.current;
        const hasExplicitIntro =
          introOverride && typeof introOverride === 'object' && Number.isInteger(introOverride.index);
        const chosenIdx = hasExplicitIntro ? introOverride.index : activeIntroIdx;
        if (hasExplicitIntro) {
          setActiveIntroIdx(chosenIdx);
        }

        const allCardGreetings = activeCardFull
          ? [
              String(activeCardFull.first_mes ?? ''),
              ...(Array.isArray(activeCardFull.alternate_greetings)
                ? activeCardFull.alternate_greetings.map((g) => String(g ?? ''))
                : []),
            ]
          : [];
        const chosenText = hasExplicitIntro
          ? introOverride.text
          : allCardGreetings[chosenIdx] ?? null;
        const chosenMeta = activeCardFull?.characterMeta?.introsMeta?.[chosenIdx] || null;
        const chosenRawPortrait = hasExplicitIntro
          ? introOverride.rawPortraitUrl || chosenMeta?.rawPortraitUrl || null
          : chosenMeta?.rawPortraitUrl || null;

        setLoadingChat(true);
        try {
          const created = await createNewChat(selectedCardId, chosenIdx, {
            greetingText: chosenText,
            introPortraitUrl: chosenRawPortrait,
          });
          const chatListRes = await fetchCharacterChats(selectedCardId, {
            offset: 0,
            limit: null,
          });
          const files = chatListRes?.chats || [];
          setChatFiles(files);
          setTimelineChats(files);
          setChatListMeta({
            totalChats: chatListRes?.totalChats ?? files.length,
            hasMore: Boolean(chatListRes?.hasMore),
            nextOffset: chatListRes?.nextOffset ?? files.length,
            loadingMore: false,
          });
          if (created?.fileName) {
            loadedSessionRef.current = {
              cardId: selectedCardId,
              chatFile: created.fileName,
            };
            setActiveChatFile(created.fileName);
            const createdPortraitUrl =
              created.chatMetadata?.character_portrait_url ||
              created.chatMetadata?.scenario_portrait_url ||
              null;
            setActiveChatPortraitUrl(
              createdPortraitUrl
                ? getAuthorizedAssetUrl(createdPortraitUrl)
                : chosenRawPortrait
                  ? getAuthorizedAssetUrl(chosenRawPortrait)
                  : null,
            );
            setCommittedChatCardId(selectedCardId);
            const createdUiMessages = (created.messages || []).map(mapServerMsgToUi);
            setMessages(createdUiMessages);
            sessionPersonaHintRef.current = {
              chatPersonaAvatar: null,
              hasUserMessages: false,
              cardAvatar: selectedCardId,
              keepCurrentOnNewChat: true,
            };
            setChatMetaStats({
              totalMessages: created.totalMessages || 0,
              chatMetadata: created.chatMetadata || {},
              macroHistory: created.macroHistory || null,
              globalMacroVariables: created.globalMacroVariables || {},
              startIndex: created.startIndex || 0,
              endIndex: created.endIndex || 0,
              hasMoreOlder: false,
              olderCount: 0,
              olderHistoryTokens: 0,
              hasUserMessages: false,
              userMessageCount: 0,
              fileSize: created.fileSize || 0,
              elapsedMs: created.elapsedMs || 0,
              syncStatus: `Created new chat with Intro #${chosenIdx + 1} (${created.elapsedMs || 0} ms)`,
            });
            setTimelinesOpen(false);
            recordSessionPointer(selectedCardId, created.fileName);
            patchCardChatSummary(
              selectedCardId,
              deriveCardChatSummaryPatch({
                chatsCount: chatListRes?.totalChats ?? files.length,
                chats: files,
                activeChatFile: created.fileName,
                activeMessages: createdUiMessages,
                activeTotalMessages: created.totalMessages ?? createdUiMessages.length,
                fallbackMtimeIso: new Date().toISOString(),
              }),
            );
            scrollToChatBottom();
          }
          return created;
        } finally {
          creatingNewChatRef.current = false;
          if (chatWindowSeqRef.current === reqSeq) {
            setLoadingChat(false);
          }
        }
      },
      [selectedCardId, creatingNewChatRef, chatWindowSeqRef, activeIntroIdx, activeCardFull, setLoadingChat, setActiveIntroIdx, setChatFiles, setTimelineChats, setChatListMeta, loadedSessionRef, setActiveChatFile, setActiveChatPortraitUrl, setCommittedChatCardId, mapServerMsgToUi, setMessages, sessionPersonaHintRef, setChatMetaStats, setTimelinesOpen, recordSessionPointer, patchCardChatSummary, scrollToChatBottom],
    );

  const refreshAfterLegacyMigration = useCallback(async (avatar, file) => {
      if (selectedCardIdRef.current !== avatar) return;
      const list = await reloadActiveCharacterChatList();
      if (selectedCardIdRef.current !== avatar) return;
      if (file) await openChatFileWindow(avatar, file, { force: true });
      if (selectedCardIdRef.current !== avatar) return;
      setActiveCheckpointId('');
      setTimelineRefreshKey((key) => key + 1);
      if (list) patchCardChatSummary(avatar, deriveCardChatSummaryPatch({
        chatsCount: list.totalChats,
        chats: list.chats,
        activeChatFile: file,
      }));
    }, [selectedCardIdRef, reloadActiveCharacterChatList, openChatFileWindow, setActiveCheckpointId, setTimelineRefreshKey, patchCardChatSummary]);

  const legacyMigration = useLegacyBranchMigration({
      avatar: selectedCardId,
      activeChatFile,
      blocked: chatBulkBusy || loadingChat || isGenerating || groups.some((group) => group.id === selectedCardId),
      onRefresh: refreshAfterLegacyMigration,
      onForgetFiles: forgetDeletedCharacterChats,
      pushToast,
    });

  return {
    handleBranchChatFromList,
    handleDeleteChatsFromList,
    handleExportAllCharacterChats,
    handleImportCharacterChats,
    handleDeleteAllCharacterChats,
    handleInspectDuplicateChats,
    handleConfirmRemoveDuplicates,
    handleInspectDeadEndChats,
    handleConfirmCleanDeadEnds,
    handleCreateNewChat,
    legacyMigration,
  };
}
