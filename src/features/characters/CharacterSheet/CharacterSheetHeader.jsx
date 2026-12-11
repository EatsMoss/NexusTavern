import React, { useMemo, useRef, useState } from 'react';
import { useViewport } from '@core/hooks/useViewport.js';
import { TokenCountChip } from '@ui/molecules/TokenCountChip/TokenCountChip.jsx';
import {
  Badge,
  Button,
  Icon,
  InlineEditableTitle,
  KebabMenu,
  ProgressIndicator,
  SafeImage,
  Tooltip,
} from '@ui/index.js';

function approxTokens(text) {
  const s = String(text || '');
  return s ? Math.ceil(s.length / 3.8) : 0;
}

export function computeCardTokenStats(card) {
  if (!card) return { permanent: 0, total: 0, hasAdvanced: false };

  const depthPromptText = card.extensions?.depth_prompt?.prompt || '';
  const permanentText = [
    card.name,
    card.description,
    card.personality,
    card.scenario,
    card.system_prompt,
    card.post_history_instructions,
    depthPromptText,
  ]
    .filter(Boolean)
    .join('\n');

  const transientText = [card.first_mes, card.mes_example]
    .filter(Boolean)
    .join('\n');

  const permanent = approxTokens(permanentText);
  const total = permanent + approxTokens(transientText);

  const hasAdvanced = Boolean(
    String(card.personality || '').trim() ||
      String(card.scenario || '').trim() ||
      String(card.mes_example || '').trim() ||
      String(card.system_prompt || '').trim() ||
      String(card.post_history_instructions || '').trim() ||
      String(depthPromptText || '').trim(),
  );

  return { permanent, total, hasAdvanced };
}

export function CharacterSheetHeader({
  card,
  isExpanded = false,
  editorLayout = false,
  portraitGallery,
  isAdvancedActive = false,
  busyPortrait = false,
  onChangeName,
  onChangeSubtitle,
  onTogglePin,
  onOpenAdvanced,
  onExitAdvanced,
  onToggleExpand,
  onStartNewChat,
  onPickMainPortraitFile,
  onPickReplaceCardFile,
  onExportCard,
  onDuplicateCard,
  onConvertToPersona,
  onRefreshChatPortraits,
  onDeleteCard,
}) {
  const { layoutMode } = useViewport();
  const portraitInputRef = useRef(null);
  const replaceCardInputRef = useRef(null);
  const [dragOverPortrait, setDragOverPortrait] = useState(false);

  const tokenStats = useMemo(() => computeCardTokenStats(card), [card]);
  const isPinned = Boolean(card?.fav || card?.pinned);
  const chatsCount = card?.chatStats?.chatsCount ?? card?.chatsCount ?? 0;
  const portraitSrc = card?.thumbnailUrl || card?.avatarUrl || null;

  const [portraitTrack, setPortraitTrack] = useState(() => ({
    currentSrc: portraitSrc,
    prevSrc: null,
    phase: 'none',
  }));
  let activePortraitTrack = portraitTrack;
  if (portraitTrack.currentSrc !== portraitSrc) {
    activePortraitTrack = {
      currentSrc: portraitSrc,
      prevSrc: portraitTrack.currentSrc,
      phase:
        portraitTrack.currentSrc && portraitSrc
          ? portraitTrack.phase === 'a'
            ? 'b'
            : 'a'
          : 'none',
    };
    setPortraitTrack(activePortraitTrack);
  }

  const characterMenuItems = useMemo(
    () => [
      {
        id: 'export-png',
        label: 'Export PNG Card',
        icon: 'fileExport',
        disabled: String(card?.avatar || '').toLowerCase().endsWith('.json'),
        onClick: () => onExportCard?.('png'),
      },
      {
        id: 'export-json',
        label: 'Export JSON Metadata',
        icon: 'fileExport',
        onClick: () => onExportCard?.('json'),
      },
      { divider: true },
      {
        id: 'replace-file',
        label: 'Replace / Update from File...',
        icon: 'fileImport',
        onClick: () => replaceCardInputRef.current?.click(),
      },
      {
        id: 'duplicate',
        label: 'Duplicate Character',
        icon: 'copy',
        onClick: () => onDuplicateCard?.(),
      },
      {
        id: 'convert-persona',
        label: 'Convert to User Persona',
        icon: 'userPlus',
        onClick: () => onConvertToPersona?.(),
      },
      {
        id: 'refresh-portraits',
        label: 'Refresh Chat Portraits',
        icon: 'refresh',
        onClick: () => onRefreshChatPortraits?.(),
      },
      { divider: true },
      {
        id: 'delete',
        label: 'Delete Character...',
        icon: 'trash',
        danger: true,
        onClick: () => onDeleteCard?.(),
      },
    ],
    [
      card?.avatar,
      onExportCard,
      onDuplicateCard,
      onConvertToPersona,
      onRefreshChatPortraits,
      onDeleteCard,
    ],
  );

  const handleDropOnPortrait = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverPortrait(false);
    const file = e.dataTransfer?.files?.[0];
    if (file && file.type.startsWith('image/')) onPickMainPortraitFile?.(file);
  };

  const portrait = (
    <>
      <input
        ref={portraitInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) onPickMainPortraitFile?.(f);
        }}
      />
      <input
        ref={replaceCardInputRef}
        type="file"
        accept=".png,.json,image/png,application/json"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) onPickReplaceCardFile?.(f);
        }}
      />

      <Tooltip content="Click or drop image to replace main portrait (original is backed up automatically)">
        <button
          type="button"
          className={`bb-cs-portrait ${dragOverPortrait ? 'is-drag-over' : ''} ${busyPortrait ? 'is-busy' : ''}`.trim()}
          onClick={() => portraitInputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!dragOverPortrait) setDragOverPortrait(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setDragOverPortrait(false);
          }}
          onDrop={handleDropOnPortrait}
        >
          {activePortraitTrack.prevSrc &&
            activePortraitTrack.prevSrc !== portraitSrc && (
              <SafeImage portrait
                src={activePortraitTrack.prevSrc}
                alt=""
                aria-hidden="true"
                className="bb-cs-portrait__img bb-cs-portrait__img--prev"
                draggable={false}
              />
            )}
          <SafeImage portrait
            src={portraitSrc}
            alt={card?.name || 'Portrait'}
            className={`bb-cs-portrait__img ${
              activePortraitTrack.phase !== 'none'
                ? `is-crossfade-${activePortraitTrack.phase}`
                : ''
            }`.trim()}
            draggable={false}
            fallback={
              <div className="bb-cs-portrait__fallback">
                <span>{card?.initials || 'CH'}</span>
              </div>
            }
          />
          <span className="bb-cs-portrait__overlay" aria-hidden="true">
            {busyPortrait ? (
              <ProgressIndicator variant="circular" size="xs" tone="on-surface" />
            ) : (
              <Icon name="image" size={16} />
            )}
            <span>{busyPortrait ? 'Saving...' : 'Portrait'}</span>
          </span>
        </button>
      </Tooltip>

    </>
  );
  const favoriteButton = (
    <Button
      variant="b2"
      size="sm"
      icon={isPinned ? 'starFilled' : 'star'}
      active={isPinned}
      className={isPinned ? 'bb-cs-pin-btn--active' : ''}
      title={isPinned ? 'Pinned in Favorites (click to unpin)' : 'Pin character to Favorites'}
      onClick={onTogglePin}
    />
  );
  const name = (
    <InlineEditableTitle
      value={card?.name || ''}
      onChange={onChangeName}
      placeholder="Unnamed Character"
      size="lg"
      editTooltip="Click to rename character"
      trailing={
        <>
          {!editorLayout && favoriteButton}
          {onToggleExpand && !editorLayout ? (
            <Button
              variant="b2"
              size="sm"
              icon={isExpanded ? 'close' : 'expand'}
              title={isExpanded ? 'Close character sheet and return to chat' : 'Expand sheet into full chat width'}
              onClick={onToggleExpand}
            />
          ) : null}
          {!editorLayout && (
            <KebabMenu
              icon="moreVert"
              size="sm"
              align="right"
              title="Character actions & export"
              items={characterMenuItems}
            />
          )}
        </>
      }
    />
  );
  const subtitle = (
    <InlineEditableTitle
      value={card?.characterMeta?.subtitle ?? card?.subtitle ?? ''}
      onChange={onChangeSubtitle}
      placeholder="+ Add subtitle..."
      size="sm"
      variant="badge"
      maxLength={80}
      allowEmpty
      clearable
      editTooltip="Click to set character subtitle / tag (UI only, not sent to prompt)"
      className="bb-cs-subtitle"
    />
  );
  const telemetry = (
    <>
      <TokenCountChip tokens={tokenStats.total} label="Total card tokens" />
      <TokenCountChip tokens={tokenStats.permanent} icon="pin" label="Permanent prompt tokens" />
      <Badge counter variant="neutral" size="sm" mono>
        {chatsCount} {chatsCount === 1 ? 'chat' : 'chats'}
      </Badge>
    </>
  );
  const toolbar = (
    <div className="bb-cs-toolbar">
      <div className="bb-cs-telemetry">{telemetry}</div>
      <div className="bb-cs-toolbar__right">
        {onOpenAdvanced && <Button
          variant="b2"
          size="sm"
          icon="sliders"
          active={isExpanded || isAdvancedActive}
          title={
            isAdvancedActive
              ? 'Return to Character Description'
              : isExpanded
                ? 'Focus Advanced Definitions in Right Tome'
                : 'Open Advanced Definitions'
          }
          onClick={onOpenAdvanced}
        >
          Advanced
        </Button>}
        {layoutMode !== 'expanded-dual' && <Button
          variant="b1"
          size="sm"
          emphasis="tonal"
          icon="chatPlus"
          title="Start a new chat with this character"
          onClick={() => onStartNewChat?.()}
        >
          New Chat
        </Button>}
      </div>
    </div>
  );
  const meta = <div className="bb-definitions-editor__meta">{telemetry}</div>;

  if (editorLayout) {
    return (
      <>
        <header className="bb-definitions-editor__header">
          <div className="bb-definitions-editor__heading">
            {isAdvancedActive && (
              <Button
                variant="b2"
                size="sm"
                icon="arrowLeft"
                title="Back to Character Definitions"
                aria-label="Back to Character Definitions"
                onClick={onExitAdvanced}
              />
            )}
            <span className="bb-definitions-editor__icon-badge" aria-hidden="true">
              <Icon name={isAdvancedActive ? 'sliders' : 'addressCard'} size={20} />
            </span>
            <div className="bb-definitions-editor__titles">
              <span className="bb-definitions-editor__title">
                {isAdvancedActive ? 'Advanced Definitions' : 'Character Definitions'}
              </span>
              {meta}
            </div>
          </div>
          <div className="bb-definitions-editor__actions">
            {favoriteButton}
            <Button
              variant="b2"
              size="sm"
              icon="sliders"
              active={isAdvancedActive}
              title="Open Advanced Definitions"
              onClick={onOpenAdvanced}
            >
              Advanced
            </Button>
            <Button
              variant="b1"
              size="sm"
              emphasis="tonal"
              icon="chatPlus"
              title="Start a new chat with this character"
              onClick={() => onStartNewChat?.()}
            >
              New Chat
            </Button>
            <KebabMenu
              icon="moreVert"
              size="sm"
              align="right"
              title="Character actions & export"
              items={characterMenuItems}
            />
            <Button
              variant="b2"
              size="sm"
              icon="close"
              title="Close character definitions"
              aria-label="Close character definitions"
              onClick={onToggleExpand}
            />
          </div>
        </header>

        {!isAdvancedActive && (
          <>
            <aside className="bb-definitions-editor__aside">
              {portrait}
            </aside>

            <div className="bb-definitions-editor__identity">
              {name}
              {subtitle}
              {portraitGallery}
            </div>
          </>
        )}
      </>
    );
  }

  return (
    <header className="bb-cs-header">
      {portrait}
      <div className="bb-cs-controls">
        <div className="bb-cs-controls__top">{name}{subtitle}</div>
        {toolbar}
      </div>
    </header>
  );
}
