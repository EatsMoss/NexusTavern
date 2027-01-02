import { TokenCountChip } from '@ui/molecules/TokenCountChip/TokenCountChip.jsx';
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
import {
  Badge,
  Button,
  Dropdown,
  EmptyState,
  HelpTooltip,
  Icon,
  InlineEditableTitle,
  Input,
  KeywordChipInput,
  MarkdownEditor,
  OverlayScrollArea,
  SegmentedGroup,
  SettingsCard,
  SettingsGroup,
  Slider,
  UnsavedChangesBar,
  resolveLoreEntryDisplayTitle,
} from '@ui/index.js';
import { useViewport } from '@core/hooks/useViewport.js';
import {
  WI_POSITION,
  WI_POSITION_OPTIONS,
  WI_ROLE_OPTIONS,
  WI_SELECTIVE_LOGIC_OPTIONS,
} from '@core/worlds/worldInfoModel.js';
import {
  normalizeLoreEntry,
  serializeLoreEntryToSt,
  estimateLoreTokens,
} from '@core/worlds/worldInfoSerializer.js';
import { LoreEntryAdvancedExpander } from './LoreEntryAdvancedExpander.jsx';
import './LoreEntryEditorSheet.css';

function serializeDraftSnapshot(entry) {
  if (!entry) return '';
  const serialized = serializeLoreEntryToSt(entry, entry.uid ?? 0);
  return JSON.stringify(serialized);
}

export const LoreEntryEditorSheet = forwardRef(function LoreEntryEditorSheet(
  {
    target = null, // { bookName, entry, isNew }
    onClose,
    onSaveEntry,
    onDuplicateEntry,
    onDeleteEntry,
    onDirtyChange,
  },
  ref,
) {
  const { isMobile } = useViewport();
  const [optionsCollapsed, setOptionsCollapsed] = useState(false);
  const optionsId = useId();
  const [draft, setDraft] = useState(() =>
    target?.entry ? normalizeLoreEntry(target.entry, target.entry.uid ?? 0) : null,
  );
  const [baselineSnapshot, setBaselineSnapshot] = useState(() =>
    target?.entry
      ? serializeDraftSnapshot(normalizeLoreEntry(target.entry, target.entry.uid ?? 0))
      : '',
  );
  const [saving, setSaving] = useState(false);
  const [showSecondary, setShowSecondary] = useState(() =>
    Boolean(target?.entry?.keysecondary?.length > 0),
  );

  const identityKey = target
    ? `${target.bookName || ''}:${target.entry?.uid ?? ''}:${target.isNew ? 'new' : 'edit'}`
    : '';
  const prevIdentityRef = useRef(identityKey);
  const draftRef = useRef(draft);
  const baselineSnapshotRef = useRef(baselineSnapshot);
  draftRef.current = draft;
  baselineSnapshotRef.current = baselineSnapshot;

  useEffect(() => {
    if (!target?.entry) {
      setDraft(null);
      setBaselineSnapshot('');
      prevIdentityRef.current = '';
      return;
    }

    const norm = normalizeLoreEntry(target.entry, target.entry.uid ?? 0);
    const snap = serializeDraftSnapshot(norm);

    if (prevIdentityRef.current !== identityKey) {
      prevIdentityRef.current = identityKey;
      setDraft(norm);
      setBaselineSnapshot(snap);
      setShowSecondary(Boolean(norm.keysecondary?.length > 0));
      return;
    }

    const prevDraft = draftRef.current;
    const prevSnap = serializeDraftSnapshot(prevDraft);
    if (!prevDraft || prevSnap === baselineSnapshotRef.current) {
      setDraft(norm);
      setBaselineSnapshot(snap);
    }
  }, [target, identityKey]);

  const currentSnapshot = useMemo(() => serializeDraftSnapshot(draft), [draft]);
  const isDirty = Boolean(
    draft && baselineSnapshot && currentSnapshot !== baselineSnapshot,
  );

  const patchDraft = useCallback((patch) => {
    setDraft((prev) => (prev ? { ...prev, ...patch } : prev));
  }, []);

  const handleSave = useCallback(async () => {
    if (!draft || saving) return false;
    setSaving(true);
    try {
      const saved = await onSaveEntry?.(draft);
      if (!saved) return false;
      const committed = normalizeLoreEntry(saved, draft.uid ?? 0);
      const committedSnap = serializeDraftSnapshot(committed);
      setDraft(committed);
      setBaselineSnapshot(committedSnap);
      return true;
    } catch {
      return false;
    } finally {
      setSaving(false);
    }
  }, [draft, saving, onSaveEntry]);

  const handleDiscard = useCallback(() => {
    if (!target?.entry || saving) return;
    const restored = normalizeLoreEntry(target.entry, target.entry.uid ?? 0);
    setDraft(restored);
    setBaselineSnapshot(serializeDraftSnapshot(restored));
    setShowSecondary(Boolean(restored.keysecondary?.length > 0));
  }, [target, saving]);

  useEffect(() => {
    const titleInfo = resolveLoreEntryDisplayTitle({
      title: draft?.comment || '',
      keys: draft?.key || [],
      fallbackIndex: draft?.uid ?? 0,
    });
    onDirtyChange?.({
      isDirty,
      canSave: Boolean(draft) && !saving,
      cannotSaveReason: '',
      itemName: titleInfo.text,
      subtitle: target?.bookName ? `Lorebook · ${target.bookName}` : 'Lorebook Entry',
    });
  }, [isDirty, draft, saving, target?.bookName, onDirtyChange]);

  useImperativeHandle(
    ref,
    () => ({
      isDirty,
      canSave: Boolean(draft) && !saving,
      save: handleSave,
      discard: handleDiscard,
    }),
    [isDirty, draft, saving, handleSave, handleDiscard],
  );

  useEffect(() => {
    if (!draft) return undefined;
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && (e.code === 'KeyS' || e.key?.toLowerCase() === 's')) {
        e.preventDefault();
        if (isDirty) {
          e.stopPropagation();
          handleSave();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [draft, isDirty, handleSave]);

  if (!target || !draft) {
    return (
      <EmptyState
        icon="bookAtlas"
        title="No Lore Entry Selected"
        description="Pick an entry from Journal in the Left Tome or create a new one to edit it here."
      />
    );
  }

  const triggerMode = draft.disable
    ? 'disabled'
    : draft.constant
      ? 'constant'
      : draft.retrievalMode === 'keywords_only' ? 'keywords_only' : 'auto';

  const handleChangeTriggerMode = (nextMode) => {
    if (nextMode === 'disabled') patchDraft({ disable: true });
    else if (nextMode === 'constant') patchDraft({ disable: false, constant: true });
    else patchDraft({ disable: false, constant: false, retrievalMode: nextMode === 'keywords_only' ? 'keywords_only' : 'auto' });
  };

  const tokens = estimateLoreTokens(draft.content);
  const isDepthPlacement = Number(draft.position) === WI_POSITION.AT_DEPTH;
  const fallbackTitle = resolveLoreEntryDisplayTitle({
    title: '',
    keys: draft.key,
    fallbackIndex: draft.uid,
  }).text;

  return (
    <div
      className={[
        'bb-lore-sheet',
        !isMobile && optionsCollapsed ? 'has-collapsed-options' : '',
        isDirty || saving ? 'has-dirty-bar' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <header className="bb-lore-sheet__header">
        {isMobile && onClose && (
          <Button
            variant="b2"
            size="sm"
            icon="arrowLeft"
            title="Back"
            aria-label="Back"
            onClick={onClose}
          />
        )}
        <span className="bb-lore-sheet__icon" aria-hidden="true">
          <Icon name={draft.constant ? 'pin' : 'key'} size={18} />
        </span>

        <div className="bb-lore-sheet__head-main">
          <InlineEditableTitle
            value={draft.comment || ''}
            onChange={(val) => patchDraft({ comment: val })}
            placeholder={fallbackTitle}
            size="lg"
            allowEmpty
            clearable
            editTooltip="Click to name this lore entry"
          />
          <div className="bb-lore-sheet__submeta">
            <span>{target.bookName}</span>
            <span>·</span>
            <TokenCountChip tokens={tokens} prefix="~" label="Estimated lore entry tokens" />
            <span>·</span>
            <Badge size="xs" variant="neutral" mono>
              UID #{draft.uid}
            </Badge>
          </div>
        </div>

        <div className="bb-lore-sheet__head-actions">
          {onDuplicateEntry && <Button variant="b2" size="sm" icon="copy" aria-label="Duplicate entry"
            title="Duplicate entry" disabled={saving || target.isNew} onClick={() => onDuplicateEntry(target)} />}
          {onDeleteEntry && <Button variant="b2" size="sm" icon="trash" aria-label="Delete entry"
            title="Delete entry" disabled={saving || target.isNew} onClick={() => onDeleteEntry(target)} />}
          {!isMobile && (
            <Button
              variant="b2"
              size="sm"
              icon="sliders"
              className="bb-lore-sheet__options-toggle"
              aria-expanded={!optionsCollapsed}
              aria-controls={optionsId}
              onClick={() => setOptionsCollapsed((collapsed) => !collapsed)}
            >
              {optionsCollapsed ? 'Show Options' : 'Hide Options'}
            </Button>
          )}
          {!isMobile && onClose && (
            <Button
              variant="b2"
              size="sm"
              icon="close"
              title="Close editor"
              aria-label="Close editor"
              onClick={onClose}
            />
          )}
        </div>
      </header>

      <div className="bb-lore-sheet__body">
        <div className="bb-lore-sheet__stage">
          <div className="bb-lore-sheet__editor-fill">
            <MarkdownEditor
              label="Lore Content"
              headerActions={
                <span className="bb-caption-text">
                  Supports <code>{'{{char}}'}</code>, <code>{'{{user}}'}</code> &amp; Markdown
                </span>
              }
              fillHeight
              value={draft.content || ''}
              onChange={(nextText) => patchDraft({ content: nextText })}
              placeholder="Write lore facts, setting rules, or character memories (supports {{char}} and {{user}} macros)..."
              minHeight={isMobile ? 220 : 280}
            />
          </div>
        </div>

        <OverlayScrollArea
          className="bb-lore-sheet__sidebar"
          viewportClassName="bb-lore-sheet__sidebar-content"
          disabled={isMobile || optionsCollapsed}
          id={optionsId}
          inert={!isMobile && optionsCollapsed ? true : undefined}
          aria-hidden={!isMobile && optionsCollapsed ? true : undefined}
          watchValue={`${identityKey}:${showSecondary}:${isDepthPlacement}`}
        >
          <SettingsGroup title="Activation" icon="key" spacing="compact">
            <SettingsCard
              icon={false}
              spacing="compact"
              title="Trigger Mode"
              tooltip={
                <HelpTooltip
                  size={14}
                  ariaLabel="About Trigger Mode"
                  content="Auto uses keywords and Smart Retrieval. Keys Only triggers strictly on keywords/regex. Always injects on every turn. Off disables the entry."
                />
              }
            >
              <SegmentedGroup
                fullWidth
                className="bb-lore-sheet__mode-tabs"
                value={triggerMode}
                onChange={handleChangeTriggerMode}
                options={[
                  { value: 'auto', label: 'Auto', title: 'Auto (Keys + Smart Retrieval)' },
                  { value: 'keywords_only', label: 'Keys', title: 'Keywords Only' },
                  { value: 'constant', label: 'Always', title: 'Always Active' },
                  { value: 'disabled', label: 'Off', title: 'Disabled' },
                ]}
              />
            </SettingsCard>

            {!draft.constant && (
              <SettingsCard
                icon={false}
                spacing="compact"
                title="Trigger Keywords"
                tooltip={
                  <HelpTooltip
                    size={14}
                    ariaLabel="About Trigger Keywords"
                    content={
                      draft.retrievalMode === 'keywords_only'
                        ? 'Only keyword, /regex/i and recursive scanning can activate this entry.'
                        : 'Keywords and /regex/i activate this entry; Smart Retrieval can also select it within activation rules.'
                    }
                  />
                }
                control={
                  !showSecondary && (draft.keysecondary?.length || 0) === 0 ? (
                    <Button
                      variant="b2"
                      size="sm"
                      icon="plus"
                      onClick={() => setShowSecondary(true)}
                    >
                      Filter
                    </Button>
                  ) : null
                }
              >
                <KeywordChipInput
                  values={draft.key}
                  onChange={(nextKeys) => patchDraft({ key: nextKeys })}
                />

                {(showSecondary || (draft.keysecondary?.length || 0) > 0) && (
                  <div className="bb-lore-sheet__secondary-box">
                    <div className="bb-lore-sheet__secondary-head">
                      <div style={{ flex: '1 1 auto', minWidth: 0 }}>
                        <Dropdown
                          size="sm"
                          searchable={false}
                          allowStars={false}
                          value={Number(draft.selectiveLogic ?? 0)}
                          onChange={(val) =>
                            patchDraft({ selective: true, selectiveLogic: Number(val) })
                          }
                          options={WI_SELECTIVE_LOGIC_OPTIONS}
                        />
                      </div>
                      <Button
                        variant="b2"
                        size="sm"
                        icon="close"
                        title="Remove secondary filter"
                        onClick={() => {
                          patchDraft({ keysecondary: [] });
                          setShowSecondary(false);
                        }}
                      >
                        Clear
                      </Button>
                    </div>

                    <KeywordChipInput
                      size="sm"
                      values={draft.keysecondary}
                      onChange={(nextSec) =>
                        patchDraft({ selective: true, keysecondary: nextSec })
                      }
                      placeholder="Add secondary filter keywords..."
                    />
                  </div>
                )}
              </SettingsCard>
            )}

            <SettingsCard
              icon={false}
              spacing="compact"
              title="Trigger Probability"
              tooltip={
                <HelpTooltip
                  size={14}
                  ariaLabel="About Trigger Probability"
                  content="Chance (%) for this entry to activate when triggered."
                />
              }
            >
              <Slider
                min={1}
                max={100}
                step={1}
                suffix="%"
                value={Number(draft.probability ?? 100)}
                onChange={(val) =>
                  patchDraft({
                    probability: val,
                    useProbability: val < 100 ? true : draft.useProbability,
                  })
                }
              />
            </SettingsCard>
          </SettingsGroup>

          <SettingsGroup title="Placement" icon="send" spacing="compact">
            <SettingsCard icon={false} spacing="compact" title="Position">
              <Dropdown
                searchable={false}
                allowStars={false}
                value={Number(draft.position ?? 0)}
                onChange={(val) => patchDraft({ position: Number(val) })}
                options={WI_POSITION_OPTIONS}
              />
            </SettingsCard>

            {isDepthPlacement && (
              <SettingsCard icon={false} spacing="compact" title="Message Role">
                <Dropdown
                  searchable={false}
                  allowStars={false}
                  value={Number(draft.role ?? 0)}
                  onChange={(val) => patchDraft({ role: Number(val) })}
                  options={WI_ROLE_OPTIONS}
                />
              </SettingsCard>
            )}

            {isDepthPlacement && (
              <SettingsCard
                icon={false}
                spacing="compact"
                title="Depth"
                tooltip={
                  <HelpTooltip
                    size={14}
                    ariaLabel="About Depth"
                    content="0 = right after the latest chat message."
                  />
                }
              >
                <Input
                  size="sm"
                  type="number"
                  min={0}
                  mono
                  aria-label="Depth"
                  value={Number(draft.depth ?? 4)}
                  onChange={(e) =>
                    patchDraft({ depth: Math.max(0, Number(e.target.value) || 0) })
                  }
                />
              </SettingsCard>
            )}

            <SettingsCard
              icon={false}
              spacing="compact"
              title="Priority Order"
              tooltip={
                <HelpTooltip
                  size={14}
                  ariaLabel="About Priority Order"
                  content="Higher priority order is injected later when entries share the same position or depth."
                />
              }
            >
              <Input
                size="sm"
                type="number"
                mono
                aria-label="Priority Order"
                value={Number(draft.order ?? 100)}
                onChange={(e) => patchDraft({ order: Number(e.target.value) || 0 })}
              />
            </SettingsCard>

            {Number(draft.position) === WI_POSITION.OUTLET && (
              <SettingsCard icon={false} spacing="compact" title="Outlet Name">
                <Input
                  size="sm"
                  aria-label="Outlet Name"
                  value={draft.outletName || ''}
                  onChange={(event) => patchDraft({ outletName: event.target.value })}
                  placeholder="Named macro / template outlet"
                />
              </SettingsCard>
            )}
          </SettingsGroup>

          <LoreEntryAdvancedExpander draft={draft} onPatchDraft={patchDraft} />
        </OverlayScrollArea>
      </div>

      {(isDirty || saving) && (
        <UnsavedChangesBar
          className="bb-lore-sheet__unsaved-bar"
          label={target.isNew ? 'Unsaved new lore entry' : 'Unsaved lore entry changes'}
          ariaLabel={target.isNew ? 'Unsaved new lore entry' : 'Unsaved lore entry changes'}
          saveLabel={target.isNew ? 'Create Entry' : 'Save Entry'}
          saving={saving}
          onSave={handleSave}
          onDiscard={handleDiscard}
        />
      )}
    </div>
  );
});
