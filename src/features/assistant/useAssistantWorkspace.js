import { useState, useCallback, useEffect, useRef } from 'react';
import {
  ASSISTANT_AVATAR_ID,
  ASSISTANT_DISPLAY_NAME,
  normalizeAgentActivity,
} from '@core/assistant/assistantContracts.js';
import { undoAssistantAgentAction } from '@core/assistant/assistantApi.js';
import {
  fetchCharacterChats,
  fetchChatWindow,
  createNewChat,
  deleteCharacterChats,
  appendMessageToChat,
  patchMessageInChat,
  deleteMessageFromChat,
  uploadChatAttachments,
  updateChatMetadata,
} from '@core/chats/chatsApi.js';
import {
  streamApiHubGeneration,
  stopApiHubGeneration,
} from '@core/api/apiHubApi.js';

function mapServerAssistantMessage(raw) {
  return {
    id: `asst_${raw.index}_${raw.send_date || ''}`,
    index: raw.index,
    isUser: Boolean(raw.is_user),
    sender: raw.name || (raw.is_user ? 'User' : ASSISTANT_DISPLAY_NAME),
    text: String(raw.mes || ''),
    reasoning: String(raw.reasoning || ''),
    webFetchActions: [],
    agentActivity: normalizeAgentActivity(raw.agentActivity || raw.extra?.agent_activity || null),
    attachments: Array.isArray(raw.attachments) ? raw.attachments : [],
    api: raw.extra?.api || '',
    model: raw.extra?.model || '',
    tokens: Number(raw.tokens) || 0,
    durationMs: raw.durationMs ?? null,
    isStreaming: false,
  };
}

export function useAssistantWorkspace({
  enabled = true,
  activeProviderId = '',
  activeModelId = '',
  activeModelName = '',
  activePresetOverride = null,
  onNotifyToast,
  onRefreshWorlds,
  onRefreshSettings,
} = {}) {
  const [chats, setChats] = useState([]);
  const [activeChatFile, setActiveChatFile] = useState('');
  const [messages, setMessages] = useState([]);
  const [loadingList, setLoadingList] = useState(false);
  const [loadingChat, setLoadingChat] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [undoBusyId, setUndoBusyId] = useState('');

  const abortCtrlRef = useRef(null);
  const requestIdRef = useRef('');
  const activeChatFileRef = useRef(activeChatFile);
  activeChatFileRef.current = activeChatFile;

  const refreshChatsList = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await fetchCharacterChats(ASSISTANT_AVATAR_ID);
      if (res?.ok && Array.isArray(res.chats)) {
        setChats(res.chats);
      }
    } catch {
      // non-fatal background refresh
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    refreshChatsList();
  }, [enabled, refreshChatsList]);

  const handleCreateNewChat = useCallback(() => {
    if (isGenerating) return;
    setActiveChatFile('');
    setMessages([]);
  }, [isGenerating]);

  const handleSelectChatFile = useCallback(
    async (fileName) => {
      if (!fileName || isGenerating) return;
      setLoadingChat(true);
      try {
        const res = await fetchChatWindow(ASSISTANT_AVATAR_ID, {
          file: fileName,
          limit: 60,
        });
        if (res?.ok) {
          setActiveChatFile(fileName);
          setMessages((res.messages || []).map(mapServerAssistantMessage));
        }
      } catch (err) {
        onNotifyToast?.(err?.message || 'Failed to load assistant chat', 'error');
      } finally {
        setLoadingChat(false);
      }
    },
    [isGenerating, onNotifyToast],
  );

  const handleDeleteChatFile = useCallback(
    async (fileName) => {
      if (!fileName) return;
      try {
        await deleteCharacterChats(ASSISTANT_AVATAR_ID, [fileName]);
        if (activeChatFileRef.current === fileName) {
          setActiveChatFile('');
          setMessages([]);
        }
        await refreshChatsList();
        onNotifyToast?.('Deleted assistant chat', 'info');
      } catch (err) {
        onNotifyToast?.(err?.message || 'Failed to delete chat', 'error');
      }
    },
    [refreshChatsList, onNotifyToast],
  );

  const handleDeleteChatFilesBatch = useCallback(
    async (fileNames = []) => {
      const clean = (Array.isArray(fileNames) ? fileNames : []).filter(Boolean);
      if (clean.length === 0) return;
      try {
        await deleteCharacterChats(ASSISTANT_AVATAR_ID, clean);
        if (clean.includes(activeChatFileRef.current)) {
          setActiveChatFile('');
          setMessages([]);
        }
        await refreshChatsList();
        onNotifyToast?.(
          `Deleted ${clean.length} assistant ${clean.length === 1 ? 'chat' : 'chats'}`,
          'info',
        );
      } catch (err) {
        onNotifyToast?.(err?.message || 'Failed to delete chats', 'error');
      }
    },
    [refreshChatsList, onNotifyToast],
  );

  const handleRenameChatFile = useCallback(
    async (fileName) => {
      if (!fileName) return;
      const target = chats.find((c) => (c.fileName || c.file) === fileName);
      const currentTitle = String(target?.title || target?.chatTitle || '').trim();
      const nextTitle = window.prompt('Rename conversation', currentTitle);
      if (nextTitle === null) return;
      const clean = nextTitle.trim();
      if (!clean) return;
      try {
        await updateChatMetadata(ASSISTANT_AVATAR_ID, fileName, {
          chat_title: clean,
          timeline_title: clean,
          chat_title_source: 'manual',
        });
        await refreshChatsList();
      } catch (err) {
        onNotifyToast?.(err?.message || 'Failed to rename chat', 'error');
      }
    },
    [chats, refreshChatsList, onNotifyToast],
  );

  const runAssistantGeneration = useCallback(
    async ({ fileName, mode = 'reply', targetMessageIndex = null }) => {
      const requestId = `asst_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      requestIdRef.current = requestId;
      const abortCtrl = new AbortController();
      abortCtrlRef.current = abortCtrl;
      setIsGenerating(true);

      const tempId = `stream_${requestId}`;
      if (mode === 'reply') {
        setMessages((prev) => [
          ...prev,
          {
            id: tempId,
            index: prev.length,
            isUser: false,
            sender: ASSISTANT_DISPLAY_NAME,
            text: '',
            reasoning: '',
            webFetchActions: [],
            agentActivity: null,
            isStreaming: true,
            model: activeModelName || '',
          },
        ]);
      } else if (mode === 'swipe' && targetMessageIndex !== null) {
        setMessages((prev) =>
          prev.map((m) =>
            m.index === targetMessageIndex
              ? {
                  ...m,
                  text: '',
                  reasoning: '',
                  webFetchActions: [],
                  agentActivity: null,
                  isStreaming: true,
                }
              : m,
          ),
        );
      }

      const updateTargetMsg = (updater) => {
        setMessages((prev) =>
          prev.map((m) => {
            const match =
              mode === 'swipe' && targetMessageIndex !== null
                ? m.index === targetMessageIndex
                : m.id === tempId;
            return match ? updater(m) : m;
          }),
        );
      };

      let refreshedWorlds = false;
      let refreshedSettings = false;

      try {
        await streamApiHubGeneration(
          {
            requestId,
            characterAvatar: ASSISTANT_AVATAR_ID,
            chatFileName: fileName,
            mode,
            ...(targetMessageIndex !== null ? { targetMessageIndex } : {}),
            connectionId: activeProviderId || '',
            modelId: activeModelId || '',
            presetOverride: activePresetOverride || null,
            persist: true,
          },
          {
            signal: abortCtrl.signal,
            onEvent: (evt) => {
              if (!evt || typeof evt !== 'object') return;

              if (evt.type === 'delta' && evt.text) {
                updateTargetMsg((m) => ({ ...m, text: `${m.text || ''}${evt.text}` }));
              } else if (evt.type === 'reasoning_delta' && evt.text) {
                updateTargetMsg((m) => ({
                  ...m,
                  reasoning: `${m.reasoning || ''}${evt.text}`,
                }));
              } else if (evt.type === 'web_fetch') {
                updateTargetMsg((m) => {
                  const prevList = Array.isArray(m.webFetchActions) ? m.webFetchActions : [];
                  const idx = prevList.findIndex((x) => x.callId === evt.callId);
                  const nextItem = {
                    callId: evt.callId,
                    status: evt.status,
                    url: evt.url,
                    title: evt.title || '',
                  };
                  const nextList =
                    idx >= 0
                      ? prevList.map((x, i) => (i === idx ? nextItem : x))
                      : [...prevList, nextItem];
                  return { ...m, webFetchActions: nextList };
                });
              } else if (evt.type === 'agent_event') {
                if (evt.activity) {
                  updateTargetMsg((m) => ({
                    ...m,
                    agentActivity: normalizeAgentActivity(evt.activity),
                  }));
                }
                if (evt.kind === 'action' && evt.action?.status === 'success') {
                  if (evt.action.targetType === 'lorebook') {
                    refreshedWorlds = true;
                    onRefreshWorlds?.();
                  } else if (evt.action.targetType === 'settings') {
                    refreshedSettings = true;
                    onRefreshSettings?.();
                  }
                }
              } else if (evt.type === 'done') {
                if (evt.message) {
                  const mapped = mapServerAssistantMessage(evt.message);
                  updateTargetMsg((m) => ({
                    ...mapped,
                    webFetchActions: m.webFetchActions || [],
                    agentActivity:
                      normalizeAgentActivity(evt.agentActivity) || mapped.agentActivity || m.agentActivity,
                    isStreaming: false,
                  }));
                } else {
                  updateTargetMsg((m) => ({
                    ...m,
                    text: evt.text ?? m.text,
                    reasoning: evt.reasoning ?? m.reasoning,
                    agentActivity:
                      normalizeAgentActivity(evt.agentActivity) || m.agentActivity,
                    isStreaming: false,
                  }));
                }
                refreshChatsList();
              } else if (evt.type === 'error') {
                onNotifyToast?.(evt.error || 'Assistant generation failed', 'error');
                updateTargetMsg((m) => ({ ...m, isStreaming: false }));
              }
            },
          },
        );
      } catch (err) {
        if (err?.name !== 'AbortError') {
          onNotifyToast?.(err?.message || 'Assistant generation failed', 'error');
        }
        updateTargetMsg((m) => ({ ...m, isStreaming: false }));
      } finally {
        setIsGenerating(false);
        abortCtrlRef.current = null;
        requestIdRef.current = '';
        if (refreshedWorlds) onRefreshWorlds?.();
        if (refreshedSettings) onRefreshSettings?.();
        refreshChatsList();
      }
    },
    [
      activeProviderId,
      activeModelId,
      activeModelName,
      activePresetOverride,
      onNotifyToast,
      onRefreshWorlds,
      onRefreshSettings,
      refreshChatsList,
    ],
  );

  const handleSendMessage = useCallback(
    async (rawInput, legacyAttachments = []) => {
      const isPayloadObj = rawInput && typeof rawInput === 'object' && !Array.isArray(rawInput);
      const text = String(isPayloadObj ? rawInput.text ?? '' : rawInput ?? '').trim();
      const attachments = isPayloadObj
        ? Array.isArray(rawInput.attachments)
          ? rawInput.attachments
          : []
        : Array.isArray(legacyAttachments)
          ? legacyAttachments
          : [];
      if (!text && attachments.length === 0) return { ok: false };
      if (isGenerating) return { ok: false, restoreDraft: true };

      try {
        let targetFile = activeChatFileRef.current;
        if (!targetFile) {
          const created = await createNewChat(ASSISTANT_AVATAR_ID, 0);
          if (!created?.ok || !created.fileName) {
            throw new Error(created?.error || 'Failed to create assistant chat');
          }
          targetFile = created.fileName;
          setActiveChatFile(targetFile);
        }

        let uploadedAttachments = [];
        if (attachments.length > 0) {
          const upRes = await uploadChatAttachments(ASSISTANT_AVATAR_ID, attachments);
          uploadedAttachments = Array.isArray(upRes?.attachments) ? upRes.attachments : [];
        }

        const appended = await appendMessageToChat(ASSISTANT_AVATAR_ID, targetFile, {
          name: 'User',
          is_user: true,
          mes: text,
          attachments: uploadedAttachments,
        });
        if (!appended?.ok || !appended.message) {
          throw new Error(appended?.error || 'Failed to append message');
        }

        setMessages((prev) => [...prev, mapServerAssistantMessage(appended.message)]);
        refreshChatsList();
        await runAssistantGeneration({ fileName: targetFile, mode: 'reply' });
        return { ok: true };
      } catch (err) {
        onNotifyToast?.(err?.message || 'Failed to send message', 'error');
        return { ok: false, restoreDraft: true };
      }
    },
    [isGenerating, refreshChatsList, runAssistantGeneration, onNotifyToast],
  );

  const handleStopGeneration = useCallback(async () => {
    if (abortCtrlRef.current) {
      abortCtrlRef.current.abort();
    }
    if (requestIdRef.current) {
      await stopApiHubGeneration(requestIdRef.current).catch(() => {});
    }
  }, []);

  const handleRegenerateMessage = useCallback(
    async (msg) => {
      if (!msg || isGenerating || !activeChatFileRef.current) return;
      await runAssistantGeneration({
        fileName: activeChatFileRef.current,
        mode: 'swipe',
        targetMessageIndex: msg.index,
      });
    },
    [isGenerating, runAssistantGeneration],
  );

  const handleDeleteMessage = useCallback(
    async (msg) => {
      if (!msg || isGenerating || !activeChatFileRef.current) return;
      try {
        await deleteMessageFromChat(ASSISTANT_AVATAR_ID, activeChatFileRef.current, msg.index);
        const res = await fetchChatWindow(ASSISTANT_AVATAR_ID, {
          file: activeChatFileRef.current,
          limit: 60,
        });
        if (res?.ok) {
          setMessages((res.messages || []).map(mapServerAssistantMessage));
        }
        refreshChatsList();
      } catch (err) {
        onNotifyToast?.(err?.message || 'Failed to delete message', 'error');
      }
    },
    [isGenerating, refreshChatsList, onNotifyToast],
  );

  const handleSubmitAgentAnswers = useCallback(
    async (msg, { answers, formattedReply }) => {
      if (!msg || !activeChatFileRef.current || isGenerating) return;
      const nextActivity = msg.agentActivity
        ? {
            ...msg.agentActivity,
            questionPrompt: msg.agentActivity.questionPrompt
              ? {
                  ...msg.agentActivity.questionPrompt,
                  answered: true,
                  answers,
                }
              : null,
          }
        : null;

      if (nextActivity) {
        setMessages((prev) =>
          prev.map((m) => (m.index === msg.index ? { ...m, agentActivity: nextActivity } : m)),
        );
        await patchMessageInChat(ASSISTANT_AVATAR_ID, activeChatFileRef.current, msg.index, {
          agent_activity: nextActivity,
        }).catch(() => {});
      }

      await handleSendMessage(formattedReply);
    },
    [isGenerating, handleSendMessage],
  );

  const handleUndoAgentAction = useCallback(
    async (msg, action) => {
      if (!action?.undo || undoBusyId) return;
      setUndoBusyId(action.id);
      try {
        const res = await undoAssistantAgentAction(action.undo);
        if (!res?.ok) throw new Error(res?.error || 'Undo failed');

        if (msg?.agentActivity && activeChatFileRef.current) {
          const nextActivity = {
            ...msg.agentActivity,
            actions: (msg.agentActivity.actions || []).map((a) =>
              a.id === action.id ? { ...a, status: 'reverted' } : a,
            ),
          };
          setMessages((prev) =>
            prev.map((m) => (m.index === msg.index ? { ...m, agentActivity: nextActivity } : m)),
          );
          await patchMessageInChat(ASSISTANT_AVATAR_ID, activeChatFileRef.current, msg.index, {
            agent_activity: nextActivity,
          }).catch(() => {});
        }

        if (res.refreshed === 'worlds') onRefreshWorlds?.();
        if (res.refreshed === 'settings') onRefreshSettings?.();
        onNotifyToast?.(res.message || 'Action reverted', 'info');
      } catch (err) {
        onNotifyToast?.(err?.message || 'Failed to undo action', 'error');
      } finally {
        setUndoBusyId('');
      }
    },
    [undoBusyId, onRefreshWorlds, onRefreshSettings, onNotifyToast],
  );

  return {
    chats,
    activeChatFile,
    messages,
    loadingList,
    loadingChat,
    isGenerating,
    undoBusyId,
    refreshChatsList,
    handleCreateNewChat,
    handleSelectChatFile,
    handleDeleteChatFile,
    handleDeleteChatFilesBatch,
    handleRenameChatFile,
    handleSendMessage,
    handleStopGeneration,
    handleRegenerateMessage,
    handleDeleteMessage,
    handleSubmitAgentAnswers,
    handleUndoAgentAction,
  };
}
