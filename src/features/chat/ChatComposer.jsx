import { PluginButtons } from '@ui/molecules/PluginButtons/PluginButtons.jsx';
import { nextWebSearchMode, webSearchModePatch } from '@core/tools/webMode.js';
import React, {
  useState,
  useId,
  lazy,
  Suspense,
  useRef,
  useEffect,
  useLayoutEffect,
  useCallback,
  useImperativeHandle,
  useSyncExternalStore,
  forwardRef,
  memo,
} from 'react';
import { flushSync } from 'react-dom';
import { attachComposerTypeToFocus } from './composerTypeToFocus.js';
import { useViewport } from '@core/hooks/useViewport.js';
import { MacroAutocomplete } from '@ui/molecules/MacroAutocomplete/MacroAutocomplete.jsx';
import { useMacroTextControl } from '@ui/molecules/MacroAutocomplete/useMacroTextControl.js';
import {
  subscribeCustomizationRuntime,
  getCustomizationRuntimeSnapshot,
} from '@core/customization/customizationRuntimeStore.js';

import {
  Icon,
  Button,
  Tooltip,
  ScrollIndicator,
  OverlayScrollArea,
  ConnectionModelPicker,
  PersonaPicker,
  AttachmentTray,
  IconToggleGroup,
  Dropdown,
  createAttachmentDraft,
  revokeAttachmentDraft,
} from '@ui/index.js';

const COMPOSER_DRAFT_STORAGE_KEY = 'nexustavern_composer_draft_v1';
const LazyChatGenerationSettings = lazy(() => import('./ChatGenerationSettings.jsx')
  .then((module) => ({ default: module.ChatGenerationSettings })));

const COMPOSER_REASONING_EFFORT_OPTIONS = [
  { value: 'auto', label: 'Auto' },
  { value: 'min', label: 'Min' },
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Med' },
  { value: 'high', label: 'High' },
  { value: 'max', label: 'Max' },
];

function getComposerPrefsSnapshot() {
  const ai = getCustomizationRuntimeSnapshot()?.chatAndAi;
  return `${ai?.enterToSend || 'enter'}|${ai?.restoreUnsavedDraft !== false ? '1' : '0'}`;
}

function loadInitialComposerDraft() {
  try {
    if (getCustomizationRuntimeSnapshot()?.chatAndAi?.restoreUnsavedDraft === false) {
      return '';
    }
    return localStorage.getItem(COMPOSER_DRAFT_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

function hasDraggedFiles(e) {
  return Array.from(e.dataTransfer?.types || []).includes('Files');
}

export const ChatComposer = memo(
  forwardRef(function ChatComposer(
    {
      hasActiveCharacter = true,
      hidePersonaPicker = false,
      placeholderText = '',
      isGenerating = false,
      switchingCharacter = false,
      loadingChat = false,

      characterName = 'Character',
      isMobile = false,
      enterModeOverride: controlledEnterModeOverride,
      onToggleEnterMode,
      emojiOpen = false,
      emojiBtnRef,
      onToggleEmoji,
      onCloseEmoji,
      consoleOpen = false,
      onToggleConsole,
      webSearchMode = 'off',
      toolsEnabled = false,
      toolsDisabled = true,
      toolsBusy = false,
      availableToolCount = 0,
      onToggleTools,
      requestReasoningEnabled = true,
      reasoningHidden = false,
      reasoningEffort = 'auto',
      sendInlineMediaEnabled = true,
      streamingEnabled = true,
      upstreamNonStreaming = false,
      systemPromptEnabled = true,
      presetTogglesDisabled = false,
      onPatchOpenaiData,
      generationSettings = {},
      onPatchGenerationSettings,
      activeModelMeta = null,
      onSendMessage,
      onStopGeneration,
      modelLabel = 'No Model Selected',
      activeModelGroupId = '',
      hubConnections = [],
      decisionConnections,
      activeDecisionConnectionId,
      onSelectDecisionConnection,
      hubCustomFamilies = [],
      activeProviderId = '',
      activeModelId = '',
      activeModelName = '',
      onSelectHubModel,
      onUpdateHubConnection,
      hubAutoSwitchKeys = true,
      hubModelFailover = null,
      onUpdateHubSettings,
      onFetchHubModels,
      onDeleteHubConnection,
      onRevealHubKey,
      onPingHubConnections,
      onFetchHubTelemetry,
      onAddHubCustomFamily,
      onDeleteHubCustomFamily,
      onCreateHubModelGroup,
      onSelectHubModelGroup,
      onUpdateHubModelGroup,
      onDeleteHubModelGroup,
      onClickModelBadge,
      personas = [],
      activePersonaAvatar = '',
      personaName = 'User',
      personaAvatarUrl = null,
      personaChipTransition = null,
      cards = [],
      groups = [],
      activeCharacter = null,
      hasUserMessages = false,
      userMessageCount = 0,
      onSelectPersona,
      onConfirmReplacePersonaInChat,
      onToggleBindPersonaToActiveCard,
      onOpenManagePersonaModal,
      onOpenCreatePersonaModal,
      onDuplicatePersona,
      onDeletePersona,
      onClickPersonaBadge,
    },
    ref,
  ) {
    const { layoutMode, isKeyboardOpen } = useViewport();
    const isCompact = layoutMode === 'compact';
    const [manualKeyboardChipsOpen, setManualKeyboardChipsOpen] = useState(false);
    const [generationSettingsOpen, setGenerationSettingsOpen] = useState(false);
    const generationSettingsId = useId();
    const generationSettingsButtonRef = useRef(null);
    const generationSettingsPanelRef = useRef(null);
    const closeGenerationSettings = useCallback(() => {
      setGenerationSettingsOpen(false);
      generationSettingsButtonRef.current?.focus();
    }, []);
    useEffect(() => {
      if (!generationSettingsOpen) return;
      const handleEscape = (event) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return;
        event.preventDefault();
        event.stopPropagation();
        closeGenerationSettings();
      };
      const handleOutsidePointerDown = (event) => {
        if (generationSettingsPanelRef.current?.contains(event.target)
          || generationSettingsButtonRef.current?.contains(event.target)) return;
        // Preserve the outside target's normal click and focus behavior.
        setGenerationSettingsOpen(false);
      };
      document.addEventListener('keydown', handleEscape, true);
      document.addEventListener('pointerdown', handleOutsidePointerDown, true);
      return () => {
        document.removeEventListener('keydown', handleEscape, true);
        document.removeEventListener('pointerdown', handleOutsidePointerDown, true);
      };
    }, [generationSettingsOpen, closeGenerationSettings]);

    useEffect(() => {
      if (!isKeyboardOpen && manualKeyboardChipsOpen) {
        setManualKeyboardChipsOpen(false);
      }
    }, [isKeyboardOpen, manualKeyboardChipsOpen]);

    const isPersonaSwitchShowing = Boolean(personaChipTransition?.active);
    const chipsCollapsed = Boolean(
      isCompact && isKeyboardOpen && !manualKeyboardChipsOpen && !isPersonaSwitchShowing,
    );

    const [draftMsg, setDraftMsg] = useState(() => loadInitialComposerDraft());
    const [pendingAttachments, setPendingAttachments] = useState([]);
    const [composerDragOver, setComposerDragOver] = useState(false);
    const prefsKey = useSyncExternalStore(
      subscribeCustomizationRuntime,
      getComposerPrefsSnapshot,
      getComposerPrefsSnapshot,
    );
    const [globalEnterMode, restoreDraftFlag] = prefsKey.split('|');
    const [uncontrolledEnterOverride, setUncontrolledEnterOverride] = useState(null);
    const effectiveEnterOverride =
      controlledEnterModeOverride !== undefined
        ? controlledEnterModeOverride
        : uncontrolledEnterOverride;
    const effectiveEnterMode = effectiveEnterOverride || globalEnterMode || 'enter';
    const enterToSend = effectiveEnterMode === 'enter';
    const restoreUnsavedDraft = restoreDraftFlag === '1';

    const draftMsgRef = useRef(draftMsg);
    draftMsgRef.current = draftMsg;

    const pendingAttachmentsRef = useRef(pendingAttachments);
    pendingAttachmentsRef.current = pendingAttachments;

    const textareaRef = useRef(null);
    const attachFileInputRef = useRef(null);
    const composerSelectionRef = useRef(null);
    const composerDragCounterRef = useRef(0);

    useEffect(() => {
      return () => {
        pendingAttachmentsRef.current.forEach((item) => revokeAttachmentDraft(item));
      };
    }, []);

    useLayoutEffect(() => {
      if (!draftMsg && textareaRef.current) {
        textareaRef.current.style.height = 'auto';
      }
    }, [draftMsg]);

    useEffect(() => {
      try {
        if (restoreUnsavedDraft && draftMsg) {
          localStorage.setItem(COMPOSER_DRAFT_STORAGE_KEY, draftMsg);
        } else {
          localStorage.removeItem(COMPOSER_DRAFT_STORAGE_KEY);
        }
      } catch {
        // Ignore storage errors
      }
    }, [draftMsg, restoreUnsavedDraft]);

    useEffect(() => {
      setUncontrolledEnterOverride(null);
    }, [globalEnterMode]);

    const syncTextareaHeight = useCallback(() => {
      const ta = textareaRef.current;
      if (!ta) return;
      ta.style.height = 'auto';
      if (ta.value) {
        ta.style.height = `${Math.min(160, ta.scrollHeight)}px`;
      }
    }, []);

    const changeMacroValue = useCallback((value) => {
      draftMsgRef.current = value;
      setDraftMsg(value);
      window.requestAnimationFrame(syncTextareaHeight);
    }, [syncTextareaHeight]);
    const macroAdapter = useMacroTextControl({
      value: draftMsg, onValueChange: changeMacroValue, inputRef: textareaRef, enabled: hasActiveCharacter,
    });
    const captureMacroSelection = macroAdapter.captureSelection;


    const captureComposerSelection = useCallback(() => {
      const curText = draftMsgRef.current;
      const ta = textareaRef.current;
      if (ta && document.activeElement === ta) {
        const sel = {
          start: ta.selectionStart ?? curText.length,
          end: ta.selectionEnd ?? curText.length,
        };
        composerSelectionRef.current = sel;
        captureMacroSelection();
        return sel;
      }
      if (composerSelectionRef.current) {
        return {
          start: Math.min(composerSelectionRef.current.start, curText.length),
          end: Math.min(composerSelectionRef.current.end, curText.length),
        };
      }
      return { start: curText.length, end: curText.length };
    }, [captureMacroSelection]);

    const handleAddAttachments = useCallback(async (rawFiles) => {
      const list = Array.from(rawFiles || []).filter(Boolean);
      if (list.length === 0) return;
      const created = (await Promise.all(list.map((f) => createAttachmentDraft(f)))).filter(
        Boolean,
      );
      if (created.length === 0) return;
      setPendingAttachments((prev) => [...prev, ...created]);
    }, []);

    const handleRemoveAttachment = useCallback((attId) => {
      setPendingAttachments((prev) => {
        const target = prev.find((x) => x.id === attId);
        if (target) revokeAttachmentDraft(target);
        return prev.filter((x) => x.id !== attId);
      });
    }, []);

    const focusKeyboard = useCallback(() => {
      const ta = textareaRef.current;
      if (!ta) return;
      const curText = draftMsgRef.current;
      const sel = composerSelectionRef.current || {
        start: curText.length,
        end: curText.length,
      };
      const start = Math.min(sel.start, curText.length);
      const end = Math.min(sel.end, curText.length);
      ta.focus();
      ta.setSelectionRange(start, end);
    }, []);

    const insertEmoji = useCallback(
      (emoji) => {
        const curText = draftMsgRef.current;
        const { start, end } = captureComposerSelection();
        const next = `${curText.slice(0, start)}${emoji}${curText.slice(end)}`;
        const cursor = start + emoji.length;
        composerSelectionRef.current = { start: cursor, end: cursor };
        setDraftMsg(next);

        window.requestAnimationFrame(() => {
          syncTextareaHeight();
          const searchActive =
            document.activeElement &&
            document.activeElement.classList?.contains('bb-emoji-picker__search-input');
          if (!isMobile && !searchActive && textareaRef.current) {
            textareaRef.current.focus();
            textareaRef.current.setSelectionRange(cursor, cursor);
          }
        });
      },
      [captureComposerSelection, isMobile, syncTextareaHeight],
    );

    useImperativeHandle(
      ref,
      () => ({
        getDraftText: () => draftMsgRef.current,
        setDraftText: (nextVal = '') => {
          const str = String(nextVal ?? '');
          composerSelectionRef.current = { start: str.length, end: str.length };
          setDraftMsg(str);
          window.requestAnimationFrame(syncTextareaHeight);
        },
        clearDraft: () => {
          setDraftMsg('');
          setPendingAttachments((prev) => {
            prev.forEach((item) => revokeAttachmentDraft(item));
            return [];
          });
        },
        addAttachments: handleAddAttachments,
        insertEmoji,
        focusKeyboard,
        captureSelection: captureComposerSelection,
        blurInput: () => textareaRef.current?.blur(),
      }),
      [
        captureComposerSelection,
        focusKeyboard,
        handleAddAttachments,
        insertEmoji,
        syncTextareaHeight,
      ],
    );

    const recordTextareaChange = macroAdapter.recordChange;
    const commitTextareaChange = useCallback((ta) => {
      recordTextareaChange({ currentTarget: ta });
      const val = ta.value;
      composerSelectionRef.current = {
        start: ta.selectionStart ?? val.length,
        end: ta.selectionEnd ?? val.length,
      };
      draftMsgRef.current = val;
      setDraftMsg(val);
      syncTextareaHeight();
    }, [recordTextareaChange, syncTextareaHeight]);

    const handleTextareaChange = (e) => commitTextareaChange(e.currentTarget);

    useEffect(() => {
      if (!hasActiveCharacter || switchingCharacter || loadingChat) return undefined;
      const textarea = textareaRef.current;
      if (!textarea) return undefined;
      return attachComposerTypeToFocus({
        textarea,
        getSelection: () => composerSelectionRef.current || {
          start: draftMsgRef.current.length,
          end: draftMsgRef.current.length,
        },
        onChange: (element) => {
          const { selectionStart, selectionEnd } = element;
          flushSync(() => commitTextareaChange(element));
          element.setSelectionRange(selectionStart, selectionEnd);
        },
      });
    }, [hasActiveCharacter, switchingCharacter, loadingChat, commitTextareaChange]);

    const handleFileInputChange = (e) => {
      const files = e.target.files;
      if (files && files.length > 0) {
        handleAddAttachments(files);
      }
      e.target.value = '';
    };

    const handleTextareaPaste = (e) => {
      if (!hasActiveCharacter) return;
      const items = e.clipboardData?.items;
      const files = [];
      if (items && items.length > 0) {
        for (let i = 0; i < items.length; i += 1) {
          const item = items[i];
          if (item.kind === 'file') {
            const file = item.getAsFile();
            if (file) files.push(file);
          }
        }
      } else if (e.clipboardData?.files?.length > 0) {
        files.push(...Array.from(e.clipboardData.files));
      }
      if (files.length > 0) {
        const plainText = e.clipboardData?.getData('text/plain') || '';
        if (!plainText) {
          e.preventDefault();
        }
        handleAddAttachments(files);
      }
    };

    const handleComposerDragEnter = (e) => {
      if (!hasActiveCharacter || !hasDraggedFiles(e)) return;
      e.preventDefault();
      composerDragCounterRef.current += 1;
      setComposerDragOver(true);
    };

    const handleComposerDragOver = (e) => {
      if (!hasActiveCharacter || !hasDraggedFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      if (!composerDragOver) setComposerDragOver(true);
    };

    const handleComposerDragLeave = (e) => {
      if (!hasDraggedFiles(e)) return;
      composerDragCounterRef.current = Math.max(0, composerDragCounterRef.current - 1);
      if (composerDragCounterRef.current === 0) {
        setComposerDragOver(false);
      }
    };

    const handleComposerDrop = (e) => {
      composerDragCounterRef.current = 0;
      setComposerDragOver(false);
      if (!hasActiveCharacter) return;
      const dropped = e.dataTransfer?.files;
      if (dropped && dropped.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        handleAddAttachments(dropped);
      }
    };

    const handleToggleEnterToSend = useCallback(() => {
      if (typeof onToggleEnterMode === 'function') {
        onToggleEnterMode();
        return;
      }
      setUncontrolledEnterOverride((prev) => {
        const cur = prev || globalEnterMode || 'enter';
        return cur === 'enter' ? 'ctrl-enter' : 'enter';
      });
    }, [globalEnterMode, onToggleEnterMode]);

    const dispatchSubmit = useCallback(async () => {
      if (!hasActiveCharacter || isGenerating || switchingCharacter || loadingChat) return;
      if (!onSendMessage) return;

      const clean = draftMsgRef.current.trim();
      const attachmentsSnapshot = [...pendingAttachmentsRef.current];

      if (clean) {
        setDraftMsg('');
      }
      if (attachmentsSnapshot.length > 0) {
        setPendingAttachments([]);
      }
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
      }

      try {
        const res = await onSendMessage({
          text: clean,
          attachments: attachmentsSnapshot,
        });
        if (res && res.ok === false && res.restoreDraft) {
          if (clean) setDraftMsg((prev) => prev || clean);
          if (attachmentsSnapshot.length > 0) {
            setPendingAttachments((prev) => [...attachmentsSnapshot, ...prev]);
          }
        }
      } catch {
        if (clean) setDraftMsg((prev) => prev || clean);
        if (attachmentsSnapshot.length > 0) {
          setPendingAttachments((prev) => [...attachmentsSnapshot, ...prev]);
        }
      }
    }, [hasActiveCharacter, isGenerating, switchingCharacter, loadingChat, onSendMessage]);

    const handleTextareaKeyDown = (e) => {
      if (macroAdapter.onKeyDown(e)) return;
      if (e.nativeEvent?.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape' && isGenerating && onStopGeneration) {
        e.preventDefault();
        onStopGeneration();
        return;
      }
      if (e.key === 'Enter') {
        if (effectiveEnterMode === 'button-only') return;
        const shouldSend =
          effectiveEnterMode === 'enter'
            ? !e.shiftKey && !isMobile
            : Boolean(e.ctrlKey || e.metaKey);
        if (shouldSend) {
          e.preventDefault();
          if (isGenerating) return;
          dispatchSubmit();
        }
      }
    };

    const handleFormSubmit = (e) => {
      e.preventDefault();
      // Enter in a settings input must never send a chat message.
      if (generationSettingsPanelRef.current?.contains(document.activeElement)) return;
      if (isGenerating) {
        onStopGeneration?.();
        return;
      }
      dispatchSubmit();
    };

    const handleBottomEdgePointerDown = useCallback(
      (e) => {
        if (consoleOpen) return;
        if (e.button !== undefined && e.button !== 0) return;
        const startY = e.clientY;
        let opened = false;

        const handleMove = (moveEvt) => {
          if (opened) return;
          if (startY - moveEvt.clientY >= 14) {
            opened = true;
            onToggleConsole?.();
            cleanup();
          }
        };

        const cleanup = () => {
          window.removeEventListener('pointermove', handleMove);
          window.removeEventListener('pointerup', cleanup);
          window.removeEventListener('pointercancel', cleanup);
        };

        window.addEventListener('pointermove', handleMove);
        window.addEventListener('pointerup', cleanup);
        window.addEventListener('pointercancel', cleanup);
      },
      [consoleOpen, onToggleConsole],
    );

    return (
      <form
        className={[
          'bb-chat-viewport__composer',
          composerDragOver ? 'is-drag-over' : '',
          chipsCollapsed ? 'is-chips-collapsed' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        onSubmit={handleFormSubmit}
        onDragEnter={handleComposerDragEnter}
        onDragOver={handleComposerDragOver}
        onDragLeave={handleComposerDragLeave}
        onDrop={handleComposerDrop}
      >
        {generationSettingsOpen && (
          <Suspense fallback={null}>
          <section id={generationSettingsId} ref={generationSettingsPanelRef}
            className="bb-chat-viewport__generation-panel" aria-label="Generation settings">
            <div className="bb-chat-viewport__generation-panel-header">
              <Icon name="sliders" size={16} className="bb-chat-viewport__generation-panel-icon" />
              <strong>Samplers</strong>
              <Button type="button" variant="b2" size="sm" borderless icon="close"
                className="bb-chat-viewport__generation-panel-close"
                aria-label="Close generation settings" onClick={closeGenerationSettings} />
            </div>
            <OverlayScrollArea
              className="bb-chat-viewport__generation-panel-scroll"
              viewportClassName="bb-chat-viewport__generation-panel-content"
              variant="compact"
            >
              <LazyChatGenerationSettings settings={generationSettings}
                onPatch={onPatchGenerationSettings} activeModelMeta={activeModelMeta} />
            </OverlayScrollArea>
          </section>
          </Suspense>
        )}
        <input
          ref={attachFileInputRef}
          type="file"
          multiple
          hidden
          aria-hidden="true"
          tabIndex={-1}
          onChange={handleFileInputChange}
        />
        {composerDragOver && (
          <div className="bb-chat-viewport__drop-hint" aria-hidden="true">
            <Icon name="paperclip" size={16} />
            <span>Drop files or images to attach</span>
          </div>
        )}
        <AttachmentTray items={pendingAttachments} onRemove={handleRemoveAttachment} />

        <div className="bb-chat-viewport__composer-row">
          <div className="bb-chat-viewport__input-stage">
            <textarea
              ref={textareaRef}
              {...macroAdapter.macros.editorProps}
              rows={1}
              value={draftMsg}
              disabled={!hasActiveCharacter}
              onChange={handleTextareaChange}
              onPaste={handleTextareaPaste}
              onSelect={captureComposerSelection}
              onKeyUp={captureComposerSelection}
              onMouseUp={captureComposerSelection}
              onFocus={() => {
                macroAdapter.captureSelection();
                if (isMobile && emojiOpen) {
                  onCloseEmoji?.();
                }
              }}
              onKeyDown={handleTextareaKeyDown}
              onBlur={macroAdapter.macros.close}
              onCompositionStart={macroAdapter.macros.onCompositionStart}
              onCompositionEnd={() => { macroAdapter.macros.onCompositionEnd(); macroAdapter.captureSelection(); }}
              placeholder=""
              aria-label={`Write a message to ${characterName}`}
              className="bb-chat-viewport__textarea bb-scrollbar--hidden"
            />
            <MacroAutocomplete controller={macroAdapter.macros} anchorRef={textareaRef} getAnchorRect={macroAdapter.getAnchorRect} />
            <ScrollIndicator
              scrollRef={textareaRef}
              variant="compact"
              watchValue={draftMsg}
            />
            {!draftMsg && (
              <div className="bb-chat-viewport__placeholder" aria-hidden="true">
                <span className="bb-chat-viewport__placeholder-text">
                  {!hasActiveCharacter
                    ? 'Select or create a character card to begin...'
                    : isGenerating
                      ? isCompact
                        ? `${characterName} is responding...`
                        : `${characterName} is responding... (Press Esc or Stop to halt)`
                      : placeholderText
                        ? placeholderText
                        : isCompact
                          ? `Message ${characterName}...`
                          : `Write a message to ${characterName}...`}
                </span>
                {!isGenerating && hasActiveCharacter && !isCompact && (
                  <Tooltip
                    content={
                      enterToSend
                        ? 'Send: Enter • New line: Shift + Enter (click to switch)'
                        : 'Send: Ctrl + Enter • New line: Enter (click to switch)'
                    }
                  >
                    <button
                      type="button"
                      className={`bb-chat-viewport__send-mode-btn ${
                        !enterToSend ? 'is-newline-mode' : ''
                      }`.trim()}
                      aria-label="Toggle Enter to send"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={handleToggleEnterToSend}
                    >
                      {!enterToSend && (
                        <span className="bb-chat-viewport__send-mode-kbd">Ctrl +</span>
                      )}
                      <Icon name="cornerDownLeft" size={13} />
                    </button>
                  </Tooltip>
                )}
              </div>
            )}
          </div>

          <div className="bb-chat-viewport__composer-actions">
            {isCompact && isKeyboardOpen && (
              <Button
                type="button"
                variant="b2"
                size="lg"
                borderless
                active={manualKeyboardChipsOpen}
                icon={manualKeyboardChipsOpen ? 'chevronDown' : 'sliders'}
                title={
                  manualKeyboardChipsOpen
                    ? 'Hide Model & Persona row'
                    : 'Show Model & Persona row'
                }
                aria-label={
                  manualKeyboardChipsOpen
                    ? 'Hide Model and Persona selectors'
                    : 'Show Model and Persona selectors'
                }
                className="bb-chat-viewport__composer-icon-btn"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setManualKeyboardChipsOpen((prev) => !prev)}
              />
            )}
            <Button
              ref={emojiBtnRef}
              type="button"
              variant="b2"
              size="lg"
              borderless
              active={emojiOpen}
              disabled={!hasActiveCharacter}
              icon={isMobile && emojiOpen ? 'keyboard' : 'smile'}
              title={
                isMobile && emojiOpen ? 'Switch back to keyboard' : 'Insert emoji'
              }
              aria-label={
                isMobile && emojiOpen ? 'Switch back to keyboard' : 'Insert emoji'
              }
              className="bb-chat-viewport__composer-icon-btn"
              onMouseDown={(e) => {
                captureComposerSelection();
                if (!isMobile) e.preventDefault();
              }}
              onClick={onToggleEmoji}
            />
            <PluginButtons location="composer.toolbar" />
          </div>
        </div>

        <div className="bb-chat-viewport__composer-chips">
          <div className="bb-chat-viewport__composer-chips-left">
            <Button
              type="button"
              variant="b2"
              borderless
              active={pendingAttachments.length > 0}
              disabled={!hasActiveCharacter}
              icon="plus"
              title="Attach files or images (or paste / drag & drop)"
              aria-label="Attach files or images"
              className="bb-chat-viewport__composer-icon-btn"
              onClick={() => attachFileInputRef.current?.click()}
            />
            <Button ref={generationSettingsButtonRef} type="button" variant="b2" borderless
              icon="sliders" active={generationSettingsOpen}
              aria-label="Generation settings" title="Generation settings"
              aria-expanded={generationSettingsOpen} aria-controls={generationSettingsId}
              className="bb-chat-viewport__composer-icon-btn"
              onClick={() => setGenerationSettingsOpen((open) => !open)} />
            {!chipsCollapsed && (
              <ConnectionModelPicker
                connections={hubConnections}
                showDecisionConnections
                decisionConnections={decisionConnections}
                activeDecisionConnectionId={activeDecisionConnectionId}
                onSelectDecisionConnection={onSelectDecisionConnection}
                customFamilies={hubCustomFamilies}
                activeConnectionId={activeProviderId}
                activeModelId={activeModelId}
                activeModelGroupId={activeModelGroupId}
                activeModelName={activeModelName || modelLabel}
                placement="top"
                onSelectConnection={onSelectHubModel}
                onUpdateConnection={onUpdateHubConnection}
                autoSwitchKeys={hubAutoSwitchKeys}
                modelFailover={hubModelFailover}
                onUpdateSettings={onUpdateHubSettings}
                onFetchConnectionModels={onFetchHubModels}
                onDeleteConnection={onDeleteHubConnection}
                onRevealConnectionKey={onRevealHubKey}
                onPingConnections={onPingHubConnections}
                onFetchTelemetry={onFetchHubTelemetry}
                onAddCustomFamily={onAddHubCustomFamily}
                onDeleteCustomFamily={onDeleteHubCustomFamily}
                onCreateModelGroup={onCreateHubModelGroup}
                onSelectModelGroup={onSelectHubModelGroup}
                onUpdateModelGroup={onUpdateHubModelGroup}
                onDeleteModelGroup={onDeleteHubModelGroup}
                onOpenAddConnection={onClickModelBadge}
              />
            )}

            {!chipsCollapsed && (
              <IconToggleGroup
                variant="ghost"
                collapsible
                defaultExpanded={false}
                storageKey="bb_composer_toggles_expanded_v1"
                expandTooltip="Show generation toggles"
                collapseTooltip="Hide generation toggles"
                ariaLabel="Generation toggles"
                items={[
                  {
                    id: 'web-search',
                    icon: webSearchMode === 'custom' ? 'link' : 'globe',
                    label: `Web: ${webSearchMode === 'custom' ? (toolsEnabled ? 'Web Fetch' : 'Web Fetch (Tools Off)') : webSearchMode === 'native' ? 'Native' : 'Off'}`,
                    active: webSearchMode === 'native' || (webSearchMode === 'custom' && toolsEnabled),
                    disabled: presetTogglesDisabled,
                    tooltip: `Web: ${webSearchMode === 'custom' ? (toolsEnabled ? 'Web Fetch — read known public URLs, no search or saved notes' : 'Web Fetch paused — turn Tools on to read URLs; selected mode is preserved') : webSearchMode === 'native' ? 'Native — provider-hosted search, independent of Tools' : 'Off'}. Click to cycle Off → Native → Web Fetch. Function-calling support depends on the model and route.`,
                    onToggle: () => onPatchOpenaiData?.(webSearchModePatch(nextWebSearchMode(webSearchMode))),
                  },
                  {
                    id: 'tools',
                    icon: 'wrench',
                    label: 'Tools',
                    active: toolsEnabled,
                    disabled: toolsDisabled,
                    busy: toolsBusy,
                    tooltip: `Tools: ${toolsEnabled ? 'On' : 'Off'} — permission for application tools and Web Fetch; Native web search is independent. ${availableToolCount ? 'ComfyUI workflow ready; server checks it again before generation.' : 'No ready ComfyUI tools. Web Fetch only needs Tools On and Web Fetch mode.'} Function-calling compatibility for the selected model and route is not verified.`,
                    onToggle: onToggleTools,
                  },
                  {
                    id: 'inline-media',
                    icon: 'image',
                    label: 'Send Inline Media',
                    active: sendInlineMediaEnabled,
                    disabled: presetTogglesDisabled,
                    tooltip: `Send Inline Media: ${sendInlineMediaEnabled ? 'On' : 'Off'} — attach chat images in prompts`,
                    onToggle: (next) =>
                      onPatchOpenaiData?.({
                        media_inlining: next,
                        image_inlining: next,
                      }),
                  },
                  {
                    id: 'streaming',
                    icon: !streamingEnabled && upstreamNonStreaming ? 'boltOff' : 'bolt',
                    label: 'Streaming',
                    active: streamingEnabled,
                    disabled: presetTogglesDisabled,
                    tooltip: streamingEnabled
                      ? 'Streaming: On — stream tokens incrementally (click for Off • SSE)'
                      : upstreamNonStreaming
                        ? 'Streaming: Off (No SSE) — true non-streaming upstream request (click for On)'
                        : 'Streaming: Off (SSE) — buffer upstream stream on server & show final reply (click for Off • No SSE)',
                    onToggle: () => {
                      if (streamingEnabled) {
                        onPatchOpenaiData?.({
                          stream_openai: false,
                          upstream_non_streaming: false,
                        });
                      } else if (!upstreamNonStreaming) {
                        onPatchOpenaiData?.({
                          stream_openai: false,
                          upstream_non_streaming: true,
                        });
                      } else {
                        onPatchOpenaiData?.({
                          stream_openai: true,
                          upstream_non_streaming: false,
                        });
                      }
                    },
                  },
                  {
                    id: 'system-prompt',
                    icon: 'terminal',
                    label: 'Use System Prompt',
                    active: systemPromptEnabled,
                    disabled: presetTogglesDisabled,
                    tooltip: `Use System Prompt: ${systemPromptEnabled ? 'On' : 'Off'} — send leading system instructions in native system role`,
                    onToggle: (next) =>
                      onPatchOpenaiData?.({
                        use_sysprompt: next,
                        claude_use_sysprompt: next,
                        use_makersuite_sysprompt: next,
                      }),
                  },
                  {
                    id: 'request-reasoning',
                    icon: !requestReasoningEnabled ? 'lightbulbOff' : 'lightbulb',
                    label: 'Reasoning Mode',
                    active: requestReasoningEnabled && !reasoningHidden,
                    tone: requestReasoningEnabled && reasoningHidden ? 'warning' : '',
                    disabled: presetTogglesDisabled,
                    tooltip: !requestReasoningEnabled
                      ? 'Reasoning: Off (Disabled) — thinking disabled (click for On • Show Thoughts)'
                      : reasoningHidden
                        ? 'Reasoning: On (Hide Thoughts) — model thinks at selected effort, thoughts hidden (click for Off • Disable Thinking)'
                        : 'Reasoning: On (Show Thoughts) — model thinks & thoughts are shown (click for On • Hide Thoughts)',
                    onToggle: () => {
                      if (requestReasoningEnabled && !reasoningHidden) {
                        onPatchOpenaiData?.({
                          show_thoughts: true,
                          reasoning_hidden: true,
                        });
                      } else if (requestReasoningEnabled && reasoningHidden) {
                        onPatchOpenaiData?.({
                          show_thoughts: false,
                          reasoning_hidden: false,
                        });
                      } else {
                        onPatchOpenaiData?.({
                          show_thoughts: true,
                          reasoning_hidden: false,
                        });
                      }
                    },
                  },
                ]}
                trailingSlot={
                  <Tooltip
                    content={
                      requestReasoningEnabled
                        ? `Reasoning Effort: ${reasoningEffort.toUpperCase()} (${
                            reasoningHidden ? 'On • Hide Thoughts' : 'On • Show Thoughts'
                          })`
                        : 'Reasoning Effort (currently Off — select an effort to enable thinking)'
                    }
                  >
                    <div
                      className={`bb-composer-effort-picker ${
                        !requestReasoningEnabled ? 'is-reasoning-off' : ''
                      }`.trim()}
                    >
                      <Dropdown
                        options={COMPOSER_REASONING_EFFORT_OPTIONS}
                        value={
                          COMPOSER_REASONING_EFFORT_OPTIONS.some(
                            (o) => o.value === reasoningEffort,
                          )
                            ? reasoningEffort
                            : 'auto'
                        }
                        searchable={false}
                        allowStars={false}
                        disabled={presetTogglesDisabled}
                        className="bb-composer-effort-dropdown"
                        onChange={(val) =>
                          onPatchOpenaiData?.({
                            reasoning_effort: val,
                            openai_reasoning_effort: val,
                            ...(!requestReasoningEnabled ? { show_thoughts: true } : {}),
                          })
                        }
                      />
                    </div>
                  </Tooltip>
                }
              />
            )}
          </div>

          <div className="bb-chat-viewport__composer-chips-right">
            {!chipsCollapsed && !hidePersonaPicker && (
              <PersonaPicker
                personas={personas}
                activePersonaAvatar={activePersonaAvatar}
                personaName={personaName}
                personaAvatarUrl={personaAvatarUrl}
                switchTransition={personaChipTransition}
                cards={cards}
                groups={groups}
                activeCharacter={activeCharacter}
                hasUserMessages={hasUserMessages}
                userMessageCount={userMessageCount}
                disabled={isGenerating}
                onSelectPersona={onSelectPersona}
                onConfirmReplacePersonaInChat={onConfirmReplacePersonaInChat}
                onToggleBindActiveCharacter={onToggleBindPersonaToActiveCard}
                onOpenManageModal={onOpenManagePersonaModal || onClickPersonaBadge}
                onOpenCreateModal={onOpenCreatePersonaModal || onClickPersonaBadge}
                onDuplicatePersona={onDuplicatePersona}
                onDeletePersona={onDeletePersona}
              />
            )}
            {isGenerating ? (
              <Button
                key="composer-stop"
                type="button"
                variant="b2"
                size="lg"
                borderless
                icon="stop"
                className="bb-chat-viewport__stop-btn"
                title="Stop generation (Esc)"
                aria-label="Stop generation"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onStopGeneration?.();
                }}
              />
            ) : (
              <Button
                key="composer-send"
                type="submit"
                variant="b2"
                size="lg"
                borderless
                disabled={!hasActiveCharacter}
                icon="send"
                className={draftMsg.trim() ? 'bb-chat-viewport__send-btn is-ready' : 'bb-chat-viewport__send-btn'}
                title={
                  draftMsg.trim() || pendingAttachments.length > 0
                    ? 'Send message (Enter)'
                    : `Generate ${characterName}'s reply`
                }
                aria-label="Send message"
              />
            )}
          </div>
        </div>

        {!consoleOpen && (
          <Tooltip content="Drag up or double-click bottom edge to open console">
            <div
              role="separator"
              aria-orientation="horizontal"
              aria-label="Pull up or double-click bottom edge to open live console"
              className="bb-chat-viewport__composer-edge"
              onDoubleClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onToggleConsole?.();
              }}
              onPointerDown={handleBottomEdgePointerDown}
            >
              <span className="bb-chat-viewport__composer-edge-bar" aria-hidden="true" />
            </div>
          </Tooltip>
        )}
      </form>
    );
  }),
);

