import React, { useState, useRef, useMemo, useEffect, lazy, Suspense } from 'react';
import {
  Badge,
  BookmarkRibbons,
  EmptyState,
  Icon,
  MarkdownEditor,
  ProgressIndicator,
  ScrollIndicator,
  UnsavedChangesBar,
  ViewTransitionStage,
} from '@ui/index.js';
import { CharacterSheetHeader } from './CharacterSheetHeader.jsx';
import { AvatarGalleryStrip } from './AvatarGalleryStrip.jsx';
import { DescriptionTab } from './DescriptionTab.jsx';
import { IntrosTab } from './IntrosTab.jsx';
import { LinksBindingsTab } from './LinksBindingsTab.jsx';
import './CharacterSheet.css';

const LazyAdvancedDefinitionsPanel = lazy(() =>
  import('./AdvancedDefinitionsPanel.jsx').then((m) => ({
    default: m.AdvancedDefinitionsPanel,
  })),
);

export function serializeCardEditableSnapshot(card) {
  if (!card) return '';
  return JSON.stringify({
    name: card.name || '',
    description: card.description || '',
    creator_notes: card.creator_notes || '',
    first_mes: card.first_mes || '',
    alternate_greetings: card.alternate_greetings || [],
    group_only_greetings: card.group_only_greetings || [],
    personality: card.personality || '',
    scenario: card.scenario || '',
    mes_example: card.mes_example || '',
    system_prompt: card.system_prompt || '',
    post_history_instructions: card.post_history_instructions || '',
    creator: card.creator || '',
    character_version: card.character_version || '',
    nickname: card.nickname || '',
    talkativeness: String(card.talkativeness ?? '0.5'),
    embeddedTags: Array.isArray(card.embeddedTags) ? card.embeddedTags : [],
    extensions: card.extensions || {},
  });
}

export function CharacterSheet({
  card,
  cleanSnapshot = '',
  activeIntroIdx = 0,
  onChangeIntroIdx,
  editingIntroTarget = null,
  onOpenIntroEditor,
  activeTab: controlledTab,
  onChangeTab,
  isExpanded = false,
  compactMode = false,
  saving = false,
  busyPortrait = false,
  statusMsg = '',
  onChangeCardField,
  onPersistCardPatch,
  onSaveCard,
  onDiscardChanges,
  onToggleSpoilerBlur,
  onTogglePin,
  onOpenAdvanced,
  onToggleExpand,
  onStartNewChat,
  onPickMainPortraitFile,
  onUploadGalleryPortraits,
  onSelectGalleryPortrait,
  onDeleteGalleryPortrait,
  onPickReplaceCardFile,
  onExportCard,
  onDuplicateCard,
  onConvertToPersona,
  onRefreshChatPortraits,
  onDeleteCard,
  onUploadIntroPortrait,
  linksProps = {},
}) {
  const [uncontrolledTab, setUncontrolledTab] = useState('description');
  const sheetTab = controlledTab ?? uncontrolledTab;
  const setSheetTab = onChangeTab ?? setUncontrolledTab;
  const bodyScrollRef = useRef(null);

  const currentSnapshot = useMemo(() => serializeCardEditableSnapshot(card), [card]);
  const isDirty = Boolean(
    card && cleanSnapshot && currentSnapshot && currentSnapshot !== cleanSnapshot,
  );

  useEffect(() => {
    if (!card || editingIntroTarget) return undefined;
    const onKeyDown = (e) => {
      if (e.defaultPrevented) return;
      if ((e.ctrlKey || e.metaKey) && (e.code === 'KeyS' || e.key?.toLowerCase() === 's')) {
        e.preventDefault();
        if (isDirty && !saving) onSaveCard?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [card, editingIntroTarget, isDirty, saving, onSaveCard]);

  const cardKey = String(card?.avatar || card?.id || card?.name || '');

  const [cardTrack, setCardTrack] = useState(() => ({
    key: cardKey,
    phase: 'none',
  }));
  let activeCardTrack = cardTrack;
  if (cardTrack.key !== cardKey) {
    const nextPhase =
      cardTrack.key && cardKey
        ? cardTrack.phase === 'a'
          ? 'b'
          : 'a'
        : 'none';
    activeCardTrack = {
      key: cardKey,
      phase: nextPhase,
    };
    setCardTrack(activeCardTrack);
  }

  useEffect(() => {
    if (bodyScrollRef.current) {
      bodyScrollRef.current.scrollTop = 0;
    }
  }, [cardKey]);

  if (!card) {
    return (
      <EmptyState
        icon="addressCard"
        title="No Character Selected"
        description="Pick any character card from Characters to inspect and edit its sheet."
      />
    );
  }

  const resolvedSheetTab = !compactMode && sheetTab === 'advanced' ? 'description' : sheetTab;

  const tabs = compactMode
    ? [
        { id: 'description', label: 'Description' },
        { id: 'intros', label: 'Intros' },
        { id: 'advanced', label: 'Advanced' },
        { id: 'notes', label: 'Notes' },
        { id: 'links', label: 'Links' },
      ]
    : [
        { id: 'description', label: 'Description' },
        { id: 'intros', label: 'Intros' },
        { id: 'notes', label: 'Notes' },
        { id: 'links', label: 'Links' },
      ];

  const isFillTab =
    resolvedSheetTab === 'description' ||
    resolvedSheetTab === 'notes' ||
    resolvedSheetTab === 'advanced';

  return (
    <div
      className={[
        'bb-character-sheet',
        isExpanded ? 'bb-character-sheet--expanded' : '',
        isDirty ? 'has-dirty-bar' : '',
        activeCardTrack.phase !== 'none' ? `is-card-switch-${activeCardTrack.phase}` : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="bb-cs-top">
        <CharacterSheetHeader
          card={card}
          isExpanded={isExpanded}
          isAdvancedActive={compactMode && resolvedSheetTab === 'advanced'}
          busyPortrait={busyPortrait}
          onChangeName={(nextName) => onChangeCardField?.({ name: nextName })}
          onChangeSubtitle={(nextSub) =>
            linksProps?.onUpdateCharacterMeta?.({ subtitle: nextSub })
          }
          onTogglePin={onTogglePin}
          onOpenAdvanced={compactMode ? onOpenAdvanced : undefined}
          onToggleExpand={onToggleExpand}
          onStartNewChat={onStartNewChat}
          onPickMainPortraitFile={onPickMainPortraitFile}
          onPickReplaceCardFile={onPickReplaceCardFile}
          onExportCard={onExportCard}
          onDuplicateCard={onDuplicateCard}
          onConvertToPersona={onConvertToPersona}
          onRefreshChatPortraits={onRefreshChatPortraits}
          onDeleteCard={onDeleteCard}
        />

        <AvatarGalleryStrip
          key={cardKey}
          gallery={card.characterMeta?.avatarGallery || []}
          activePortraitId={card.characterMeta?.activePortraitId || null}
          defaultPortraitUrl={card.thumbnailUrl || card.avatarUrl || null}
          fallbackInitials={card.initials || 'CH'}
          cardName={card.name || 'Character'}
          busy={busyPortrait}
          onSelectPortrait={onSelectGalleryPortrait}
          onUploadPortraits={onUploadGalleryPortraits}
          onDeletePortrait={onDeleteGalleryPortrait}
        />

        {statusMsg && !isDirty && (
          <div className="bb-cs-status-pill" role="status">
            <Icon name="check" size={12} />
            <span>{statusMsg}</span>
          </div>
        )}

        <BookmarkRibbons
          variant="secondary"
          tabs={tabs}
          activeId={resolvedSheetTab}
          onChange={setSheetTab}
          className="bb-cs-tabs"
        />
      </div>

      <div className="bb-cs-body-wrap">
        <div
          className={`bb-cs-body bb-scrollbar--hidden ${isFillTab ? 'is-fill-mode' : ''}`}
          ref={bodyScrollRef}
        >
          <ViewTransitionStage
            viewKey={resolvedSheetTab}
            mode="tab"
            fill={isFillTab}
          >
          {resolvedSheetTab === 'description' && (
            <DescriptionTab
              description={card.description || ''}
              spoilerBlur={Boolean(card.characterMeta?.spoilerBlur)}
              onChangeDescription={(val) => onChangeCardField?.({ description: val })}
              onToggleSpoilerBlur={onToggleSpoilerBlur}
            />
          )}

          {resolvedSheetTab === 'notes' && (
            <div className="bb-cs-fill-tab">
              <MarkdownEditor
                label="Creator's Notes"
                headerActions={
                  <Badge variant="neutral" size="sm">
                    Not sent to AI prompt
                  </Badge>
                }
                fillHeight
                value={card.creator_notes || ''}
                onChange={(val) => onChangeCardField?.({ creator_notes: val })}
                placeholder="Author commentary, recommended presets, lorebook triggers, or character usage notes (never sent to the AI prompt)..."
              />
            </div>
          )}

          {resolvedSheetTab === 'advanced' && compactMode && (
            <div className="bb-cs-fill-tab">
              <Suspense
                fallback={
                  <ProgressIndicator
                    variant="linear"
                    size="sm"
                    overlay="top"
                    ariaLabel="Loading advanced definitions"
                  />
                }
              >
                <LazyAdvancedDefinitionsPanel
                  embedded
                  card={card}
                  isDirty={isDirty}
                  saving={saving}
                  onChangeCardField={onChangeCardField}
                  onSaveCard={onSaveCard}
                  onDiscardChanges={onDiscardChanges}
                />
              </Suspense>
            </div>
          )}

          {resolvedSheetTab === 'intros' && (
            <IntrosTab
              card={card}
              activeIntroIdx={activeIntroIdx}
              busyPortrait={busyPortrait}
              editingIntroTarget={editingIntroTarget}
              onOpenIntroEditor={onOpenIntroEditor}
              onChangeIntroIdx={onChangeIntroIdx}
              onChangeCardField={onChangeCardField}
              onPersistCardPatch={onPersistCardPatch}
              onUpdateCharacterMeta={linksProps?.onUpdateCharacterMeta}
              onUploadIntroPortrait={onUploadIntroPortrait}
              onStartChatWithIntro={(introPayload) => onStartNewChat?.(introPayload)}
            />
          )}

          {resolvedSheetTab === 'links' && (
            <LinksBindingsTab card={card} {...linksProps} />
          )}
          </ViewTransitionStage>
        </div>
        {!isFillTab && (
          <ScrollIndicator scrollRef={bodyScrollRef} className="bb-scroll-indicator--panel" />
        )}
      </div>

      {(isDirty || saving) && (
        <UnsavedChangesBar
          saving={saving}
          onDiscard={onDiscardChanges}
          onSave={onSaveCard}
        />
      )}
    </div>
  );
}
