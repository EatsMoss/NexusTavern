import React, { useState, useRef, useMemo, useEffect, lazy, Suspense } from 'react';
import {
  Badge,
  BookmarkRibbons,
  Button,
  EmptyState,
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
  activeScreen: controlledScreen,
  onChangeScreen,
  isExpanded = false,
  editorLayout = false,
  saving = false,
  busyPortrait = false,
  onChangeCardField,
  onPersistCardPatch,
  onSaveCard,
  onDiscardChanges,
  onToggleSpoilerBlur,
  onTogglePin,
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
  const [uncontrolledScreen, setUncontrolledScreen] = useState('definitions');
  const sheetTab = controlledTab ?? uncontrolledTab;
  const setSheetTab = onChangeTab ?? setUncontrolledTab;
  const sheetScreen = controlledScreen ?? uncontrolledScreen;
  const setSheetScreen = onChangeScreen ?? setUncontrolledScreen;
  const isAdvancedView = sheetScreen === 'advanced';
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
    setUncontrolledScreen('definitions');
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

  const tabs = [
    { id: 'description', label: 'Description' },
    { id: 'intros', label: 'Intros' },
    { id: 'notes', label: 'Notes' },
    { id: 'links', label: 'Links' },
  ];
  const resolvedSheetTab = tabs.some((tab) => tab.id === sheetTab) ? sheetTab : 'description';
  const isFillTab =
    resolvedSheetTab === 'description' ||
    resolvedSheetTab === 'notes';
  const portraitGallery = (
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
  );

  const sheetHeader = (
    <CharacterSheetHeader
      card={card}
      isExpanded={isExpanded}
      editorLayout={editorLayout}
      portraitGallery={editorLayout ? portraitGallery : null}
      busyPortrait={busyPortrait}
      onChangeName={(nextName) => onChangeCardField?.({ name: nextName })}
      onChangeSubtitle={(nextSub) =>
        linksProps?.onUpdateCharacterMeta?.({ subtitle: nextSub })
      }
      onTogglePin={onTogglePin}
      onOpenAdvanced={() => setSheetScreen('advanced')}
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
  );

  const sheetTabs = (
    <BookmarkRibbons
      variant="secondary"
      tabs={tabs}
      activeId={resolvedSheetTab}
      onChange={setSheetTab}
      className="bb-cs-tabs"
    />
  );

  return (
    <ViewTransitionStage viewKey={sheetScreen} depth={isAdvancedView ? 1 : 0} mode="auto" fill>
      <div
        hidden={isAdvancedView}
        className={[
          'bb-character-sheet',
          isExpanded ? 'bb-character-sheet--expanded' : '',
          editorLayout ? 'bb-definitions-editor' : '',
          isDirty ? 'has-dirty-bar' : '',
          activeCardTrack.phase !== 'none' ? `is-card-switch-${activeCardTrack.phase}` : '',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        {editorLayout ? (
          <>
            {sheetHeader}
            {sheetTabs}
          </>
        ) : (
          <div className="bb-cs-top">
            {sheetHeader}
            {portraitGallery}
            {sheetTabs}
          </div>
        )}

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
                  labelIcon="paragraph"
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
            className={editorLayout ? 'bb-definitions-editor__unsaved-bar' : ''}
            saving={saving}
            onDiscard={onDiscardChanges}
            onSave={onSaveCard}
          />
        )}
      </div>
      {isAdvancedView && (
        <div className="bb-character-sheet">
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
              key={cardKey}
              card={card}
              isDirty={isDirty}
              saving={saving}
              onBack={() => setSheetScreen('definitions')}
              headerActions={editorLayout ? (
                <Button
                  variant="b2"
                  size="sm"
                  icon="close"
                  title="Close character definitions"
                  aria-label="Close character definitions"
                  onClick={onToggleExpand}
                />
              ) : null}
              onChangeCardField={onChangeCardField}
              onSaveCard={onSaveCard}
              onDiscardChanges={onDiscardChanges}
            />
          </Suspense>
        </div>
      )}
    </ViewTransitionStage>
  );
}
