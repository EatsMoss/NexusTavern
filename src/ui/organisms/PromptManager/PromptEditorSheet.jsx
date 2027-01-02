import React, {
  useState,
  useId,
  useEffect,
  useMemo,
  useRef,
  useCallback,
  forwardRef,
  useImperativeHandle,
} from 'react';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { OverlayScrollArea } from '../../atoms/OverlayScrollArea/OverlayScrollArea.jsx';
import { Badge } from '../../atoms/Badge/Badge.jsx';
import { TokenCountChip } from '../../molecules/TokenCountChip/TokenCountChip.jsx';
import { Button } from '../../atoms/Button/Button.jsx';
import { Tooltip } from '../../atoms/Tooltip/Tooltip.jsx';
import { Input } from '../../atoms/Input/Input.jsx';
import { Dropdown } from '../../molecules/Dropdown/Dropdown.jsx';
import { EmojiPicker } from '../../molecules/EmojiPicker/EmojiPicker.jsx';
import { EmptyState } from '../../molecules/EmptyState/EmptyState.jsx';
import { SettingsGroup, SettingsCard } from '../../molecules/SettingsCard/SettingsCard.jsx';
import { PromptModelScopePicker } from '../../molecules/PromptModelScopePicker/PromptModelScopePicker.jsx';
import { InlineEditableTitle } from '../../molecules/InlineEditableTitle/InlineEditableTitle.jsx';
import { UnsavedChangesBar } from '../../molecules/UnsavedChangesBar/UnsavedChangesBar.jsx';
import { MarkdownEditor } from '../MarkdownEditor/MarkdownEditor.jsx';
import { useViewport } from '@core/hooks/useViewport.js';
import { normalizePromptModelFilter } from '@core/presets/promptModelFilter.js';
import { USER_MESSAGE_PROMPT_ID } from '@core/presets/userMessageTemplate.js';
import {
  ASSISTANT_PREFILL_PROMPT_ID,
  sanitizeXmlTagName,
  estimatePromptTokens,
  normalizePromptNameAndEmoji,
} from '@core/presets/promptGroupsModel.js';
import './PromptManager.css';
import './PromptEditorSheet.css';

const GENERATION_TRIGGERS = [
  { id: 'normal', label: 'Normal' },
  { id: 'continue', label: 'Continue' },
  { id: 'impersonate', label: 'Impersonate' },
  { id: 'swipe', label: 'Swipe' },
  { id: 'quiet', label: 'Quiet' },
];

const INHERITED_DELIVERY_HINT = 'Role & Position are inherited from the parent XML Group.';

function InheritedControl({ inherited, children }) {
  return (
    <Tooltip content={INHERITED_DELIVERY_HINT} disabled={!inherited} delayMs={0}>
      <div className="bb-pm-sheet__inherited-control" tabIndex={inherited ? 0 : undefined}>
        {children}
      </div>
    </Tooltip>
  );
}

function buildNormalizedDraft(mode, target) {
  if (!target) return null;

  if (mode === 'group') {
    const normG = normalizePromptNameAndEmoji(
      target.xmlTag && target.xmlTag !== 'prompt_group'
        ? target.xmlTag
        : target.groupName || target.xmlTag || 'prompt_group',
      target.bb_icon || '',
    );
    const cleanTag = sanitizeXmlTagName(normG.name || target.xmlTag || 'prompt_group');
    return {
      groupId: target.groupId,
      groupName: cleanTag,
      xmlTag: cleanTag,
      role: target.role || 'system',
      injection_position: Number(target.injection_position ?? 0),
      injection_depth: Math.max(0, Number(target.injection_depth ?? 4) || 0),
      injection_order: Number(target.injection_order ?? 100),
      preamble: target.preamble ?? '',
      postamble: target.postamble ?? '',
      bb_icon: normG.bb_icon || '',
      bb_model_filter: normalizePromptModelFilter(target.bb_model_filter),
    };
  }

  const normP = normalizePromptNameAndEmoji(target.name || '', target.bb_icon || '');
  const sortedTriggers = Array.isArray(target.injection_trigger)
    ? [...target.injection_trigger]
    : [];

  return {
    ...target,
    name: normP.name,
    role: target.role || 'system',
    content: target.content ?? '',
    injection_position: Number(target.injection_position ?? 0),
    injection_depth: Math.max(0, Number(target.injection_depth ?? 4) || 0),
    injection_order: Number(target.injection_order ?? 100),
    forbid_overrides: Boolean(target.forbid_overrides ?? false),
    injection_trigger: sortedTriggers,
    bb_icon: normP.bb_icon || '',
    bb_model_filter: normalizePromptModelFilter(target.bb_model_filter),
  };
}

function serializePromptDraftSnapshot(mode, draft) {
  if (!draft) return '';
  if (mode === 'group') {
    const normG = normalizePromptNameAndEmoji(
      draft.xmlTag || draft.groupName,
      draft.bb_icon,
    );
    const cleanTag = sanitizeXmlTagName(normG.name || draft.xmlTag || draft.groupName);
    return JSON.stringify({
      mode: 'group',
      groupId: draft.groupId || '',
      groupName: cleanTag,
      xmlTag: cleanTag,
      role: draft.role || 'system',
      injection_position: Number(draft.injection_position ?? 0),
      injection_depth: Math.max(0, Number(draft.injection_depth ?? 4) || 0),
      injection_order: Number(draft.injection_order ?? 100),
      preamble: String(draft.preamble ?? ''),
      postamble: String(draft.postamble ?? ''),
      bb_icon: normG.bb_icon || '',
      bb_model_filter: normalizePromptModelFilter(draft.bb_model_filter),
    });
  }

  const normP = normalizePromptNameAndEmoji(draft.name, draft.bb_icon);
  const triggers = Array.isArray(draft.injection_trigger)
    ? [...draft.injection_trigger].sort()
    : [];

  return JSON.stringify({
    mode: 'prompt',
    identifier: draft.identifier || '',
    name: normP.name.trim() || draft.identifier || '',
    role: draft.role || 'system',
    content: String(draft.content ?? ''),
    ...(draft.identifier === USER_MESSAGE_PROMPT_ID ? {
      prefix: String(draft.prefix ?? ''),
      postfix: String(draft.postfix ?? ''),
    } : {}),
    injection_position: Number(draft.injection_position ?? 0),
    injection_depth: Math.max(0, Number(draft.injection_depth ?? 4) || 0),
    injection_order: Number(draft.injection_order ?? 100),
    forbid_overrides: Boolean(draft.forbid_overrides ?? false),
    injection_trigger: triggers,
    bb_icon: normP.bb_icon || '',
    bb_model_filter: normalizePromptModelFilter(draft.bb_model_filter),
  });
}

/**
 * PromptEditorSheet — Full-height M3 Sheet organism for editing a prompt block
 * or an XML prompt group in a desktop dialog or mobile full-screen workspace.
 */
export const PromptEditorSheet = forwardRef(function PromptEditorSheet(
  {
    mode = 'prompt', // 'prompt' | 'group'
    target = null,
    isInherited = false,
    activeModelMeta = null,
    connections = [],
    customFamilies = [],
    onClose,
    onSavePrompt,
    onSaveGroup,
    onDirtyChange,
    className = '',
  },
  ref,
) {
  const { isMobile } = useViewport();
  const [optionsCollapsed, setOptionsCollapsed] = useState(false);
  const optionsId = useId();
  const [draft, setDraft] = useState(() => buildNormalizedDraft(mode, target));
  const [baselineSnapshot, setBaselineSnapshot] = useState(() =>
    serializePromptDraftSnapshot(mode, buildNormalizedDraft(mode, target)),
  );
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  const emojiTriggerRef = useRef(null);

  const targetIdentityKey =
    mode === 'group'
      ? `group:${target?.groupId || ''}`
      : `prompt:${target?.identifier || ''}`;
  const prevIdentityRef = useRef(targetIdentityKey);

  const currentSnapshot = useMemo(
    () => serializePromptDraftSnapshot(mode, draft),
    [mode, draft],
  );
  const draftCleanRef = useRef(true);
  draftCleanRef.current = !draft || currentSnapshot === baselineSnapshot;

  useEffect(() => {
    if (!target) {
      setDraft(null);
      setBaselineSnapshot('');
      prevIdentityRef.current = '';
      return;
    }

    const normalized = buildNormalizedDraft(mode, target);
    const nextSnap = serializePromptDraftSnapshot(mode, normalized);

    if (prevIdentityRef.current !== targetIdentityKey) {
      prevIdentityRef.current = targetIdentityKey;
      setEmojiPickerOpen(false);
      setDraft(normalized);
      setBaselineSnapshot(nextSnap);
      return;
    }

    if (nextSnap === baselineSnapshot) {
      return;
    }

    if (draftCleanRef.current) {
      setDraft(normalized);
      setBaselineSnapshot(nextSnap);
    }
  }, [mode, target, targetIdentityKey, baselineSnapshot]);

  const isDirty = Boolean(
    draft && baselineSnapshot && currentSnapshot && currentSnapshot !== baselineSnapshot,
  );

  const handleApply = useCallback(() => {
    if (!draft) return null;
    if (mode === 'group') {
      const normG = normalizePromptNameAndEmoji(
        draft.xmlTag || draft.groupName,
        draft.bb_icon,
      );
      const cleanTag = sanitizeXmlTagName(normG.name || draft.xmlTag || draft.groupName);
      const savedGroup = {
        ...draft,
        xmlTag: cleanTag,
        groupName: cleanTag,
        bb_icon: normG.bb_icon || '',
      };
      setDraft(savedGroup);
      setBaselineSnapshot(serializePromptDraftSnapshot('group', savedGroup));
      onSaveGroup?.(savedGroup);
      return { mode: 'group', value: savedGroup };
    }
    const normP = normalizePromptNameAndEmoji(draft.name, draft.bb_icon);
    const savedPrompt = {
      ...draft,
      name: normP.name.trim() || draft.identifier,
      bb_icon: normP.bb_icon || '',
    };
    setDraft(savedPrompt);
    setBaselineSnapshot(serializePromptDraftSnapshot('prompt', savedPrompt));
    onSavePrompt?.(savedPrompt);
    return { mode: 'prompt', value: savedPrompt };
  }, [draft, mode, onSaveGroup, onSavePrompt]);

  const handleDiscard = useCallback(
    (explicitTarget) => {
      const resolvedTarget = explicitTarget !== undefined ? explicitTarget : target;
      if (!resolvedTarget) return;
      const restored = buildNormalizedDraft(mode, resolvedTarget);
      setDraft(restored);
      setBaselineSnapshot(serializePromptDraftSnapshot(mode, restored));
    },
    [mode, target],
  );

  useEffect(() => {
    const label = draft
      ? mode === 'group'
        ? `<${sanitizeXmlTagName(draft.xmlTag || draft.groupName || 'prompt_group')}>`
        : String(draft.name || draft.identifier || 'Prompt').trim()
      : '';
    onDirtyChange?.({
      isDirty,
      canSave: Boolean(draft),
      cannotSaveReason: '',
      itemName: label,
      subtitle: mode === 'group' ? 'XML Prompt Group' : 'Prompt Editor',
    });
  }, [isDirty, draft, mode, onDirtyChange]);

  useImperativeHandle(
    ref,
    () => ({
      isDirty,
      canSave: Boolean(draft),
      save: async () => {
        if (!draft) return false;
        return handleApply() || true;
      },
      discard: (explicitTarget) => {
        handleDiscard(explicitTarget);
      },
    }),
    [isDirty, draft, handleApply, handleDiscard],
  );

  useEffect(() => {
    if (!draft) return undefined;
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && (e.code === 'KeyS' || e.key?.toLowerCase() === 's')) {
        e.preventDefault();
        if (isDirty) {
          e.stopPropagation();
          handleApply();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [draft, isDirty, handleApply]);

  if (!target || !draft) {
    return (
      <EmptyState
        icon="edit"
        title="No Prompt Selected"
        description="Click any prompt or XML group in Prompt Manager to inspect and edit it here."
      />
    );
  }

  const isMarker = mode === 'prompt' && Boolean(draft.marker);
  const isUserMessage = mode === 'prompt' && draft.identifier === USER_MESSAGE_PROMPT_ID;
  const isAssistantPrefill =
    mode === 'prompt' &&
    Boolean(draft.isAssistantPrefill || draft.identifier === ASSISTANT_PREFILL_PROMPT_ID);
  const isExtensionInject = mode === 'prompt' && Boolean(draft.isExtensionInject);
  const canResetName =
    mode === 'prompt' &&
    !isAssistantPrefill &&
    !isExtensionInject &&
    Boolean(draft.defaultName) &&
    draft.name !== draft.defaultName;
  const canResetExtensionContent =
    isExtensionInject &&
    typeof draft.defaultContent === 'string' &&
    draft.content !== draft.defaultContent;

  const handleTitleChange = (rawTitle) => {
    setDraft((prev) => {
      const norm = normalizePromptNameAndEmoji(rawTitle, prev.bb_icon);
      if (mode === 'group') {
        const cleanTag = sanitizeXmlTagName(norm.name);
        return {
          ...prev,
          groupName: cleanTag,
          xmlTag: cleanTag,
          bb_icon: norm.bb_icon,
        };
      }
      return {
        ...prev,
        name: norm.name,
        bb_icon: norm.bb_icon,
      };
    });
  };

  const tokenCount = mode === 'prompt' && !isMarker ? estimatePromptTokens(draft) : 0;
  const cleanXmlTag = mode === 'group' ? sanitizeXmlTagName(draft.xmlTag || draft.groupName) : '';
  const roleLabel =
    String(draft.role || 'system').charAt(0).toUpperCase() +
    String(draft.role || 'system').slice(1);
  const isDepthInjection = Number(draft.injection_position) === 1;

  return (
    <div
      className={[
        'bb-pm-sheet',
        !isMobile && optionsCollapsed ? 'has-collapsed-options' : '',
        isDirty ? 'has-dirty-bar' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {/* 1. M3 HEADER */}
      <header className="bb-pm-sheet__header">
        {isMobile && onClose && (
          <Button
            variant="b2"
            size="sm"
            icon="arrowLeft"
            title="Back"
            aria-label="Back"
            className="bb-pm-sheet__mobile-back"
            onClick={onClose}
          />
        )}
        <div className="bb-pm-sheet__icon-slot">
          {isUserMessage ? (
            <Tooltip content="Last user message formatting">
              <span className="bb-pm-sheet__emoji-btn bb-pm-sheet__emoji-btn--static">
                <Icon name="user" size={20} />
              </span>
            </Tooltip>
          ) : isAssistantPrefill ? (
            <Tooltip content="Pinned Assistant Prefill">
              <span className="bb-pm-sheet__emoji-btn bb-pm-sheet__emoji-btn--static">
                <Icon name="editNote" size={20} />
              </span>
            </Tooltip>
          ) : isExtensionInject ? (
            <Tooltip content={`${draft.extensionName || 'Extension'} Prompt`}>
              <span className="bb-pm-sheet__emoji-btn bb-pm-sheet__emoji-btn--static">
                <Icon name={draft.extensionIcon || 'scissors'} size={20} />
              </span>
            </Tooltip>
          ) : (
            <>
              <Tooltip content="Choose emoji icon" disabled={emojiPickerOpen}>
                <button
                  ref={emojiTriggerRef}
                  type="button"
                  className="bb-pm-sheet__emoji-btn"
                  aria-label="Choose emoji icon"
                  onClick={() => {
                    if (!emojiPickerOpen && typeof document !== 'undefined') {
                      document.activeElement?.blur?.();
                    }
                    setEmojiPickerOpen((v) => !v);
                  }}
                >
                  {draft.bb_icon ? (
                    <span className="bb-pm-sheet__emoji-glyph">{draft.bb_icon}</span>
                  ) : (
                    <Icon
                      name={mode === 'group' ? 'folder' : isMarker ? 'pin' : 'smile'}
                      size={20}
                    />
                  )}
                </button>
              </Tooltip>
              <EmojiPicker
                open={emojiPickerOpen}
                onOpenChange={setEmojiPickerOpen}
                anchorRef={emojiTriggerRef}
                placement="bottom-start"
                selectedEmoji={draft.bb_icon || ''}
                allowClear={Boolean(draft.bb_icon)}
                closeOnSelect
                onClear={() => setDraft((prev) => ({ ...prev, bb_icon: '' }))}
                onSelect={(em) => setDraft((prev) => ({ ...prev, bb_icon: em }))}
              />
            </>
          )}
        </div>

        <div className="bb-pm-sheet__head-main">
          {isUserMessage || isAssistantPrefill || isExtensionInject ? (
            <div className="bb-pm-sheet__static-title-row">
              <span className="bb-pm-sheet__static-title">
                {isAssistantPrefill ? 'Assistant Prefill' : draft.name}
              </span>
              <div className="bb-pm-sheet__head-actions">
                {canResetExtensionContent && (
                  <Button
                    variant="b2"
                    size="sm"
                    icon="refresh"
                    title="Restore default extension prompt text"
                    onClick={() =>
                      setDraft((prev) => ({ ...prev, content: prev.defaultContent }))
                    }
                  >
                    Reset
                  </Button>
                )}
                {isMobile && isDirty && (
                  <Button
                    variant="b1"
                    size="sm"
                    emphasis="filled"
                    icon="check"
                    title="Apply prompt changes"
                    onClick={handleApply}
                  >
                    Save
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <InlineEditableTitle
              value={mode === 'group' ? cleanXmlTag : draft.name || ''}
              formatDisplay={mode === 'group' ? (val) => `<${val}>` : null}
              onChange={handleTitleChange}
              placeholder={mode === 'group' ? 'prompt_group' : 'Unnamed Prompt'}
              size="lg"
              className={mode === 'group' ? 'bb-pm-sheet__group-title' : ''}
              editTooltip={
                mode === 'group'
                  ? 'Click to rename XML group tag (auto-converted to lowercase)'
                  : 'Click to rename prompt'
              }
              trailing={
                <div className="bb-pm-sheet__head-actions">
                  {canResetName && (
                    <Button
                      variant="b2"
                      size="sm"
                      icon="refresh"
                      title={`Restore default name: "${draft.defaultName}"`}
                      onClick={() =>
                        setDraft((prev) => ({ ...prev, name: prev.defaultName }))
                      }
                    >
                      Reset
                    </Button>
                  )}
                  {isMobile && isDirty && (
                    <Button
                      variant="b1"
                      size="sm"
                      emphasis="filled"
                      icon="check"
                      title="Apply prompt changes"
                      onClick={handleApply}
                    >
                      Save
                    </Button>
                  )}
                </div>
              }
            />
          )}

          <div className="bb-pm-sheet__telemetry">
            {isUserMessage ? (
              <>
                <Badge variant="tonal" size="xs">User</Badge>
                <span className="bb-pm-sheet__telemetry-item">
                  Wraps the last user message in place, including Continue. Supports Liquid templates.
                </span>
              </>
            ) : mode === 'group' ? (
              <>
                <Badge variant="tonal" size="xs">
                  XML Group
                </Badge>
                <span className="bb-pm-sheet__telemetry-dot">·</span>
                <span className="bb-pm-sheet__telemetry-item">
                  Role <strong>{roleLabel}</strong>
                </span>
                <span className="bb-pm-sheet__telemetry-dot">·</span>
                <span className="bb-pm-sheet__telemetry-item">
                  {isDepthInjection ? (
                    <>
                      In-Chat <strong>@D{draft.injection_depth ?? 4}</strong>
                    </>
                  ) : (
                    <span>Propagates Role &amp; Position to children</span>
                  )}
                </span>
              </>
            ) : isMarker ? (
              <>
                <Badge variant="tonal" size="xs">
                  System Marker
                </Badge>
                <span className="bb-pm-sheet__telemetry-dot">·</span>
                <Badge variant="outlined" size="xs" mono>
                  ID: {draft.identifier}
                </Badge>
              </>
            ) : isAssistantPrefill ? (
              <>
                <TokenCountChip tokens={tokenCount} prefix="~" label="Estimated prefill tokens" />
                <span className="bb-pm-sheet__telemetry-dot">·</span>
                <Badge variant="tonal" size="xs">
                  Assistant
                </Badge>
                <Badge variant="neutral" size="xs">
                  Pinned at End
                </Badge>
              </>
            ) : isExtensionInject ? (
              <>
                <TokenCountChip tokens={tokenCount} prefix="~" label="Estimated extension prompt tokens" />
                <span className="bb-pm-sheet__telemetry-dot">·</span>
                <Badge variant="tonal" size="xs">
                  {draft.extensionName || 'Extension'}
                </Badge>
                <Badge variant="tonal" size="xs">
                  {roleLabel}
                </Badge>
                <Badge variant="neutral" size="xs">
                  {isDepthInjection
                    ? `@D${draft.injection_depth ?? 0}`
                    : draft.extensionVariant === 'closing'
                      ? 'Last Prompt'
                      : 'Start of Chat'}
                </Badge>
              </>
            ) : (
              <>
                <TokenCountChip tokens={tokenCount} prefix="~" label="Estimated prompt tokens" />
                <span className="bb-pm-sheet__telemetry-dot">·</span>
                <Badge variant="tonal" size="xs">
                  {roleLabel}
                </Badge>
                <Badge variant="neutral" size="xs">
                  {isDepthInjection ? `@D${draft.injection_depth ?? 4}` : 'Relative'}
                </Badge>
                <Badge
                  variant="outlined"
                  size="xs"
                  mono
                  title={`Identifier: ${draft.identifier}`}
                  className="bb-pm-sheet__id-badge"
                >
                  {draft.identifier}
                </Badge>
              </>
            )}
          </div>
        </div>
        {!isMobile && (
          <div className="bb-pm-sheet__header-controls">
          <Button
            variant="b2"
            size="sm"
            icon="sliders"
            className="bb-pm-sheet__options-toggle"
            aria-expanded={!optionsCollapsed}
            aria-controls={optionsId}
            onClick={() => setOptionsCollapsed((collapsed) => !collapsed)}
          >
            {optionsCollapsed ? 'Show Options' : 'Hide Options'}
          </Button>
          {onClose && (
            <Button
              variant="b2"
              size="sm"
              icon="close"
              aria-label="Close prompt editor"
              title="Close prompt editor"
              onClick={onClose}
            />
          )}
          </div>
        )}
      </header>

      <OverlayScrollArea
        className="bb-pm-sheet__sidebar"
        viewportClassName="bb-pm-sheet__sidebar-content"
        disabled={isMobile || optionsCollapsed}
        id={optionsId}
        inert={!isMobile && optionsCollapsed ? true : undefined}
        aria-hidden={!isMobile && optionsCollapsed ? true : undefined}
      >

      {/* 2. PROMPT OPTIONS */}
      {!isMarker && !isAssistantPrefill && !isUserMessage && (
        <section
          className={`bb-pm-sheet__settings ${isInherited ? 'is-inherited' : ''}`}
          aria-label="Prompt delivery settings"
        >
          <SettingsGroup title="Delivery" icon="send" spacing="compact">
            <SettingsCard title="Role">
            <InheritedControl inherited={isInherited}>
            <Dropdown
              placeholder="Select role"
              disabled={isInherited}
              searchable={false}
              allowStars={false}
              value={draft.role || 'system'}
              onChange={(val) =>
                !isInherited && setDraft((prev) => ({ ...prev, role: val }))
              }
              options={
                isExtensionInject
                  ? [
                      { value: 'system', label: 'System' },
                      { value: 'user', label: 'User' },
                    ]
                  : [
                      { value: 'system', label: 'System' },
                      { value: 'user', label: 'User' },
                      { value: 'assistant', label: 'Assistant' },
                    ]
              }
            />
            </InheritedControl>
            </SettingsCard>

            <SettingsCard title="Position">
            <InheritedControl inherited={isInherited}>
            <Dropdown
              placeholder="Select position"
              disabled={isInherited}
              searchable={false}
              allowStars={false}
              value={
                isExtensionInject && draft.identifier === '__nexus_ext_auto_title_instruction__'
                  ? (Number(draft.injection_position) === 1
                      ? 'depth'
                      : draft.extensionPosition === 'after_all'
                        ? 'after_all'
                        : 'before_history')
                  : String(draft.injection_position ?? 0)
              }
              onChange={(val) => {
                if (isInherited) return;
                if (isExtensionInject && draft.identifier === '__nexus_ext_auto_title_instruction__') {
                  setDraft((prev) => ({
                    ...prev,
                    extensionPosition: val,
                    extensionVariant: val === 'after_all' ? 'closing' : 'opening',
                    injection_position: val === 'depth' ? 1 : 0,
                  }));
                  return;
                }
                setDraft((prev) => ({ ...prev, injection_position: Number(val) }));
              }}
              options={
                isExtensionInject && draft.identifier === '__nexus_ext_auto_title_instruction__'
                  ? [
                      { value: 'before_history', label: 'Start of Chat (Alongside Recap)' },
                      { value: 'depth', label: 'In-Chat @ Depth' },
                      { value: 'after_all', label: 'Last Prompt (End of Context)' },
                    ]
                  : isExtensionInject
                  ? [
                      {
                        value: '0',
                        label:
                          draft.extensionPosition === 'after-history'
                            ? 'After Chat History'
                            : draft.extensionVariant === 'closing'
                            ? 'Last Prompt (End of Context)'
                            : 'Start of Chat (Before History)',
                      },
                      { value: '1', label: 'In-Chat @ Depth' },
                    ]
                  : [
                      { value: '0', label: 'Relative (In Order)' },
                      { value: '1', label: 'In-Chat @ Depth' },
                    ]
              }
            />
            </InheritedControl>
            </SettingsCard>

            {isDepthInjection && (
              <>
                <SettingsCard title="Depth" description="0 = right after the latest chat message">
                <InheritedControl inherited={isInherited}>
                <Input
                  size="sm"
                  aria-label="Depth"
                  type="number"
                  min={0}
                  disabled={isInherited}
                  title="0 = right after the latest chat message"
                  value={String(draft.injection_depth ?? (isExtensionInject ? 0 : 4))}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      injection_depth: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                />
                </InheritedControl>
                </SettingsCard>
                {!isExtensionInject && (
                  <SettingsCard title="Order" description="Higher order is injected later at the same depth">
                  <InheritedControl inherited={isInherited}>
                  <Input
                    size="sm"
                    aria-label="Order"
                    type="number"
                    disabled={isInherited}
                    title="Higher order is injected later at the same depth"
                    value={String(draft.injection_order ?? 100)}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        injection_order: Number(e.target.value) || 100,
                      }))
                    }
                  />
                  </InheritedControl>
                  </SettingsCard>
                )}
              </>
            )}
          </SettingsGroup>

          {!isExtensionInject && mode === 'prompt' && (
            <SettingsGroup title="Generation" icon="sparkles" spacing="compact">
              <SettingsCard title="Triggers" description="Leave all unselected to fire on every generation type">
              <Dropdown
                multiple
                label="Generation triggers"
                placeholder="All generation types"
                searchable={false}
                allowStars={false}
                value={draft.injection_trigger || []}
                onChange={(injection_trigger) => setDraft((prev) => ({ ...prev, injection_trigger }))}
                options={GENERATION_TRIGGERS.map((trigger) => ({ value: trigger.id, label: trigger.label }))}
                renderMultipleLabel={(options) => options.map((option) => option.label).join(' + ')}
              />
              </SettingsCard>
            </SettingsGroup>
          )}

          {!isExtensionInject && (
            <SettingsGroup title="Scope & Overrides" icon="sliders" spacing="compact">
              <SettingsCard title="Models" description="Restrict to model families or exact model IDs">
                <PromptModelScopePicker
                  value={draft.bb_model_filter}
                  onChange={(nextFilter) =>
                    setDraft((prev) => ({
                      ...prev,
                      bb_model_filter: normalizePromptModelFilter(nextFilter),
                    }))
                  }
                  activeModelMeta={activeModelMeta}
                  connections={connections}
                  customFamilies={customFamilies}
                />
              </SettingsCard>

              {mode === 'prompt' && (
                <SettingsCard
                  title="Lock Override"
                  description="Prevent character cards from overriding this prompt"
                  checked={Boolean(draft.forbid_overrides)}
                  onToggle={(val) =>
                    setDraft((prev) => ({ ...prev, forbid_overrides: val }))
                  }
                />
              )}
            </SettingsGroup>
          )}
        </section>
      )}

      {(isMarker || isAssistantPrefill) && (
        <section className="bb-pm-sheet__settings" aria-label="Prompt model scope">
          <SettingsGroup title="Scope" icon="sliders" spacing="compact">
            <SettingsCard title="Models" description="Restrict to model families or exact model IDs">
              <PromptModelScopePicker
                value={draft.bb_model_filter}
                onChange={(nextFilter) =>
                  setDraft((prev) => ({
                    ...prev,
                    bb_model_filter: normalizePromptModelFilter(nextFilter),
                  }))
                }
                activeModelMeta={activeModelMeta}
                connections={connections}
                customFamilies={customFamilies}
              />
            </SettingsCard>
          </SettingsGroup>
        </section>
      )}

      </OverlayScrollArea>

      {/* 3. FULL-HEIGHT EDITOR WORKSPACE */}
      <div className="bb-pm-sheet__stage">
        {isUserMessage ? (
          <div className="bb-pm-sheet__group-editors">
            <div className="bb-pm-sheet__group-editor-slot">
              <MarkdownEditor
                label="Prefix (Before User Message)"
                fillHeight
                value={draft.prefix || ''}
                onChange={(prefix) => setDraft((prev) => ({ ...prev, prefix }))}
                placeholder="Optional text before the last user message. Whitespace is preserved."
              />
            </div>
            <div className="bb-pm-sheet__group-editor-slot">
              <MarkdownEditor
                label="Postfix (After User Message)"
                fillHeight
                value={draft.postfix || ''}
                onChange={(postfix) => setDraft((prev) => ({ ...prev, postfix }))}
                placeholder="Optional text after the last user message. Whitespace is preserved."
              />
            </div>
          </div>
        ) : mode === 'group' ? (
          <div className="bb-pm-sheet__group-editors">
            <div className="bb-pm-sheet__group-editor-slot">
              <MarkdownEditor
                label={`Preamble (Before <${cleanXmlTag}>)`}
                fillHeight
                value={draft.preamble || ''}
                onChange={(val) => setDraft((prev) => ({ ...prev, preamble: val }))}
                placeholder={`Optional instructions injected immediately before <${cleanXmlTag}>...`}
              />
            </div>
            <div className="bb-pm-sheet__group-editor-slot">
              <MarkdownEditor
                label={`Postamble (After </${cleanXmlTag}>)`}
                fillHeight
                value={draft.postamble || ''}
                onChange={(val) => setDraft((prev) => ({ ...prev, postamble: val }))}
                placeholder={`Optional instructions injected immediately after </${cleanXmlTag}>...`}
              />
            </div>
          </div>
        ) : isMarker ? (
          <div className="bb-pm-sheet__marker-card">
            <div className="bb-pm-sheet__marker-icon">
              <Icon name="pin" size={22} />
            </div>
            <div className="bb-pm-sheet__marker-title">Dynamic System Marker</div>
            <div className="bb-pm-sheet__marker-desc">
              This block is a positional placeholder (<code>{draft.identifier}</code>) whose
              content is dynamically populated from your active character, persona, world info,
              or chat history at generation time. You can customize its display title and icon
              above, or drag it in Prompt Manager to control where it appears in the context.
            </div>
          </div>
        ) : (
          <div className="bb-pm-sheet__editor-fill">
            <MarkdownEditor
              label={isAssistantPrefill ? 'Assistant Prefill Content' : 'Prompt Content'}
              headerActions={
                <span className="bb-caption-text">
                  Variables: <code>card</code>, <code>characters</code>,{' '}
                  <code>profile</code>, <code>messages</code> ·{' '}
                  <code>{'{{char}}'}</code>, <code>{'{{user}}'}</code>,{' '}
                  <code>{'{{greetings[0]}}'}</code>, <code>{"{{variables['key']}}"}</code>,{' '}
                  <code>{"{{globalVariables['key']}}"}</code>,{' '}
                  <code>{'{{description | upcase}}'}</code>,{' '}
                  <code>{'{% # note %}'}</code>
                </span>
              }
              fillHeight
              value={draft.content || ''}
              onChange={(val) => setDraft((prev) => ({ ...prev, content: val }))}
              placeholder={
                isAssistantPrefill
                  ? 'Optional assistant response starter injected at the very end of the prompt...'
                  : 'Write system instructions, style guidelines, or in-chat prompt content...'
              }
            />
          </div>
        )}
      </div>

      {/* 4. M3 FLOATING APPLY / DISCARD BAR */}
      {isDirty && (
        <UnsavedChangesBar
          ariaLabel="Unsaved prompt changes"
          className="bb-pm-sheet__unsaved-bar"
          saveLabel="Apply"
          onDiscard={handleDiscard}
          onSave={handleApply}
        />
      )}
    </div>
  );
});

