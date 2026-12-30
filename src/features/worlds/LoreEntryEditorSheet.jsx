import { TokenCountChip } from '@ui/molecules/TokenCountChip/TokenCountChip.jsx';
import React, {
  useState,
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
  Icon,
  InlineEditableTitle,
  Input,
  KeywordChipInput,
  MarkdownEditor,
  OverlayScrollArea,
  SegmentedGroup,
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
    <div className={`bb-lore-sheet ${isDirty || saving ? 'has-dirty-bar' : ''}`.trim()}>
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

      <OverlayScrollArea
        className="bb-lore-sheet__scroll-wrap"
        viewportClassName="bb-lore-sheet__scroll"
        watchValue={`${identityKey}:${showSecondary}:${isDepthPlacement}`}
      >
        <div className="bb-lore-sheet__panel">
          <div className="bb-lore-sheet__mode-bar">
            <SegmentedGroup
              size="sm"
              value={triggerMode}
              onChange={handleChangeTriggerMode}
              options={[
                { value: 'auto', label: 'Auto (Keys + Smart)', icon: 'key' },
                { value: 'keywords_only', label: 'Keywords Only', icon: 'key' },
                { value: 'constant', label: 'Always Active', icon: 'pin' },
                { value: 'disabled', label: 'Disabled', icon: 'eyeOff' },
              ]}
            />
          </div>

          {!draft.constant && (
            <>
              <KeywordChipInput
                label="Trigger Keywords"
                hint={draft.retrievalMode === 'keywords_only'
                  ? 'Only keyword, /regex/i and recursive scanning can activate this entry.'
                  : 'Keywords and /regex/i activate this entry; Smart Retrieval can also select it within activation rules.'}
                values={draft.key}
                onChange={(nextKeys) => patchDraft({ key: nextKeys })}
                headerRight={
                  !showSecondary && (draft.keysecondary?.length || 0) === 0 ? (
                    <Button
                      variant="b2"
                      size="sm"
                      icon="plus"
                      onClick={() => setShowSecondary(true)}
                    >
                      Secondary Filter
                    </Button>
                  ) : null
                }
              />

              {(showSecondary || (draft.keysecondary?.length || 0) > 0) && (
                <div className="bb-lore-sheet__secondary-box">
                  <div className="bb-lore-sheet__secondary-head">
                    <div style={{ width: 220 }}>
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
                      Clear Filter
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
            </>
          )}

          <div className={`bb-lore-sheet__placement-grid ${isDepthPlacement ? 'is-depth' : ''}`}>
            <Dropdown
              label="Prompt Placement"
              searchable={false}
              allowStars={false}
              value={Number(draft.position ?? 0)}
              onChange={(val) => patchDraft({ position: Number(val) })}
              options={WI_POSITION_OPTIONS}
            />

            {isDepthPlacement && (
              <Dropdown
                label="Message Role"
                searchable={false}
                allowStars={false}
                value={Number(draft.role ?? 0)}
                onChange={(val) => patchDraft({ role: Number(val) })}
                options={WI_ROLE_OPTIONS}
              />
            )}

            {isDepthPlacement && (
              <Input
                size="sm"
                type="number"
                min={0}
                mono
                label="Depth"
                value={Number(draft.depth ?? 4)}
                onChange={(e) =>
                  patchDraft({ depth: Math.max(0, Number(e.target.value) || 0) })
                }
              />
            )}

            <Input
              size="sm"
              type="number"
              mono
              label="Priority Order"
              value={Number(draft.order ?? 100)}
              onChange={(e) => patchDraft({ order: Number(e.target.value) || 0 })}
            />
          </div>
          {Number(draft.position) === WI_POSITION.OUTLET && <Input label="Outlet Name" aria-label="Outlet Name"
            value={draft.outletName || ''} onChange={(event) => patchDraft({ outletName: event.target.value })}
            placeholder="Named macro / template outlet" />}
        </div>

        <div className="bb-lore-sheet__editor-card">
          <MarkdownEditor
            label="Lore Content"
            value={draft.content || ''}
            onChange={(nextText) => patchDraft({ content: nextText })}
            placeholder="Write lore facts, setting rules, or character memories (supports {{char}} and {{user}} macros)..."
            minHeight={220}
          />
        </div>

        <LoreEntryAdvancedExpander draft={draft} onPatchDraft={patchDraft} />
      </OverlayScrollArea>

      {(isDirty || saving) && (
        <UnsavedChangesBar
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
