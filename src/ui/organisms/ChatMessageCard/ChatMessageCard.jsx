import { PluginButtons } from '../../molecules/PluginButtons/PluginButtons.jsx';
import { LoreContextModal, formatLoreTriggerChip } from '../LoreContextModal/LoreContextModal.jsx';
import React, {
  lazy,
  Suspense,
  useState,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useCallback,
  useSyncExternalStore,
  memo,
} from 'react';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { Badge } from '../../atoms/Badge/Badge.jsx';
import { Button } from '../../atoms/Button/Button.jsx';
import { Checkbox } from '../../atoms/Checkbox/Checkbox.jsx';
import { Tooltip } from '../../atoms/Tooltip/Tooltip.jsx';
import { ModelIcon } from '../../atoms/ModelIcon/ModelIcon.jsx';
import { KebabMenu } from '../../molecules/KebabMenu/KebabMenu.jsx';
import { IconToggleButton } from '../../molecules/IconToggleGroup/IconToggleGroup.jsx';
import { ImagePromptBox } from '../../molecules/ImagePromptBox/ImagePromptBox.jsx';
import { ImageGenerationFrame } from '../../molecules/ImageGenerationFrame/ImageGenerationFrame.jsx';
import { ImageVariantControls } from '../../molecules/ImageVariantControls/ImageVariantControls.jsx';
import { ImageAspectRatioControl } from '../../molecules/ImageAspectRatioControl/ImageAspectRatioControl.jsx';
import { ImageGenerationSettingsControl } from '../../molecules/ImageGenerationSettingsControl/ImageGenerationSettingsControl.jsx';
import { MessageDecorator } from '../../molecules/MessageDecorator/MessageDecorator.jsx';
import { AvatarStack } from '../../molecules/AvatarStack/AvatarStack.jsx';
import { GroupPortraitTransition } from './GroupPortraitTransition.jsx';
import { PluginRichMessage } from '../../molecules/PluginRichMessage/PluginRichMessage.jsx';
import { MessageMetadataButton } from '../../molecules/MessageMetadataButton/MessageMetadataButton.jsx';
import { shouldSubmitMessageEditOnKeyDown } from '@core/chats/messageMultiSelectMath.js';
import { CHAT_PORTRAIT_SCALE, normalizeChatPortraitScale } from '@core/chats/chatPortraitPresentation.js';
import {
  getLiveStreamOverlay,
  mergeLiveStreamOverlay,
  subscribeLiveStreamOverlay,
} from '@core/chats/liveStreamStore.js';
import {
  getCustomizationRuntimeSnapshot,
  subscribeCustomizationRuntime,
} from '@core/customization/customizationRuntimeStore.js';
import { useViewport } from '@core/hooks/useViewport.js';
import { formatMessageTimestamp } from '@core/messages/messageTimestamp.js';
import { replaceRecapBlockInRawText, stripThinkingBlocks, prepareMessageBodyEdit } from '@core/messages/messageDecorator.js';
import { AttachmentLightbox } from '../../molecules/AttachmentPreview/AttachmentPreview.jsx';
import {
  formatFileSize,
  getFileExtension,
  inferAttachmentKind,
  resolveAttachmentIcon,
} from '../../molecules/AttachmentPreview/attachmentModel.js';
import './ChatMessageCard.css';

const LazyMarkdownEditor = lazy(() =>
  import('../MarkdownEditor/MarkdownEditor.jsx').then((m) => ({
    default: m.MarkdownEditor,
  })),
);
import { PluginMessageResults } from '../../molecules/PluginMessageResults/PluginMessageResults.jsx';
import { PluginUiSlot } from '../../molecules/PluginUiAttachments/PluginUiAttachments.jsx';
import './ChatMessageCardClassic.css';
import './ChatMessageCardBoxed.css';
import './ChatMessageCardControls.css';
import './ChatMessageCardPortraits.css';

const renderPlainContentSurface = (content) => content;
const noopSubscribeLiveStream = () => () => {};
const getNullLiveStreamOverlay = () => null;

function getMessageMetadataPrefsSnapshot() {
  const ai = getCustomizationRuntimeSnapshot()?.chatAndAi;
  return `${ai?.showMessageTokens !== false ? '1' : '0'}|${ai?.showMessageTimer !== false ? '1' : '0'}`;
}

function formatTimerBadge(durationMs, tokens) {
  if (typeof durationMs !== 'number' || durationMs <= 0) return null;
  const seconds = durationMs / 1000;
  const secStr = seconds < 10 ? seconds.toFixed(1) : Math.round(seconds).toString();
  if (typeof tokens === 'number' && tokens > 4 && seconds > 0.2) {
    const tps = Math.round(tokens / seconds);
    if (tps > 0 && tps < 600) {
      return `${secStr}s • ${tps} t/s`;
    }
  }
  return `${secStr}s`;
}

function ChatMessageCardInner({
  renderImageGenerationSettings,
  imageSwipeOptions,
  imageSwipeOptionsDisabled = true,
  imageSwipeOptionsBusy = false,
  onSaveImagePrompt,
  onToggleImageSwipeOption,
  message: rawMessage,
  chatScopeKey = '',
  depth = 0,
  isLast = false,
  portraitScale = CHAT_PORTRAIT_SCALE.defaultValue,
  renderMessageSurface = renderPlainContentSurface,
  renderContentSurface = renderPlainContentSurface,
  actionsDisabled = false,
  editingDisabled = actionsDisabled,
  imagePromptDisabled = editingDisabled,
  swipeMotionEnabled = true,
  dimmed = false,
  userName = 'User',
  userAvatarUrl = null,
  charName = 'Character',
  macroContext = null,
  displayTransform = null,
  pluginMessageActions = null,
  charAvatarUrl = null,
  charInitials = 'CH',
  groupSpeakerStack = null,
  onSwipe,
  onGenerateSwipe,
  onContinue,
  onDeleteSwipe,
  onSaveEdit,
  onRemoveAttachment,
  onDelete,
  onDuplicate,
  onMove,
  canMoveUp = false,
  canMoveDown = false,
  onManageCheckpoint,
  onReturnToParentChat,
  parentChatLabel = '',
  multiSelectActive = false,
  multiSelected = false,
  onEnterMultiSelect,
  onToggleMultiSelect,
  onInspectPortrait,
  recapCompressDepth = null,
  submitShortcutMode = null,
}) {
  const isRawStreaming = Boolean(rawMessage?.isStreaming);
  const liveStreamOverlay = useSyncExternalStore(
    isRawStreaming ? subscribeLiveStreamOverlay : noopSubscribeLiveStream,
    isRawStreaming ? getLiveStreamOverlay : getNullLiveStreamOverlay,
    getNullLiveStreamOverlay,
  );
  const message = useMemo(
    () => mergeLiveStreamOverlay(rawMessage, liveStreamOverlay, isLast),
    [rawMessage, liveStreamOverlay, isLast],
  );
  const { isMobile } = useViewport();
  const metadataPrefs = useSyncExternalStore(
    subscribeCustomizationRuntime,
    getMessageMetadataPrefsSnapshot,
    getMessageMetadataPrefsSnapshot,
  );
  const [showMetadataTokens, showMetadataTimer] = metadataPrefs.split('|');
  const renderAnswerSurface = useCallback(
    (content) => renderContentSurface(content, { isLast }),
    [renderContentSurface, isLast],
  );
  const globalEnterMode = useSyncExternalStore(
    subscribeCustomizationRuntime,
    () => getCustomizationRuntimeSnapshot()?.chatAndAi?.enterToSend || 'enter',
    () => 'enter',
  );
  const resolvedSubmitMode = submitShortcutMode || globalEnterMode || 'enter';

  const [isEditing, setIsEditing] = useState(false);
  const [imagePromptOpen, setImagePromptOpen] = useState(false);
  const imagePromptResizeRef = useRef('');
  const [isNewSwipeDraft, setIsNewSwipeDraft] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [movingMessage, setMovingMessage] = useState(false);
  const movingMessageRef = useRef(false);
  const savingEditRef = useRef(false);
  const [draftText, setDraftText] = useState(stripThinkingBlocks(message?.text));
  const [copied, setCopied] = useState(false);
  const [lightboxIdx, setLightboxIdx] = useState(-1);
  const [loreModalOpen, setLoreModalOpen] = useState(false);
  const touchStartRef = useRef(null);
  const lastSwipeReleaseXRef = useRef(0);
  const snapBackTimerRef = useRef(null);

  const isStreamingProp = Boolean(message?.isStreaming);
  const [postStreamHold, setPostStreamHold] = useState(false);
  const [sizerHeight, setSizerHeight] = useState(null);
  const [sizerAnimate, setSizerAnimate] = useState(false);
  const wasStreamingRef = useRef(isStreamingProp);
  const streamInnerRef = useRef(null);
  const streamLayoutRef = useRef(null);

  // Swipe stage state — animates only MessageDecorator; portrait, header & footer stay stationary
  const swipeStageRef = useRef(null);
  const swipeStageHeightRef = useRef(null);
  const activeSwipePaneRef = useRef(null);
  const liveSwipeHeightRef = useRef(0);
  const prevSwipeSnapRef = useRef(null);
  const swipeSeqRef = useRef(0);
  const swipeTimerRef = useRef(null);
  const swipeRafRef = useRef(null);

  const [swipeTransition, setSwipeTransition] = useState(null);
  const [activePaneSeq, setActivePaneSeq] = useState(0);
  const [activePaneDir, setActivePaneDir] = useState(null);
  const [swipeStageHeight, setSwipeStageHeight] = useState(null);
  swipeStageHeightRef.current = swipeStageHeight;
  const [swipeHeightAnimating, setSwipeHeightAnimating] = useState(false);

  const totalSwipesVal = Math.max(1, Number(message?.swipeCount ?? 1));
  const currentSwipeVal = Math.max(
    0,
    Math.min(Number(message?.swipeId ?? 0), totalSwipesVal - 1),
  );
  const msgIdentity = `${chatScopeKey || ''}::${message?.id ?? ''}::${message?.index ?? ''}`;

  useEffect(() => () => {
    if (swipeTimerRef.current) clearTimeout(swipeTimerRef.current);
    if (swipeRafRef.current) cancelAnimationFrame(swipeRafRef.current);
    if (snapBackTimerRef.current) clearTimeout(snapBackTimerRef.current);
  }, []);

  useLayoutEffect(() => {
    const paneEl = activeSwipePaneRef.current;
    if (!paneEl || isEditing) return undefined;
    const measurePane = (entries = []) => {
      const borderSize = entries[0]?.borderBoxSize;
      const box = Array.isArray(borderSize) ? borderSize[0] : borderSize;
      const h = Math.ceil(box?.blockSize ?? paneEl.getBoundingClientRect().height);
      if (h > 0) liveSwipeHeightRef.current = h;
    };
    measurePane();
    const ro = new ResizeObserver(measurePane);
    ro.observe(paneEl);
    return () => ro.disconnect();
  }, [activePaneSeq, isEditing]);

  useLayoutEffect(() => {
    if (
      isStreamingProp &&
      swipeStageHeight !== null &&
      Boolean(message?.text || message?.reasoning)
    ) {
      if (swipeRafRef.current) {
        cancelAnimationFrame(swipeRafRef.current);
        swipeRafRef.current = null;
      }
      setSwipeHeightAnimating(false);
      setSwipeStageHeight(null);
    }
  }, [isStreamingProp, message?.text, message?.reasoning, swipeStageHeight]);

  useEffect(() => {
    if (isStreamingProp) {
      wasStreamingRef.current = true;
      setPostStreamHold(false);
      const rafId = requestAnimationFrame(() => {
        setSizerAnimate(true);
      });
      return () => cancelAnimationFrame(rafId);
    }
    if (wasStreamingRef.current) {
      wasStreamingRef.current = false;
      setPostStreamHold(true);
      const timer = setTimeout(() => {
        setPostStreamHold(false);
        setSizerAnimate(false);
        setSizerHeight(null);
      }, 230);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [isStreamingProp]);

  const smoothResizeActive = (isStreamingProp || postStreamHold) && !isEditing;

  useLayoutEffect(() => {
    if (!smoothResizeActive) return undefined;
    const innerEl = streamInnerRef.current;
    if (!innerEl) return undefined;

    const measure = (entries = []) => {
      const borderSize = entries[0]?.borderBoxSize;
      const box = Array.isArray(borderSize) ? borderSize[0] : borderSize;
      const nextH = Math.ceil(box?.blockSize ?? innerEl.getBoundingClientRect().height);
      if (nextH > 0) {
        setSizerHeight((prev) => (prev === nextH ? prev : nextH));
      }
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(innerEl, { box: 'border-box' });
    return () => ro.disconnect();
  }, [smoothResizeActive]);

  useLayoutEffect(() => {
    if (!msgIdentity) return;
    const prev = prevSwipeSnapRef.current;
    const nextSnap = {
      msgIdentity,
      swipeIdx: currentSwipeVal,
      totalSwipes: totalSwipesVal,
      text: message?.text || '',
      reasoning: message?.reasoning || '',
      reasoningDurationMs: message?.reasoningDurationMs ?? null,
      isStreaming: isStreamingProp,
    };

    if (prev && prev.msgIdentity === msgIdentity && !isEditing && swipeMotionEnabled) {
      const idxChanged = currentSwipeVal !== prev.swipeIdx;
      const deletedShift =
        !idxChanged &&
        totalSwipesVal < prev.totalSwipes &&
        !isStreamingProp &&
        prev.text !== nextSnap.text;

      if (idxChanged || deletedShift) {
        const dir = idxChanged && currentSwipeVal < prev.swipeIdx ? 'prev' : 'next';
        if (swipeTimerRef.current) clearTimeout(swipeTimerRef.current);
        if (swipeRafRef.current) cancelAnimationFrame(swipeRafRef.current);

        const stageRectH = swipeStageRef.current
          ? Math.ceil(swipeStageRef.current.getBoundingClientRect().height)
          : 0;
        const fromH =
          swipeStageHeightRef.current !== null && stageRectH > 0
            ? stageRectH
            : liveSwipeHeightRef.current || stageRectH;
        const toH = activeSwipePaneRef.current
          ? Math.ceil(activeSwipePaneRef.current.getBoundingClientRect().height)
          : 0;

        const nextSeq = swipeSeqRef.current + 1;
        swipeSeqRef.current = nextSeq;
        const releaseStartX = lastSwipeReleaseXRef.current || 0;
        lastSwipeReleaseXRef.current = 0;
        if (activeSwipePaneRef.current) {
          activeSwipePaneRef.current.style.transition = '';
          activeSwipePaneRef.current.style.transform = '';
        }
        if (swipeStageRef.current) {
          swipeStageRef.current.classList.remove('is-touch-dragging');
        }
        setActivePaneSeq(nextSeq);
        setActivePaneDir(dir);
        setSwipeTransition({
          seq: nextSeq,
          dir,
          startX: releaseStartX,
          outgoing:
            !prev.isStreaming && (prev.text || prev.reasoning)
              ? {
                  text: prev.text,
                  reasoning: prev.reasoning,
                  webFetchActions: prev.webFetchActions,
                  reasoningDurationMs: prev.reasoningDurationMs,
                }
              : null,
        });

        if (
          fromH > 0 &&
          toH > 0 &&
          Math.abs(fromH - toH) > 1 &&
          !(isStreamingProp && Boolean(nextSnap.text || nextSnap.reasoning))
        ) {
          setSwipeHeightAnimating(false);
          setSwipeStageHeight(fromH);
          swipeRafRef.current = requestAnimationFrame(() => {
            swipeRafRef.current = requestAnimationFrame(() => {
              swipeRafRef.current = null;
              const targetH = activeSwipePaneRef.current
                ? Math.ceil(activeSwipePaneRef.current.getBoundingClientRect().height)
                : toH;
              setSwipeHeightAnimating(true);
              setSwipeStageHeight(targetH > 0 ? targetH : toH);
            });
          });
        } else {
          setSwipeHeightAnimating(false);
          setSwipeStageHeight(null);
        }

        swipeTimerRef.current = setTimeout(() => {
          swipeTimerRef.current = null;
          setSwipeTransition(null);
          setActivePaneDir(null);
          setSwipeHeightAnimating(false);
          setSwipeStageHeight(null);
        }, 275);
      }
    } else if (prev && prev.msgIdentity !== msgIdentity) {
      if (swipeTimerRef.current) clearTimeout(swipeTimerRef.current);
      if (swipeRafRef.current) cancelAnimationFrame(swipeRafRef.current);
      setSwipeTransition(null);
      setActivePaneDir(null);
      setSwipeHeightAnimating(false);
      setSwipeStageHeight(null);
    }

    prevSwipeSnapRef.current = nextSnap;
  }, [
    msgIdentity,
    currentSwipeVal,
    totalSwipesVal,
    message?.text,
    message?.reasoning,
    message?.reasoningDurationMs,
    isStreamingProp,
    isEditing,
    swipeMotionEnabled,
  ]);

  useEffect(() => {
    if (!isEditing) {
      setDraftText(stripThinkingBlocks(message?.text));
    }
  }, [message?.text, isEditing]);

  useEffect(() => {
    if (multiSelectActive && isEditing) {
      setIsEditing(false);
      setIsNewSwipeDraft(false);
    }
  }, [multiSelectActive, isEditing]);

  const latestSaveRecapCtxRef = useRef({ message, onSaveEdit });
  latestSaveRecapCtxRef.current = { message, onSaveEdit };

  const handleQuickSaveRecap = useCallback(async (nextRecapText) => {
    const { message: curMsg, onSaveEdit: curSave } = latestSaveRecapCtxRef.current;
    if (!curSave || !curMsg) return false;
    const updatedRawText = replaceRecapBlockInRawText(curMsg.text || '', nextRecapText);
    return curSave(curMsg.index, updatedRawText, false, curMsg.reasoning || '');
  }, []);

  const handleQuickSaveThink = useCallback(async (nextThinkText) => {
    const { message: curMsg, onSaveEdit: curSave } = latestSaveRecapCtxRef.current;
    if (!curSave || !curMsg || curMsg.isStreaming) return false;
    return curSave(curMsg.index, stripThinkingBlocks(curMsg.text), false, nextThinkText);
  }, []);

  const handleCancelEdit = useCallback(() => {
    if (savingEditRef.current || movingMessageRef.current) return;
    setDraftText(stripThinkingBlocks(message?.text));
    setIsEditing(false);
    setIsNewSwipeDraft(false);
  }, [message?.text]);

  const handleToggleEdit = () => {
    if (savingEditRef.current || movingMessageRef.current || editingDisabled || message?.isStreaming) return;
    if (isEditing) {
      handleCancelEdit();
    } else {
      setDraftText(stripThinkingBlocks(message?.text));
      setIsNewSwipeDraft(false);
      setIsEditing(true);
    }
  };

  const handleCommitEdit = useCallback(
    async (asNewSwipe = false) => {
      if (savingEditRef.current || movingMessageRef.current || editingDisabled || message?.isStreaming
        || ((asNewSwipe || isNewSwipeDraft) && actionsDisabled)) return;
      savingEditRef.current = true;
      setSavingEdit(true);
      try {
        if (onSaveEdit && message) {
          const bodyEdit = prepareMessageBodyEdit(message.text, message.reasoning, draftText);
          const ok = await onSaveEdit(message.index, bodyEdit.text, asNewSwipe || isNewSwipeDraft, isNewSwipeDraft ? '' : bodyEdit.reasoning, {
            onSaved: () => { setIsEditing(false); setIsNewSwipeDraft(false); },
          });
          if (ok === false) return;
        }
        setIsEditing(false);
        setIsNewSwipeDraft(false);
      } finally {
        savingEditRef.current = false;
        setSavingEdit(false);
      }
    },
    [onSaveEdit, message, draftText, isNewSwipeDraft, actionsDisabled, editingDisabled],
  );

  const handleMoveMessage = async (direction) => {
    if (!onMove || movingMessageRef.current || savingEditRef.current || actionsDisabled
      || editingDisabled || message?.isStreaming || isNewSwipeDraft) return;
    movingMessageRef.current = true;
    setMovingMessage(true);
    try {
      await onMove(message.index, direction);
    } finally {
      movingMessageRef.current = false;
      setMovingMessage(false);
    }
  };

  const handleEditKeyDown = useCallback(
    (e) => {
      if (!isEditing) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        handleCancelEdit();
        return;
      }
      if (
        shouldSubmitMessageEditOnKeyDown(e, resolvedSubmitMode, {
          isMobile,
        })
      ) {
        e.preventDefault();
        e.stopPropagation();
        handleCommitEdit(false);
      }
    },
    [isEditing, handleCancelEdit, resolvedSubmitMode, isMobile, handleCommitEdit],
  );

  useEffect(() => {
    if (!isEditing) return undefined;
    const onWinKeyDown = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('.bb-modal-backdrop')) return;
      e.preventDefault();
      e.stopPropagation();
      handleCancelEdit();
    };
    window.addEventListener('keydown', onWinKeyDown);
    return () => window.removeEventListener('keydown', onWinKeyDown);
  }, [isEditing, handleCancelEdit]);

  if (!message) return null;

  const isUser = Boolean(message.isUser);
  const isSystem = Boolean(message.isSystem);
  const isPlugin = message.plugin?.id === 'comfyui';

  if (isSystem && !isPlugin && !isUser) {
    const sysText = String(message.text || '').trim();
    if (!sysText) return null;
    return (
      <div className="bb-chat-msg-system" role="status" data-message-index={message.index}>
        <div className="bb-chat-msg-system__pill">
          <Icon name="info" size={14} className="bb-chat-msg-system__icon" />
          <span className="bb-chat-msg-system__text">{sysText}</span>
          {onDelete && !actionsDisabled && (
            <Tooltip content="Remove system notice">
              <button
                type="button"
                className="bb-chat-msg-system__delete"
                aria-label="Remove system notice"
                onClick={() => onDelete(message.index)}
              >
                <Icon name="close" size={12} />
              </button>
            </Tooltip>
          )}
        </div>
      </div>
    );
  }
  const resolvedPortraitScale = normalizeChatPortraitScale(portraitScale);
  const isStreaming = Boolean(message.isStreaming);
  const controlsDisabled = isStreaming || Boolean(actionsDisabled);
  const isDimmed = dimmed && !isLast;
  const msgNum = Number.isInteger(message.index) ? message.index + 1 : 1;
  const senderLabel = message.sender || (isUser ? userName : charName);
  const resolvedUserAvatarSrc = message.userAvatarMissing
    ? null
    : message.userAvatarUrl || userAvatarUrl;
  const resolvedCharAvatarSrc = message.charAvatarUrl || charAvatarUrl;
  const avatarSrc = isPlugin ? null : isUser ? resolvedUserAvatarSrc : resolvedCharAvatarSrc;
  const avatarFallback = isUser
    ? String(senderLabel || userName || 'ME').trim().slice(0, 2).toUpperCase() || 'ME'
    : message.sender && message.sender !== charName
      ? String(message.sender).trim().slice(0, 2).toUpperCase() || 'CH'
      : charInitials || (charName || 'CH').slice(0, 2).toUpperCase();
  const canInspectPortrait = Boolean(
    avatarSrc && onInspectPortrait && !multiSelectActive,
  );

  const handleAvatarClick = (e) => {
    if (!canInspectPortrait) return;
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    onInspectPortrait({
      src: avatarSrc,
      alt: senderLabel,
      fallbackText: avatarFallback,
      anchorRect: {
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
      },
    });
  };

  const handleAvatarKeyDown = (e) => {
    if (!canInspectPortrait) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      const rect = e.currentTarget.getBoundingClientRect();
      onInspectPortrait({
        src: avatarSrc,
        alt: senderLabel,
        fallbackText: avatarFallback,
        anchorRect: {
          left: rect.left,
          right: rect.right,
          top: rect.top,
          bottom: rect.bottom,
        },
      });
    }
  };

  const totalSwipes = Math.max(1, Number(message.swipeCount ?? 1));
  const currentSwipeIdx = Math.max(
    0,
    Math.min(Number(message.swipeId ?? 0), totalSwipes - 1),
  );
  const isGreetingMsg = message.index === 0 && !isUser;
  const canSwipe = isPlugin ? Boolean(onSwipe) : isUser
    ? Boolean(onSwipe && onSaveEdit)
    : isGreetingMsg
      ? isLast && Boolean(onSwipe)
      : Boolean(onSwipe);
  const canCreateUserSwipe = isUser && Boolean(onSaveEdit);
  const canGenerateNextSwipe =
    !isUser && canSwipe && Boolean(onGenerateSwipe);
  const canAdvanceSwipe = canCreateUserSwipe || canGenerateNextSwipe;
  const handleNewUserSwipe = () => {
    if (controlsDisabled || savingEditRef.current) return;
    resetTouchDrag();
    setDraftText('');
    setIsNewSwipeDraft(true);
    setIsEditing(true);
  };
  const isAtLastSwipe = currentSwipeIdx >= totalSwipes - 1;
  const canReturnToParentChat = isLast && Boolean(onReturnToParentChat);
  const returnToParentTitle = parentChatLabel
    ? `Return to parent chat (${parentChatLabel})`
    : 'Return to parent chat';
  const canManageCheckpoint = Boolean(onManageCheckpoint);
  const activeCheckpoint =
    message?.checkpoint && typeof message.checkpoint === 'object' ? message.checkpoint : null;
  const hasCheckpoint = Boolean(activeCheckpoint?.id);
  const canEdit = !isPlugin && Boolean(onSaveEdit);
  const canUserTriggerReply = isLast && isUser && Boolean(onGenerateSwipe);

  const timerLabel = formatTimerBadge(message.durationMs, message.tokens);
  const hasModelInfo = !isUser && Boolean(message.model || message.api);
  const modelTooltipText = String(message.model || message.api || '').trim();
  const fallbackInfo =
    !isUser && message.fallbackInfo && typeof message.fallbackInfo === 'object'
      ? message.fallbackInfo
      : null;
  const worldInfoInfo =
    !isUser &&
    message.worldInfoInfo &&
    typeof message.worldInfoInfo === 'object' &&
    Number(message.worldInfoInfo.count) > 0
      ? message.worldInfoInfo
      : null;

  const formatEndpointLabel = (modelVal, apiVal) => {
    const cleanModel = String(modelVal || '').trim();
    const cleanApi = String(apiVal || '').trim();
    if (cleanModel && cleanApi && cleanModel.toLowerCase() !== cleanApi.toLowerCase()) {
      return `${cleanModel} (${cleanApi})`;
    }
    return cleanModel || cleanApi || 'Unknown';
  };

  const fallbackFromLabel = fallbackInfo
    ? formatEndpointLabel(fallbackInfo.fromModel, fallbackInfo.fromApi)
    : '';
  const fallbackToLabel = fallbackInfo
    ? formatEndpointLabel(
        fallbackInfo.toModel || message.model,
        fallbackInfo.toApi || message.api,
      )
    : '';

  const fallbackTooltipNode = fallbackInfo ? (
    <div className="bb-m3-tooltip-detail">
      <div className="bb-m3-tooltip-detail__head">
        <Icon name="shuffle" size={12} />
        <span>Fallback Redirect</span>
      </div>
      <div className="bb-m3-tooltip-detail__row">
        <span className="bb-m3-tooltip-detail__label">Route</span>
        <span className="bb-m3-tooltip-detail__value bb-m3-tooltip-detail__value--mono">
          {fallbackFromLabel}
          <span className="bb-m3-tooltip-detail__arrow" aria-hidden="true">
            →
          </span>
          {fallbackToLabel}
        </span>
      </div>
      <div className="bb-m3-tooltip-detail__row">
        <span className="bb-m3-tooltip-detail__label">Trigger</span>
        <span className="bb-m3-tooltip-detail__value">
          {fallbackInfo.reason || 'Refusal Catcher triggered'}
        </span>
      </div>
      <div className="bb-m3-tooltip-detail__row">
        <span className="bb-m3-tooltip-detail__label">Error</span>
        <span className="bb-m3-tooltip-detail__value bb-m3-tooltip-detail__value--mono bb-m3-tooltip-detail__value--error">
          {fallbackInfo.error || fallbackInfo.reason || 'Generation refused'}
        </span>
      </div>
    </div>
  ) : null;

  const worldInfoTooltipNode = worldInfoInfo ? (
    <div className="bb-m3-tooltip-detail bb-lore-tooltip">
      <div className="bb-m3-tooltip-detail__head">
        <Icon name="bookAtlas" size={12} />
        <span>
          Lore · {worldInfoInfo.count}
          {worldInfoInfo.tokens ? ` · ~${worldInfoInfo.tokens.toLocaleString('en-US')} tok` : ''}
        </span>
      </div>
      {Array.isArray(worldInfoInfo.entries) &&
        worldInfoInfo.entries.slice(0, 5).map((item, idx) => (
          <div key={`${item.book}-${item.uid}-${idx}`} className="bb-m3-tooltip-detail__row bb-lore-tooltip__row">
            <span className="bb-lore-tooltip__title">{item.title || 'Untitled'}</span>
            <span className="bb-lore-tooltip__meta">
              {formatLoreTriggerChip(item)}
              {typeof item.tokens === 'number' && Number.isFinite(item.tokens) ? ` · ~${item.tokens}` : ''}
            </span>
          </div>
        ))}
      <div className="bb-lore-tooltip__hint">
        {Array.isArray(worldInfoInfo.entries) && worldInfoInfo.entries.length > 5
          ? `+${worldInfoInfo.entries.length - 5} more · Click to inspect full text`
          : 'Click to inspect full text'}
      </div>
    </div>
  ) : null;

  const handleCopyText = () => {
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(message.text || '').catch(() => {});
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };

  const messageTimestamp = formatMessageTimestamp(message.time);
  const metadataTooltip = (
    <div className="bb-m3-tooltip-detail">
      <div className="bb-m3-tooltip-detail__head">Message #{msgNum}</div>
      {messageTimestamp.fullLabel && (
        <div className="bb-m3-tooltip-detail__row">
          <span className="bb-m3-tooltip-detail__label">Sent</span>
          <span className="bb-m3-tooltip-detail__value">{messageTimestamp.fullLabel}</span>
        </div>
      )}
      {showMetadataTokens === '1' && (
        <div className="bb-m3-tooltip-detail__row">
          <span className="bb-m3-tooltip-detail__label">Tokens</span>
          <span className="bb-m3-tooltip-detail__value bb-m3-tooltip-detail__value--mono">{message.tokens || 0}</span>
        </div>
      )}
      {showMetadataTimer === '1' && !isStreaming && timerLabel && (
        <div className="bb-m3-tooltip-detail__row">
          <span className="bb-m3-tooltip-detail__label">Speed</span>
          <span className="bb-m3-tooltip-detail__value bb-m3-tooltip-detail__value--mono">{timerLabel}</span>
        </div>
      )}
      {hasModelInfo && (
        <div className="bb-m3-tooltip-detail__row">
          <span className="bb-m3-tooltip-detail__label">Model</span>
          <span className="bb-m3-tooltip-detail__value bb-chat-msg-card__metadata-model">
            <ModelIcon model={message.model} api={message.api} size={15} />
            <span>{modelTooltipText}</span>
          </span>
        </div>
      )}
    </div>
  );
  const mobileSheetMetaSubtitle = [
    `#${msgNum}`,
    !isStreaming && messageTimestamp.label ? messageTimestamp.label : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const messageMetadata = !isEditing && !isStreaming && messageTimestamp.label ? (
    <div className="bb-chat-msg-card__metadata">
      <MessageMetadataButton
        timestamp={messageTimestamp}
        messageNumber={msgNum}
        tokens={message.tokens}
        durationLabel={timerLabel}
        tooltip={metadataTooltip}
        cycleDisplay
        className="bb-chat-msg-card__telemetry"
        timeClassName="bb-chat-msg-card__pill bb-chat-msg-card__pill--time"
      />
    </div>
  ) : null;

  const kebabItems = [
    ...(!isStreaming && !message.image && !message.plugin ? (pluginMessageActions?.list() ?? []).map((action) => ({
      id: action.key, icon: 'globe', label: `${action.label} · ${action.pluginId}`,
      onClick: () => { try { pluginMessageActions.invoke(action.key, message.id); } catch { /* Stale or revoked action; no message mutation. */ } },
    })) : []),
    {
      id: 'copy',
      icon: copied ? 'check' : 'copy',
      label: copied ? 'Copied' : 'Copy Text',
      onClick: handleCopyText,
    },
    canEdit && {
      id: 'edit',
      icon: 'edit',
      label: isEditing ? 'Close Editor' : 'Edit Message',
      onClick: handleToggleEdit,
    },
    onDuplicate && {
      id: 'duplicate',
      icon: 'copy',
      label: 'Duplicate Message',
      onClick: () => onDuplicate(message.index),
    },
    canManageCheckpoint &&
      !hasCheckpoint && {
        id: 'set-checkpoint',
        icon: 'flagOutline',
        label: 'Set Checkpoint',
        onClick: () =>
          onManageCheckpoint({
            action: 'set',
            messageIndex: message.index,
            swipeId: currentSwipeIdx,
            defaultLabel: `Checkpoint #${msgNum}`,
          }),
      },
    canManageCheckpoint &&
      hasCheckpoint && {
        id: 'rename-checkpoint',
        icon: 'edit',
        label: 'Rename Checkpoint',
        onClick: () =>
          onManageCheckpoint({
            action: 'open-rename',
            messageIndex: message.index,
            swipeId: currentSwipeIdx,
            checkpoint: activeCheckpoint,
            defaultLabel: `Checkpoint #${msgNum}`,
          }),
      },
    canManageCheckpoint &&
      hasCheckpoint && {
        id: 'remove-checkpoint',
        icon: 'flag',
        label: 'Remove Checkpoint',
        onClick: () =>
          onManageCheckpoint({
            action: 'remove',
            messageIndex: message.index,
            swipeId: currentSwipeIdx,
            checkpointId: activeCheckpoint.id,
          }),
      },
    onEnterMultiSelect && {
      id: 'select',
      icon: 'selectAll',
      label: 'Select Messages',
      onClick: () => onEnterMultiSelect(message.index),
    },
    (!isGreetingMsg && totalSwipes > 1 && onDeleteSwipe) || onDelete
      ? { divider: true, id: 'danger-div' }
      : null,
    !isGreetingMsg &&
      totalSwipes > 1 &&
      onDeleteSwipe && {
        id: 'delete-swipe',
        icon: 'trash',
        label: `Delete Swipe ${currentSwipeIdx + 1}/${totalSwipes}`,
        danger: true,
        onClick: () => onDeleteSwipe(message.index, currentSwipeIdx),
      },
    onDelete && {
      id: 'delete',
      icon: 'trash',
      label: 'Delete Message',
      danger: true,
      onClick: () => onDelete(message.index),
    },
  ].filter(Boolean).map((item) => item.divider ? item : {
    ...item,
    disabled: item.id === 'edit' ? editingDisabled || isStreaming : controlsDisabled,
  });

  const handleCardClick = (e) => {
    if (!multiSelectActive || isStreaming || !onToggleMultiSelect) return;
    if (
      e.target.closest(
        'button, a, input, textarea, summary, .bb-kebab-menu, .bb-chat-msg-card__image-frame, .bb-chat-msg-card__file-card',
      )
    ) {
      return;
    }
    if (typeof window !== 'undefined' && window.getSelection?.()?.toString()) {
      return;
    }
    onToggleMultiSelect(message.index, { shiftKey: e.shiftKey });
  };

  const triggerSwipeHaptic = () => {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(8);
      } catch {
        // ignore restricted vibration environments
      }
    }
  };

  const animatePaneSnapBack = () => {
    const paneEl = activeSwipePaneRef.current;
    const stageEl = swipeStageRef.current;
    if (!paneEl) return;
    if (snapBackTimerRef.current) clearTimeout(snapBackTimerRef.current);
    paneEl.style.transition = 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)';
    paneEl.style.transform = 'translate3d(0px, 0, 0)';
    snapBackTimerRef.current = setTimeout(() => {
      snapBackTimerRef.current = null;
      if (activeSwipePaneRef.current === paneEl) {
        paneEl.style.transition = '';
        paneEl.style.transform = '';
      }
      stageEl?.classList.remove('is-touch-dragging');
    }, 230);
  };

  const handleTouchStart = (e) => {
    if (!canSwipe || isEditing || controlsDisabled || multiSelectActive) return;
    if (
      typeof document !== 'undefined' &&
      document.documentElement.getAttribute('data-mobile-swipe-gestures') === 'false'
    ) {
      return;
    }
    if (
      e.target.closest(
        'button, a, input, textarea, .bb-kebab-menu, .bb-decorator-table-scroll, pre, code',
      )
    ) {
      return;
    }
    const t = e.touches?.[0];
    // Reserve <= 24px left screen edge for NavigationDrawer edge-swipe
    if (!t || t.clientX <= 24) {
      touchStartRef.current = null;
      return;
    }
    if (snapBackTimerRef.current) {
      clearTimeout(snapBackTimerRef.current);
      snapBackTimerRef.current = null;
    }
    touchStartRef.current = {
      x: t.clientX,
      y: t.clientY,
      lastX: t.clientX,
      lastTime: performance.now(),
      velocityX: 0,
      liveOffset: 0,
      axis: 'pending',
    };
  };

  const handleTouchMove = (e) => {
    const st = touchStartRef.current;
    if (!st || !canSwipe || isEditing || controlsDisabled) return;
    const t = e.touches?.[0];
    if (!t) return;
    const dx = t.clientX - st.x;
    const dy = t.clientY - st.y;

    if (st.axis === 'pending') {
      if (Math.abs(dx) < 7 && Math.abs(dy) < 7) return;
      if (Math.abs(dx) > Math.abs(dy) * 1.2) {
        st.axis = 'horizontal';
        swipeStageRef.current?.classList.add('is-touch-dragging');
        if (activeSwipePaneRef.current) {
          activeSwipePaneRef.current.style.transition = 'none';
        }
      } else {
        touchStartRef.current = null;
        return;
      }
    }

    if (st.axis !== 'horizontal') return;
    if (e.cancelable) e.preventDefault();

    const now = performance.now();
    const dt = Math.max(1, now - st.lastTime);
    st.velocityX = (t.clientX - st.lastX) / dt;
    st.lastX = t.clientX;
    st.lastTime = now;

    const blockedRight = dx > 0 && currentSwipeIdx <= 0;
    const blockedLeft = dx < 0 && isAtLastSwipe && !canAdvanceSwipe;
    const liveOffset = blockedRight || blockedLeft ? dx * 0.22 : dx;
    st.liveOffset = liveOffset;

    if (activeSwipePaneRef.current) {
      activeSwipePaneRef.current.style.transform = `translate3d(${liveOffset.toFixed(1)}px, 0, 0)`;
    }
  };

  const resetTouchDrag = () => {
    const st = touchStartRef.current;
    touchStartRef.current = null;
    if (st?.axis === 'horizontal') {
      animatePaneSnapBack();
    }
  };

  const handleTouchEnd = (e) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || !canSwipe || isEditing || controlsDisabled) return;
    if (start.axis !== 'horizontal') return;

    const t = e.changedTouches?.[0];
    const endX = t ? t.clientX : start.lastX;
    const dx = endX - start.x;
    const stageWidth = swipeStageRef.current?.offsetWidth || 320;
    const distanceThreshold = Math.min(82, Math.max(48, stageWidth * 0.22));
    const passedByDistance = Math.abs(dx) >= distanceThreshold;
    const passedByFlick = Math.abs(dx) >= 24 && Math.abs(start.velocityX) >= 0.42;

    if (
      (typeof window !== 'undefined' && window.getSelection?.()?.toString()) ||
      (!passedByDistance && !passedByFlick)
    ) {
      animatePaneSnapBack();
      return;
    }

    if (dx > 0) {
      if (currentSwipeIdx > 0 && onSwipe) {
        lastSwipeReleaseXRef.current = Math.round(start.liveOffset);
        triggerSwipeHaptic();
        onSwipe(message, currentSwipeIdx - 1);
        return;
      }
      animatePaneSnapBack();
      return;
    }

    if (!isAtLastSwipe && onSwipe) {
      lastSwipeReleaseXRef.current = Math.round(start.liveOffset);
      triggerSwipeHaptic();
      onSwipe(message, currentSwipeIdx + 1);
      return;
    }

    if (canAdvanceSwipe) {
      lastSwipeReleaseXRef.current = Math.round(start.liveOffset);
      triggerSwipeHaptic();
      if (canCreateUserSwipe) {
        animatePaneSnapBack();
        handleNewUserSwipe();
      } else {
        onGenerateSwipe(message);
      }
      return;
    }

    animatePaneSnapBack();
  };

  const handleDoubleClickBody = (e) => {
    if (isEditing || editingDisabled || isStreaming || multiSelectActive || !onSaveEdit) return;
    if (
      typeof document === 'undefined' ||
      document.documentElement.getAttribute('data-click-to-edit') !== 'double-click'
    ) {
      return;
    }
    if (
      e.target.closest(
        'button, a, input, textarea, summary, code, pre, .bb-kebab-menu, .bb-recap-box',
      )
    ) {
      return;
    }
    setDraftText(stripThinkingBlocks(message.text));
    setIsEditing(true);
  };

  const inlineAvatar = (
    <span
      className={[
        'bb-chat-msg-card__inline-avatar',
        canInspectPortrait ? 'bb-chat-msg-card__inline-avatar--interactive' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      role={canInspectPortrait ? 'button' : undefined}
      tabIndex={canInspectPortrait ? 0 : undefined}
      aria-label={canInspectPortrait ? `Open ${senderLabel} portrait` : undefined}
      aria-hidden={canInspectPortrait ? undefined : 'true'}
      onClick={canInspectPortrait ? handleAvatarClick : undefined}
      onKeyDown={canInspectPortrait ? handleAvatarKeyDown : undefined}
    >
      {isPlugin ? <Icon name="images" size={20} /> : <GroupPortraitTransition
        src={avatarSrc}
        alt=""
        loading={isLast ? 'eager' : 'lazy'}
        className="bb-chat-msg-card__avatar-img"
        fallback={<span>{avatarFallback}</span>}
      />}
    </span>
  );
  const cardElement = (
    <article
      className={[
        'bb-chat-msg-card',
        'bb-chat-msg-card--classic',
        isUser ? 'bb-chat-msg-card--user' : 'bb-chat-msg-card--ai',
        'bb-chat-msg-card--boxed',
        isLast ? 'bb-chat-msg-card--last' : '',
        isDimmed && !multiSelected ? 'bb-chat-msg-card--dimmed' : '',
        isEditing ? 'bb-chat-msg-card--editing' : '',
        multiSelectActive ? 'bb-chat-msg-card--selectable' : '',
        multiSelectActive && multiSelected ? 'bb-chat-msg-card--selected' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      data-message-index={message.index}
      data-portrait-scale={resolvedPortraitScale}
      style={{ '--bb-msg-portrait-scale': resolvedPortraitScale / 100 }}
      onClick={multiSelectActive ? handleCardClick : undefined}
      onDoubleClick={handleDoubleClickBody}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={resetTouchDrag}
    >
      <div className="bb-chat-msg-card__avatar-rail">
        <div
          className={[
            'bb-chat-msg-card__avatar',
            canInspectPortrait ? 'bb-chat-msg-card__avatar--interactive' : '',
          ]
            .filter(Boolean)
            .join(' ')}
          role={canInspectPortrait ? 'button' : undefined}
          tabIndex={canInspectPortrait ? 0 : undefined}
          aria-label={canInspectPortrait ? `Open ${senderLabel} portrait` : undefined}
          onClick={canInspectPortrait ? handleAvatarClick : undefined}
          onKeyDown={canInspectPortrait ? handleAvatarKeyDown : undefined}
        >
          {isPlugin ? <Icon name="images" size={28} /> : <GroupPortraitTransition
            src={avatarSrc}
            alt={senderLabel}
            loading={isLast ? 'eager' : 'lazy'}
            className="bb-chat-msg-card__avatar-img"
            fallback={<span>{avatarFallback}</span>}
          />}
          {!isLast && (
            <span className="bb-chat-msg-card__avatar-num">#{msgNum}</span>
          )}
          {!isUser && !isPlugin && Array.isArray(groupSpeakerStack) && groupSpeakerStack.length > 0 && (
            <div className="bb-chat-msg-card__speaker-stack" aria-label="Additional speaking characters">
              <AvatarStack items={groupSpeakerStack} size={24} maxVisible={4} />
            </div>
          )}
        </div>
      </div>

      <div className="bb-chat-msg-card__surface">
        <div className="bb-chat-msg-card__content">
        <header className="bb-chat-msg-card__header">
          <div className="bb-chat-msg-card__sender-wrap">
            {inlineAvatar}
            <div className="bb-chat-msg-card__author-line">
              <h3 className="bb-chat-msg-card__sender" title={senderLabel}>
                {senderLabel}
              </h3>
              {hasModelInfo && (
                <Tooltip content={modelTooltipText} mono>
                  <span
                    className="bb-chat-msg-card__model-badge"
                    tabIndex={0}
                    aria-label={`Model: ${modelTooltipText}`}
                  >
                    <ModelIcon model={message.model} api={message.api} size={15} />
                  </span>
                </Tooltip>
              )}
              {isPlugin && <Badge>Plugin</Badge>}
              {(fallbackInfo || worldInfoInfo) && (
                <span className="bb-chat-msg-card__model-group">
                  {worldInfoInfo && (
                    <Tooltip content={worldInfoTooltipNode} rich>
                      <button
                        type="button"
                        className="bb-chat-msg-card__lore-badge"
                        aria-label={`Inspect lorebook context (${worldInfoInfo.count} entries)`}
                        onClick={() => setLoreModalOpen(true)}
                      >
                        <Icon name="bookAtlas" size={12} />
                        <span>{worldInfoInfo.count}</span>
                      </button>
                    </Tooltip>
                  )}
                  {fallbackInfo && (
                    <Tooltip content={fallbackTooltipNode} rich>
                      <span
                        className="bb-chat-msg-card__fallback-badge"
                        tabIndex={0}
                        aria-label={`Fallback redirect: ${fallbackFromLabel} to ${fallbackToLabel}. ${fallbackInfo.reason || ''} (${fallbackInfo.error || ''})`}
                      >
                        <Icon name="shuffle" size={13} />
                      </span>
                    </Tooltip>
                  )}
                </span>
              )}
              {message.index === 0 && !isUser && totalSwipes > 1 && (
                <Badge counter size="xs" mono className="bb-chat-msg-card__role-pill">
                  Intro {currentSwipeIdx + 1}/{totalSwipes}
                </Badge>
              )}
              {hasCheckpoint && (
                <Badge
                  size="xs"
                  variant="tonal"
                  icon="flag"
                  className={[
                    'bb-chat-msg-card__checkpoint-badge',
                    canManageCheckpoint && !controlsDisabled ? 'is-interactive' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  tooltip={
                    canManageCheckpoint && !controlsDisabled
                      ? `Checkpoint: ${activeCheckpoint.label} (Click to rename)`
                      : `Checkpoint: ${activeCheckpoint.label}`
                  }
                  role={canManageCheckpoint && !controlsDisabled ? 'button' : undefined}
                  tabIndex={canManageCheckpoint && !controlsDisabled ? 0 : undefined}
                  onClick={
                    canManageCheckpoint && !controlsDisabled
                      ? (e) => {
                          e.stopPropagation();
                          onManageCheckpoint({
                            action: 'open-rename',
                            messageIndex: message.index,
                            swipeId: currentSwipeIdx,
                            checkpoint: activeCheckpoint,
                            defaultLabel: `Checkpoint #${msgNum}`,
                          });
                        }
                      : undefined
                  }
                  onKeyDown={
                    canManageCheckpoint && !controlsDisabled
                      ? (e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            e.stopPropagation();
                            onManageCheckpoint({
                              action: 'open-rename',
                              messageIndex: message.index,
                              swipeId: currentSwipeIdx,
                              checkpoint: activeCheckpoint,
                              defaultLabel: `Checkpoint #${msgNum}`,
                            });
                          }
                        }
                      : undefined
                  }
                >
                  {activeCheckpoint.label}
                </Badge>
              )}
            </div>
          </div>
          {messageMetadata}
          {multiSelectActive && (
            <div className="bb-chat-msg-card__header-right">
              {isEditing ? (
                <div className="bb-chat-msg-card__actions">
                  <Button
                    variant="b2"
                    icon="arrowUp"
                    title="Move message up"
                    disabled={!onMove || !canMoveUp || movingMessage || savingEdit || actionsDisabled || editingDisabled || isNewSwipeDraft}
                    onClick={() => handleMoveMessage('up')}
                  />
                  <Button
                    variant="b2"
                    icon="arrowDown"
                    title="Move message down"
                    disabled={!onMove || !canMoveDown || movingMessage || savingEdit || actionsDisabled || editingDisabled || isNewSwipeDraft}
                    onClick={() => handleMoveMessage('down')}
                  />
                </div>
              ) : (
                <div className="bb-chat-msg-card__actions">
                  <Checkbox
                    checked={multiSelected}
                    disabled={controlsDisabled}
                    size="md"
                    aria-label={`Select message #${msgNum}`}
                    onChange={(_, evt) =>
                      onToggleMultiSelect?.(message.index, {
                        shiftKey: Boolean(evt?.shiftKey),
                      })
                    }
                  />
                </div>
              )}
            </div>
          )}
        </header>

        {isEditing ? (
          <div
            className="bb-chat-msg-card__editor"
            onKeyDown={handleEditKeyDown}
          >
            <Suspense fallback={null}>
              <LazyMarkdownEditor
                label={isNewSwipeDraft ? `New Swipe · Message #${msgNum}` : `Delta Edit Message #${msgNum}`}
                value={draftText}
                onChange={setDraftText}
                onKeyDown={handleEditKeyDown}
                autoFocusEnd
              />
            </Suspense>
            <div className="bb-chat-msg-card__editor-actions">
              <Button
                variant="b1"
                size="sm"
                icon="close"
                title="Cancel editing (Esc)"
                disabled={savingEdit || movingMessage}
                onClick={handleCancelEdit}
              >
                Cancel
              </Button>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {!isGreetingMsg && (canSwipe || canCreateUserSwipe) && !isNewSwipeDraft && (
                  <Button
                    variant="b1"
                    size="sm"
                    icon="plus"
                    disabled={savingEdit || movingMessage || actionsDisabled}
                    onClick={() => handleCommitEdit(true)}
                  >
                    Save Swipe
                  </Button>
                )}
                <Button
                  variant="b1"
                  size="sm"
                  emphasis="filled"
                  icon="check"
                  disabled={savingEdit || movingMessage || editingDisabled || isStreaming || (isNewSwipeDraft && actionsDisabled)}
                  title={
                    resolvedSubmitMode === 'ctrl-enter'
                      ? 'Save changes (Ctrl+Enter)'
                      : resolvedSubmitMode === 'enter'
                        ? 'Save changes (Enter)'
                        : 'Save changes'
                  }
                  onClick={() => handleCommitEdit(false)}
                >
                  {isNewSwipeDraft ? 'Save Swipe' : 'Save Delta'}
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <div ref={streamLayoutRef} className="bb-chat-msg-card__stream-layout">
          <div
            className={[
              'bb-chat-msg-card__stream-sizer',
              smoothResizeActive ? 'is-sizing' : '',
              smoothResizeActive && sizerAnimate ? 'is-animating' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            style={
              smoothResizeActive && sizerHeight !== null
                ? { height: `${sizerHeight}px` }
                : undefined
            }
          >
            <div ref={streamInnerRef} className="bb-chat-msg-card__stream-inner">
              <div
                ref={swipeStageRef}
                className={[
                  'bb-chat-msg-card__swipe-stage',
                  swipeTransition ? 'is-swiping' : '',
                  swipeHeightAnimating ? 'is-height-animating' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                style={
                  swipeStageHeight !== null
                    ? { height: `${swipeStageHeight}px` }
                    : undefined
                }
              >
                {swipeTransition?.outgoing && (
                  <div
                    key={`out-${swipeTransition.seq}`}
                    className={`bb-chat-msg-card__swipe-pane bb-chat-msg-card__swipe-pane--outgoing bb-chat-msg-card__swipe-pane--out-${swipeTransition.dir}`}
                    style={
                      swipeTransition.startX
                        ? { '--bb-swipe-start-x': `${swipeTransition.startX}px` }
                        : undefined
                    }
                    aria-hidden="true"
                  >
                    <MessageDecorator
                      disclosureVariant="boxed"
                      disclosureWidth="full-width"
                      text={swipeTransition.outgoing.text}
                      displayTransform={displayTransform}
                      macroContext={macroContext}
                      reasoning={swipeTransition.outgoing.reasoning}
                      webFetchActions={swipeTransition.outgoing.webFetchActions}
                      reasoningDurationMs={swipeTransition.outgoing.reasoningDurationMs}
                      userName={userName}
                      charName={charName}
                      isUser={isUser}
                      depth={depth}
                      isStreaming={false}
                      streamPhase={null}
                      streamStalled={false}
                      isRecapCompressed={
                        !isUser &&
                        typeof recapCompressDepth === 'number' &&
                        depth >= recapCompressDepth
                      }
                      recapCompressDepth={recapCompressDepth}
                    />
                  </div>
                )}

                <div
                  key={activePaneSeq}
                  ref={activeSwipePaneRef}
                  className={[
                    'bb-chat-msg-card__swipe-pane',
                    'bb-chat-msg-card__swipe-pane--active',
                    activePaneDir ? `bb-chat-msg-card__swipe-pane--in-${activePaneDir}` : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                >
                  {(Boolean(message.text) ||
                    Boolean(message.reasoning) ||
                    Boolean(message.webFetchActions?.length) ||
                    isStreaming ||
                    !Array.isArray(message.attachments) ||
                    message.attachments.length === 0) && (
                    <PluginRichMessage ownerId={message.id} text={message.text} source={message}
                      disabled={Boolean(isStreaming || message.image || message.imageGenerating || message.plugin)}>
                    <MessageDecorator
                      disclosureVariant="boxed"
                      disclosureWidth="full-width"
                      text={message.image || message.imageGenerating ? '' : message.text}
                      displayTransform={displayTransform}
                      renderBodySurface={renderAnswerSurface}
                      macroContext={macroContext}
                      reasoning={message.reasoning}
                      webFetchActions={message.webFetchActions}
                      reasoningDurationMs={message.reasoningDurationMs}
                      userName={userName}
                      charName={charName}
                      isUser={isUser}
                      depth={depth}
                      isStreaming={isStreaming && !message.imageGenerating && !message.image}
                      streamPhase={message.streamPhase || null}
                      streamStatus={isStreaming ? message.streamStatus : null}
                      streamStalled={Boolean(isStreaming && message.streamStalled)}
                      isRecapCompressed={
                        !isUser &&
                        typeof recapCompressDepth === 'number' &&
                        depth >= recapCompressDepth
                      }
                      recapCompressDepth={recapCompressDepth}
                      onSaveRecap={!isUser && onSaveEdit && !editingDisabled && !isStreaming ? handleQuickSaveRecap : undefined}
                      onSaveThink={onSaveEdit && !editingDisabled && !isStreaming ? handleQuickSaveThink : undefined}
                    />
                    </PluginRichMessage>
                  )}

                  <div className={message.image || message.imageGenerating ? 'bb-chat-msg-card__generated-image' : undefined}>
                  {message.imageGenerating && !message.attachments?.length && <ImageGenerationFrame generating
                    aspectRatio={message.imageAspectRatio} progress={message.imageProgress}
                    limitHeight={imageSwipeOptions?.limitGeneratedImageHeight !== false} />}
                  {Array.isArray(message.attachments) && message.attachments.length > 0 && (
                    <div className="bb-chat-msg-card__attachments">
                      {message.attachments.map((att, attIdx) => {
                        const kind = att.kind || inferAttachmentKind(att);
                        const srcUrl = att.url || att.previewUrl || '';
                        const removeBtn =
                          onRemoveAttachment && !isStreaming ? (
                            <Tooltip content={`Remove ${att.name || 'attachment'} from message`}>
                              <button
                                type="button"
                                className="bb-chat-msg-card__attachment-remove"
                                aria-label={`Remove ${att.name || 'attachment'} from message`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onRemoveAttachment(message.index, attIdx, message);
                                }}
                              >
                                <Icon name="close" size={14} />
                              </button>
                            </Tooltip>
                          ) : null;

                        if (kind === 'image' && srcUrl) {
                          const imageControls = message.image ? <ImageVariantControls
                            index={message.image.swipeId} count={message.image.swipeCount}
                            randomSeed={imageSwipeOptions?.randomSeedOnSwipe !== false}
                            limitHeight={imageSwipeOptions?.limitGeneratedImageHeight !== false}
                            optionsBusy={imageSwipeOptionsBusy}
                            onHeightLimitChange={onToggleImageSwipeOption ? (value) => onToggleImageSwipeOption('limitGeneratedImageHeight', value) : undefined}
                            disabled={controlsDisabled} seedDisabled={imageSwipeOptionsDisabled}
                            onSeedChange={onToggleImageSwipeOption ? (value) => onToggleImageSwipeOption('randomSeedOnSwipe', value) : undefined}
                            onSelect={onSwipe ? (index) => onSwipe({ ...message, imageSwipe: true }, index) : undefined}
                            onGenerate={onGenerateSwipe ? () => onGenerateSwipe({ ...message, imageSwipe: true }) : undefined} /> : null;
                          const imageButton = <button type="button" className="bb-chat-msg-card__image-frame"
                            aria-label={`View ${att.name || att.title || 'image'}`} onClick={() => setLightboxIdx(attIdx)}>
                            <img key={srcUrl} src={srcUrl} alt={att.name || att.title || 'Attached image'} loading="lazy"
                              className="bb-chat-msg-card__image" />
                          </button>;
                          return (
                            <div
                              key={message.image ? `generated-image-${currentSwipeVal}-${attIdx}` : att.id || `${att.name}-${attIdx}`}
                              className="bb-chat-msg-card__attachment-item bb-chat-msg-card__attachment-item--image"
                            >
                              {message.image ? <ImageGenerationFrame generating={Boolean(message.imageGenerating)}
                                mediaKey={srcUrl}
                                limitHeight={imageSwipeOptions?.limitGeneratedImageHeight !== false}
                                progress={message.imageProgress}
                                aspectRatio={att.width > 0 && att.height > 0 ? att.width / att.height : message.imageAspectRatio}
                                leadingControls={<>
                                  <ImageGenerationSettingsControl disabled={controlsDisabled || !renderImageGenerationSettings}>
                                    {() => renderImageGenerationSettings?.()}
                                  </ImageGenerationSettingsControl>
                                  <ImageAspectRatioControl
                                  value={imageSwipeOptions?.generationAspectRatio || 'auto'}
                                  options={(imageSwipeOptions?.aspectRatioControl?.options || []).map((option) => ({ value: option.value, label: option.value }))}
                                  disabled={controlsDisabled || imageSwipeOptionsDisabled || !imageSwipeOptions?.aspectRatioControl}
                                  busy={imageSwipeOptionsBusy}
                                  onChange={onToggleImageSwipeOption ? (value) => onToggleImageSwipeOption('generationAspectRatio', value) : undefined} /></>}
                                controls={imageControls}>{imageButton}</ImageGenerationFrame>
                                : <Tooltip content={`Click to view ${att.name || att.title || 'image'}`}>{imageButton}</Tooltip>}
                              {removeBtn}
                            </div>
                          );
                        }

                        const ext = (att.ext || getFileExtension(att.name)).slice(0, 5);
                        const sizeStr = att.size ? formatFileSize(att.size) : '';
                        return (
                          <div
                            key={att.id || `${att.name}-${attIdx}`}
                            className="bb-chat-msg-card__attachment-item bb-chat-msg-card__attachment-item--file"
                          >
                            <Tooltip content={`Click to open ${att.name || 'file'}`}>
                              <button
                                type="button"
                                className="bb-chat-msg-card__file-card"
                                aria-label={`Open ${att.name || 'file'}`}
                                onClick={() => setLightboxIdx(attIdx)}
                              >
                                <span className="bb-chat-msg-card__file-badge" aria-hidden="true">
                                  <Icon name={resolveAttachmentIcon(kind)} size={18} />
                                  {ext && <span className="bb-chat-msg-card__file-ext">{ext}</span>}
                                </span>
                                <span className="bb-chat-msg-card__file-meta">
                                  <span className="bb-chat-msg-card__file-name">
                                    {att.name || 'Attached file'}
                                  </span>
                                  <span className="bb-chat-msg-card__file-sub">
                                    {sizeStr || (ext ? `${ext.toUpperCase()} file` : 'Attachment')}
                                  </span>
                                </span>
                                <span className="bb-chat-msg-card__file-open" aria-hidden="true">
                                  <Icon name="expand" size={16} />
                                </span>
                              </button>
                            </Tooltip>
                            {removeBtn}
                          </div>
                        );
                      })}
                    </div>
                  )}
                  </div>
                  {message.image && <ImagePromptBox key={message.image.messageId} prompt={message.image.positivePrompt}
                    variantId={message.image.variantId} generating={Boolean(message.imageGenerating)}
                    open={imagePromptOpen} onOpenChange={setImagePromptOpen}
                    resizeState={imagePromptResizeRef}
                    disabled={imagePromptDisabled}
                    onSavePrompt={onSaveImagePrompt ? (prompt) => onSaveImagePrompt(message, prompt) : undefined} />}
                  {message.image && Boolean(message.text || isStreaming) && <MessageDecorator
                    disclosureVariant="boxed"
                    disclosureWidth="full-width"
                    text={message.text} macroContext={macroContext} userName={userName} charName={charName}
                    displayTransform={displayTransform}
                    renderBodySurface={renderAnswerSurface}
                    isUser={false} depth={depth} isStreaming={isStreaming && !message.imageGenerating}
                    streamPhase={message.streamPhase || null} streamStalled={Boolean(message.streamStalled)}
                    streamStatus={isStreaming ? message.streamStatus : null}
                    isRecapCompressed={typeof recapCompressDepth === 'number' && depth >= recapCompressDepth}
                    recapCompressDepth={recapCompressDepth}
                    onSaveRecap={onSaveEdit && !editingDisabled && !isStreaming ? handleQuickSaveRecap : undefined} />}
                  {isPlugin && message.attachments?.length > 0 && (
                    <ImagePromptBox key={message.plugin.messageId}
                      variantId={message.plugin.variantId} generating={Boolean(message.imageGenerating)}
                      open={imagePromptOpen} onOpenChange={setImagePromptOpen}
                      resizeState={imagePromptResizeRef}
                      prompt={message.plugin.positivePrompt} disabled={imagePromptDisabled}
                      onSavePrompt={onSaveImagePrompt ? (prompt) => onSaveImagePrompt(message, prompt) : undefined} />
                  )}
                </div>
              </div>
            </div>
          </div>
          </div>
        )}

        {!isEditing && (
          <footer className="bb-chat-msg-card__footer">
            {!multiSelectActive && (
            <div
              className={`bb-chat-msg-card__swipes ${
                canSwipe ? 'has-stepper' : 'no-stepper'
              }`.trim()}
            >
              <div className="bb-chat-msg-card__variants">
              {canSwipe && (
                <div
                  className="bb-chat-msg-card__swipe-stepper"
                  role="group"
                    aria-label={isPlugin ? 'Image variants' : isUser ? 'User message variants' : 'Response variants'}
                >
                  <Button
                    variant="b2"
                    size="md"
                    className="bb-chat-msg-card__ctrl-btn"
                    icon={<Icon name="chevronLeft" size={18} />}
                    disabled={controlsDisabled || currentSwipeIdx <= 0}
                    title="Previous swipe (←)"
                    aria-label="Previous swipe"
                    onClick={() => {
                      if (onSwipe) {
                        triggerSwipeHaptic();
                        onSwipe(message, currentSwipeIdx - 1);
                      }
                    }}
                  />

                  <span className="bb-chat-msg-card__swipe-count">
                    {currentSwipeIdx + 1} / {totalSwipes}
                  </span>

                  <Button
                    variant="b2"
                    size="md"
                    className={`bb-chat-msg-card__ctrl-btn ${
                      isAtLastSwipe && canGenerateNextSwipe ? 'is-generate-next' : ''
                    }`.trim()}
                    icon={<Icon name="chevronRight" size={18} />}
                    disabled={controlsDisabled || (isAtLastSwipe && !canAdvanceSwipe)}
                    title={
                      isAtLastSwipe && canAdvanceSwipe
                        ? canCreateUserSwipe ? 'Create new swipe (→)' : 'Generate new swipe (→)'
                        : 'Next swipe (→)'
                    }
                    aria-label={
                      isAtLastSwipe && canAdvanceSwipe
                        ? canCreateUserSwipe ? 'Create new swipe' : 'Generate new swipe'
                        : 'Next swipe'
                    }
                    onClick={() => {
                      triggerSwipeHaptic();
                      if (isAtLastSwipe && canCreateUserSwipe) {
                        handleNewUserSwipe();
                      } else if (isAtLastSwipe && canGenerateNextSwipe) {
                        onGenerateSwipe(message);
                      } else if (onSwipe) {
                        onSwipe(message, currentSwipeIdx + 1);
                      }
                    }}
                  />
                </div>
              )}

              </div>

              {(canSwipe
                ? Boolean(canManageCheckpoint || canEdit)
                : Boolean(
                    (canUserTriggerReply || canReturnToParentChat) &&
                      (canManageCheckpoint || canEdit),
                  )) && <span className="bb-chat-msg-card__ctrl-sep" aria-hidden="true" />}

              <div className="bb-chat-msg-card__controls">
                <div className="bb-chat-msg-card__swipes-left">
                  {isPlugin && (
                    <IconToggleButton icon="seedRotation" variant="ghost" size="md"
                      label="Random Seed on Swipe" active={imageSwipeOptions?.randomSeedOnSwipe !== false}
                      disabled={controlsDisabled || imageSwipeOptionsDisabled}
                      busy={imageSwipeOptionsBusy}
                      onToggle={(value) => onToggleImageSwipeOption?.('randomSeedOnSwipe', value)} />
                  )}
                  {canUserTriggerReply && (
                    <Button
                      variant="b2"
                      size="md"
                      className="bb-chat-msg-card__ctrl-btn is-generate-next"
                      icon={<Icon name="sparkles" size={16} />}
                      disabled={controlsDisabled}
                      title={`Generate ${charName}'s reply`}
                      aria-label={`Generate ${charName}'s reply`}
                      onClick={() => onGenerateSwipe(message)}
                    />
                  )}
                  {canSwipe && onContinue && (
                    <Button
                      variant="b2"
                      size="md"
                      className="bb-chat-msg-card__ctrl-btn"
                      icon={<Icon name="continueArrow" size={17} />}
                      disabled={controlsDisabled}
                      title="Continue message"
                      aria-label="Continue message"
                      onClick={() => onContinue(message)}
                    />
                  )}
                  {canReturnToParentChat && (
                    <Button
                      variant="b2"
                      size="md"
                      className="bb-chat-msg-card__ctrl-btn"
                      icon={<Icon name="undo" size={17} />}
                      disabled={controlsDisabled}
                      title={returnToParentTitle}
                      aria-label={returnToParentTitle}
                      onClick={() => onReturnToParentChat()}
                    />
                  )}
                </div>
                {Boolean(isPlugin || canUserTriggerReply || (canSwipe && onContinue) || canReturnToParentChat) && (
                  <span className="bb-chat-msg-card__ctrl-sep" aria-hidden="true" />
                )}
                <div className="bb-chat-msg-card__swipes-right">
                {canManageCheckpoint && (
                  <Button
                    variant="b2"
                    size="md"
                    className="bb-chat-msg-card__ctrl-btn"
                    icon={<Icon name={hasCheckpoint ? 'flag' : 'flagOutline'} size={16} />}
                    active={hasCheckpoint}
                    disabled={controlsDisabled}
                    title={
                      hasCheckpoint
                        ? `Checkpoint "${activeCheckpoint.label}" (Click to edit or remove)`
                        : 'Set checkpoint on this message'
                    }
                    aria-label={
                      hasCheckpoint
                        ? `Edit checkpoint ${activeCheckpoint.label}`
                        : 'Set checkpoint on this message'
                    }
                    onClick={() =>
                      onManageCheckpoint(
                        hasCheckpoint
                          ? {
                              action: 'open-rename',
                              messageIndex: message.index,
                              swipeId: currentSwipeIdx,
                              checkpoint: activeCheckpoint,
                              defaultLabel: `Checkpoint #${msgNum}`,
                            }
                          : {
                              action: 'set',
                              messageIndex: message.index,
                              swipeId: currentSwipeIdx,
                              defaultLabel: `Checkpoint #${msgNum}`,
                            },
                      )
                    }
                  />
                )}

                {canEdit && (
                  <Button
                    variant="b2"
                    size="md"
                    className="bb-chat-msg-card__ctrl-btn"
                    icon={<Icon name="edit" size={16} />}
                    active={isEditing}
                    disabled={editingDisabled || isStreaming}
                    title="Edit message"
                    aria-label="Edit message"
                    onClick={handleToggleEdit}
                  />
                )}
                <KebabMenu
                  items={kebabItems}
                  size="sm"
                  title={`${senderLabel} · Message #${msgNum}`}
                  subtitle={mobileSheetMetaSubtitle}
                  disabled={editingDisabled || isStreaming}
                />
                <PluginButtons location="message.actions" messageId={message.id} disabled={controlsDisabled} />
                </div>
              </div>
            </div>
            )}
          </footer>
        )}
        </div>
      </div>

      <PluginMessageResults tasks={pluginMessageActions?.getTasks(message.id)} onCancel={pluginMessageActions?.cancel} />
      {!isStreaming && <PluginUiSlot slot="message" />}
      {Array.isArray(message?.attachments) && message.attachments.length > 0 && (
        <AttachmentLightbox
          items={message.attachments}
          activeIndex={lightboxIdx}
          onClose={() => setLightboxIdx(-1)}
          onChangeIndex={setLightboxIdx}
        />
      )}
      {worldInfoInfo && loreModalOpen && (
        <LoreContextModal
          open={loreModalOpen}
          onClose={() => setLoreModalOpen(false)}
          title={`Lorebook Context · Message #${msgNum}`}
          subtitle={totalSwipes > 1 ? `Swipe ${currentSwipeIdx + 1}/${totalSwipes} · ${worldInfoInfo.count} ${worldInfoInfo.count === 1 ? 'entry' : 'entries'}` : undefined}
          entries={worldInfoInfo.entries}
          totalTokens={worldInfoInfo.tokens}
          budgetTokens={worldInfoInfo.budgetTokens}
          activatedRawTokens={worldInfoInfo.activatedRawTokens}
          retentionPercent={worldInfoInfo.retentionPercent}
        />
      )}
    </article>
  );
  return renderMessageSurface(cardElement, { isLast });
}

function areMessagesEquivalent(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.id === b.id &&
    a.index === b.index &&
    a.text === b.text &&
    a.reasoning === b.reasoning &&
    a.webFetchActions === b.webFetchActions &&
    a.reasoningDurationMs === b.reasoningDurationMs &&
    Boolean(a.isStreaming) === Boolean(b.isStreaming) &&
    (a.streamPhase || null) === (b.streamPhase || null) &&
    Boolean(a.streamStalled) === Boolean(b.streamStalled) &&
    (a.swipeId ?? 0) === (b.swipeId ?? 0) &&
    (a.swipeCount ?? 1) === (b.swipeCount ?? 1) &&
    a.tokens === b.tokens &&
    a.durationMs === b.durationMs &&
    a.api === b.api &&
    a.model === b.model &&
    a.fallbackInfo === b.fallbackInfo &&
    a.worldInfoInfo === b.worldInfoInfo &&
    a.sender === b.sender &&
    a.time === b.time &&
    Boolean(a.isUser) === Boolean(b.isUser) &&
    a.userAvatarUrl === b.userAvatarUrl &&
    Boolean(a.userAvatarMissing) === Boolean(b.userAvatarMissing) &&
    a.charAvatarUrl === b.charAvatarUrl &&
    a.characterAvatar === b.characterAvatar &&
    a.attachments === b.attachments &&
    a.plugin === b.plugin &&
    a.imageReply === b.imageReply &&
    a.image === b.image &&
    Boolean(a.imageGenerating) === Boolean(b.imageGenerating) &&
    a.imageAspectRatio === b.imageAspectRatio &&
    a.imageProgress === b.imageProgress &&
    (a.checkpoint?.id || null) === (b.checkpoint?.id || null) &&
    (a.checkpoint?.label || '') === (b.checkpoint?.label || '')
  );
}

function areChatMessageCardPropsEqual(prev, next) {
  return (
    areMessagesEquivalent(prev.message, next.message) &&
    prev.chatScopeKey === next.chatScopeKey &&
    prev.imageSwipeOptions === next.imageSwipeOptions &&
    prev.renderImageGenerationSettings === next.renderImageGenerationSettings &&
    prev.imageSwipeOptionsDisabled === next.imageSwipeOptionsDisabled &&
    prev.imageSwipeOptionsBusy === next.imageSwipeOptionsBusy &&
    prev.onSaveImagePrompt === next.onSaveImagePrompt &&
    prev.onToggleImageSwipeOption === next.onToggleImageSwipeOption &&
    prev.depth === next.depth &&
    prev.isLast === next.isLast &&
    prev.portraitScale === next.portraitScale &&
    prev.renderMessageSurface === next.renderMessageSurface &&
    prev.renderContentSurface === next.renderContentSurface &&
    prev.actionsDisabled === next.actionsDisabled &&
    prev.editingDisabled === next.editingDisabled &&
    prev.imagePromptDisabled === next.imagePromptDisabled &&
    prev.swipeMotionEnabled === next.swipeMotionEnabled &&
    prev.dimmed === next.dimmed &&
    prev.userName === next.userName &&
    prev.userAvatarUrl === next.userAvatarUrl &&
    prev.charName === next.charName &&
    prev.macroContext === next.macroContext &&
    prev.displayTransform === next.displayTransform &&
    prev.pluginMessageActions === next.pluginMessageActions &&
    prev.charAvatarUrl === next.charAvatarUrl &&
    prev.charInitials === next.charInitials &&
    (prev.groupSpeakerStack?.length || 0) === (next.groupSpeakerStack?.length || 0) &&
    (!prev.groupSpeakerStack ||
      prev.groupSpeakerStack.every(
        (item, idx) =>
          item?.id === next.groupSpeakerStack?.[idx]?.id &&
          item?.avatarUrl === next.groupSpeakerStack?.[idx]?.avatarUrl,
      )) &&
    prev.parentChatLabel === next.parentChatLabel &&
    prev.multiSelectActive === next.multiSelectActive &&
    prev.multiSelected === next.multiSelected &&
    prev.recapCompressDepth === next.recapCompressDepth &&
    prev.submitShortcutMode === next.submitShortcutMode &&
    prev.onSwipe === next.onSwipe &&
    prev.onGenerateSwipe === next.onGenerateSwipe &&
    prev.onContinue === next.onContinue &&
    prev.onDeleteSwipe === next.onDeleteSwipe &&
    prev.onSaveEdit === next.onSaveEdit &&
    prev.onRemoveAttachment === next.onRemoveAttachment &&
    prev.onDelete === next.onDelete &&
    prev.onDuplicate === next.onDuplicate &&
    prev.onMove === next.onMove &&
    prev.canMoveUp === next.canMoveUp &&
    prev.canMoveDown === next.canMoveDown &&
    prev.onManageCheckpoint === next.onManageCheckpoint &&
    prev.onReturnToParentChat === next.onReturnToParentChat &&
    prev.onEnterMultiSelect === next.onEnterMultiSelect &&
    prev.onToggleMultiSelect === next.onToggleMultiSelect &&
    prev.onInspectPortrait === next.onInspectPortrait
  );
}

export const ChatMessageCard = memo(ChatMessageCardInner, areChatMessageCardPropsEqual);

