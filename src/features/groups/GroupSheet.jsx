import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  AvatarStack,
  Badge,
  BookmarkRibbons,
  Button,
  Dropdown,
  EmptyState,
  HelpTooltip,
  Icon,
  InlineEditableTitle,
  LorebookCardContent,
  PanelScreenHeader,
  ProgressIndicator,
  SafeImage,
  ScrollIndicator,
  SectionHeading,
  SettingsGroup,
  SortableStack,
  Tooltip,
  ViewTransitionStage,
} from '@ui/index.js';
import { GroupCardCatalogModal } from './GroupCardCatalogModal.jsx';
import { fetchCharacterCard } from '@core/cards/cardsApi.js';
import { useMobileBackIntercept } from '@core/hooks/backNavigationStack.js';
import './GroupSheet.css';

export const GROUP_CARD_DROP_EVENT = 'nexustavern:card-drop-to-group';
export const GROUP_DRAG_HOVER_EVENT = 'nexustavern:group-drag-hover';

const MEMBER_DETAIL_TABS = [
  { id: 'description', label: 'Description' },
  { id: 'personality', label: 'Personality' },
  { id: 'examples', label: 'Examples' },
  { id: 'notes', label: 'Notes' },
];

function MemberDetailSubscreen({
  groupName,
  memberAvatar,
  memberSummary,
  isMuted,
  onBack,
  onToggleMute,
  onRemove,
  onOpenSoloChat,
}) {
  const [fullCard, setFullCard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [detailTab, setDetailTab] = useState('description');
  const scrollRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setDetailTab('description');
    fetchCharacterCard(memberAvatar)
      .then((card) => {
        if (!cancelled) setFullCard(card || null);
      })
      .catch(() => {
        if (!cancelled) setFullCard(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [memberAvatar]);

  const displayName = fullCard?.name || memberSummary?.name || memberAvatar;
  const avatarUrl = memberSummary?.avatarUrl || memberSummary?.thumbnailUrl || null;

  return (
    <div className="bb-group-sheet bb-group-sheet--subscreen">
      <PanelScreenHeader
        variant="subscreen"
        title={displayName}
        subtitle={`In ${groupName}`}
        backLabel={groupName}
        onBack={onBack}
        actions={
          onOpenSoloChat ? (
            <Tooltip content="Open solo chat with this character">
              <Button
                variant="b2"
                size="sm"
                icon="comments"
                onClick={() => onOpenSoloChat(memberAvatar)}
                aria-label={`Open solo chat with ${displayName}`}
              />
            </Tooltip>
          ) : null
        }
      />

      <div className="bb-gs-member-card">
        <div className="bb-gs-member-card__portrait">
          {avatarUrl ? (
            <SafeImage src={avatarUrl} alt={displayName} />
          ) : (
            <span className="bb-gs-member-card__initials">
              {String(displayName).slice(0, 2).toUpperCase()}
            </span>
          )}
        </div>
        <div className="bb-gs-member-card__info">
          <div className="bb-gs-member-card__name">{displayName}</div>
          {fullCard?.nickname && fullCard.nickname !== displayName && (
            <div className="bb-gs-member-card__sub">AKA {fullCard.nickname}</div>
          )}
          <div className="bb-gs-member-card__badges">
            <Badge variant={isMuted ? 'neutral' : 'tonal'} size="sm">
              {isMuted ? 'Inactive in prompt' : 'Active in prompt'}
            </Badge>
          </div>
          <div className="bb-gs-member-card__actions">
            <Button
              variant="b1"
              emphasis="outlined"
              size="sm"
              icon={isMuted ? 'eye' : 'eyeOff'}
              onClick={onToggleMute}
            >
              {isMuted ? 'Activate' : 'Mute'}
            </Button>
            <Button variant="b2" size="sm" icon="trash" onClick={onRemove}>
              Remove
            </Button>
          </div>
        </div>
      </div>

      <BookmarkRibbons
        variant="secondary"
        tabs={MEMBER_DETAIL_TABS}
        activeId={detailTab}
        onChange={setDetailTab}
        className="bb-gs-tabs"
      />

      <div className="bb-gs-body-wrap">
        <div className="bb-gs-body bb-scrollbar--hidden" ref={scrollRef}>
          {loading ? (
            <div className="bb-gs-loading">
              <ProgressIndicator variant="circular" size="sm" />
              <span>Loading character card…</span>
            </div>
          ) : !fullCard ? (
            <EmptyState
              icon="addressCard"
              title="Card Unavailable"
              description="This character card could not be loaded from storage."
            />
          ) : (
            <ViewTransitionStage viewKey={detailTab} mode="tab">
              {detailTab === 'description' && (
                <SettingsGroup title="Description" padded>
                  {fullCard.description ? (
                    <div className="bb-gs-prose">{fullCard.description}</div>
                  ) : (
                    <div className="bb-gs-prose bb-gs-prose--empty">No description defined.</div>
                  )}
                </SettingsGroup>
              )}
              {detailTab === 'personality' && (
                <div className="bb-gs-stack">
                  <SettingsGroup title="Personality" padded>
                    {fullCard.personality ? (
                      <div className="bb-gs-prose">{fullCard.personality}</div>
                    ) : (
                      <div className="bb-gs-prose bb-gs-prose--empty">No personality defined.</div>
                    )}
                  </SettingsGroup>
                  <SettingsGroup title="Character Scenario" padded>
                    {fullCard.scenario ? (
                      <div className="bb-gs-prose">{fullCard.scenario}</div>
                    ) : (
                      <div className="bb-gs-prose bb-gs-prose--empty">No scenario defined.</div>
                    )}
                  </SettingsGroup>
                </div>
              )}
              {detailTab === 'examples' && (
                <SettingsGroup title="Dialogue Examples" padded>
                  {fullCard.mes_example ? (
                    <div className="bb-gs-prose">{fullCard.mes_example}</div>
                  ) : (
                    <div className="bb-gs-prose bb-gs-prose--empty">No dialogue examples defined.</div>
                  )}
                </SettingsGroup>
              )}
              {detailTab === 'notes' && (
                <SettingsGroup title="Creator Notes" padded>
                  {fullCard.creator_notes ? (
                    <div className="bb-gs-prose">{fullCard.creator_notes}</div>
                  ) : (
                    <div className="bb-gs-prose bb-gs-prose--empty">No creator notes.</div>
                  )}
                </SettingsGroup>
              )}
            </ViewTransitionStage>
          )}
        </div>
        <ScrollIndicator scrollRef={scrollRef} className="bb-scroll-indicator--panel" />
      </div>
    </div>
  );
}

/**
 * Right Tome Group Chat management sheet, styled to match CharacterSheet, Chars, and Prompts.
 */
export function GroupSheet({
  group,
  cards = [],
  worlds = [],
  onUpdateGroup,
  onOpenSoloChat,
  onInspectMember = null,
  onNotifyToast,
  embedded = false,
}) {
  const [inspectedMemberId, setInspectedMemberId] = useState(null);
  const [catalogModalMode, setCatalogModalMode] = useState(null); // null | 'members' | 'scenario'
  const [isDragOver, setIsDragOver] = useState(false);
  const [dragHover, setDragHover] = useState(null);
  const bodyScrollRef = useRef(null);

  useEffect(() => {
    setInspectedMemberId(null);
  }, [group?.id]);

  useMobileBackIntercept(Boolean(inspectedMemberId), () => setInspectedMemberId(null));

  const cardById = useMemo(() => {
    const map = new Map();
    for (const c of Array.isArray(cards) ? cards : []) {
      if (c?.id) map.set(c.id, c);
      if (c?.avatar) map.set(c.avatar, c);
    }
    return map;
  }, [cards]);

  const scenarioCardId = String(group?.scenarioCard || '').trim();
  const scenarioCardObj = useMemo(
    () => (scenarioCardId ? cardById.get(scenarioCardId) || null : null),
    [scenarioCardId, cardById],
  );
  const groupLorebook = String(group?.lorebook || '').trim();
  const lorebookOptions = useMemo(() => {
    const list = Array.isArray(worlds) ? worlds : [];
    const opts = [
      { value: '', label: '— None —' },
      ...list
        .map((w) => {
          const name = typeof w === 'string' ? w.trim() : String(w?.name || '').trim();
          if (!name) return null;
          const book = typeof w === 'string' ? { name } : { ...w, name };
          return {
            value: name,
            label: name,
            book,
            ...(book.entriesCount !== undefined ? { meta: String(book.entriesCount) } : {}),
          };
        })
        .filter(Boolean),
    ];
    if (groupLorebook && !opts.some((o) => o.value === groupLorebook)) {
      opts.push({ value: groupLorebook, label: groupLorebook, book: { name: groupLorebook } });
    }
    return opts;
  }, [worlds, groupLorebook]);

  const members = useMemo(
    () => (Array.isArray(group?.members) ? group.members : []),
    [group?.members],
  );
  const disabledSet = useMemo(
    () => new Set(Array.isArray(group?.disabledMembers) ? group.disabledMembers : []),
    [group?.disabledMembers],
  );

  const memberItems = useMemo(
    () =>
      members.map((avatar) => {
        const card = cardById.get(avatar) || null;
        return {
          id: avatar,
          avatar,
          name: card?.name || avatar.replace(/\.[^.]+$/, ''),
          subtitle: card?.subtitle || '',
          thumbnailUrl: card?.thumbnailUrl || card?.avatarUrl || null,
          avatarUrl: card?.avatarUrl || card?.thumbnailUrl || null,
          card,
          isMuted: disabledSet.has(avatar),
        };
      }),
    [members, cardById, disabledSet],
  );

  const avatarStackItems = useMemo(() => {
    const items = [];
    if (scenarioCardId) {
      items.push({
        id: `scenario:${scenarioCardId}`,
        name: scenarioCardObj?.name || scenarioCardId.replace(/\.[^.]+$/, ''),
        avatarUrl: scenarioCardObj?.thumbnailUrl || scenarioCardObj?.avatarUrl || group?.scenarioThumbnailUrl || null,
      });
    }
    for (const m of memberItems.filter((item) => !item.isMuted)) {
      items.push({ id: m.id, name: m.name, avatarUrl: m.thumbnailUrl });
    }
    for (const m of memberItems.filter((item) => item.isMuted)) {
      items.push({ id: m.id, name: m.name, avatarUrl: m.thumbnailUrl });
    }
    return items;
  }, [scenarioCardId, scenarioCardObj, group?.scenarioThumbnailUrl, memberItems]);

  const availableScenarioCount = useMemo(
    () => (Array.isArray(cards) ? cards : []).filter((c) => c && c.id && !c.isGroup).length,
    [cards],
  );

  const memberExcludeIds = useMemo(() => {
    const used = [...members];
    if (scenarioCardId) used.push(scenarioCardId);
    return used;
  }, [members, scenarioCardId]);

  const availableAddCount = useMemo(() => {
    const usedSet = new Set(memberExcludeIds);
    return (Array.isArray(cards) ? cards : []).filter((c) => c && c.id && !c.isGroup && !usedSet.has(c.id)).length;
  }, [cards, memberExcludeIds]);

  const handleSetScenarioCard = useCallback(
    (cardId) => {
      const cleanId = String(cardId || '').trim();
      if (!group?.id) return;
      const patch = { scenarioCard: cleanId };
      if (cleanId && members.includes(cleanId)) {
        patch.members = members.filter((m) => m !== cleanId);
      }
      onUpdateGroup?.(patch);
    },
    [group?.id, members, onUpdateGroup],
  );

  const handleAddMembersBatch = useCallback(
    (cardIds) => {
      if (!group?.id || !Array.isArray(cardIds) || cardIds.length === 0) return;
      const existingSet = new Set(members);
      const next = [...members];
      for (const rawId of cardIds) {
        const cleanId = String(rawId || '').trim();
        if (!cleanId || cleanId === scenarioCardId || existingSet.has(cleanId)) continue;
        existingSet.add(cleanId);
        next.push(cleanId);
      }
      if (next.length !== members.length) {
        onUpdateGroup?.({ members: next });
      }
    },
    [group?.id, members, scenarioCardId, onUpdateGroup],
  );

  const handleAddMember = useCallback(
    (cardId, insertIndex = null) => {
      const cleanId = String(cardId || '').trim();
      if (!cleanId || !group?.id) return;
      if (cleanId === scenarioCardId) {
        onNotifyToast?.({ variant: 'info', message: 'This card is already set as the Scenario.' });
        return;
      }
      const existingIdx = members.indexOf(cleanId);
      if (existingIdx !== -1) {
        if (Number.isInteger(insertIndex)) {
          const next = members.filter((m) => m !== cleanId);
          const clamped = Math.max(0, Math.min(next.length, insertIndex > existingIdx ? insertIndex - 1 : insertIndex));
          next.splice(clamped, 0, cleanId);
          onUpdateGroup?.({ members: next });
          return;
        }
        onNotifyToast?.({ variant: 'info', message: 'Character is already in this group.' });
        return;
      }
      const next = [...members];
      if (Number.isInteger(insertIndex)) {
        const clamped = Math.max(0, Math.min(next.length, insertIndex));
        next.splice(clamped, 0, cleanId);
      } else {
        next.push(cleanId);
      }
      onUpdateGroup?.({ members: next });
    },
    [group?.id, scenarioCardId, members, onUpdateGroup, onNotifyToast],
  );

  useEffect(() => {
    const onCustomDrop = (evt) => {
      const cardId = evt?.detail?.cardId;
      const target = evt?.detail?.target || 'member';
      const insertIndex = Number.isInteger(evt?.detail?.insertIndex) ? evt.detail.insertIndex : null;
      setDragHover(null);
      if (!cardId) return;
      if (target === 'scenario') handleSetScenarioCard(cardId);
      else handleAddMember(cardId, insertIndex);
    };
    const onDragHover = (evt) => {
      const detail = evt?.detail || null;
      setDragHover(detail);
    };
    window.addEventListener(GROUP_CARD_DROP_EVENT, onCustomDrop);
    window.addEventListener(GROUP_DRAG_HOVER_EVENT, onDragHover);
    return () => {
      window.removeEventListener(GROUP_CARD_DROP_EVENT, onCustomDrop);
      window.removeEventListener(GROUP_DRAG_HOVER_EVENT, onDragHover);
    };
  }, [handleAddMember, handleSetScenarioCard]);

  const handleOpenMemberProfile = useCallback(
    (memberId) => {
      if (!memberId) return;
      if (onInspectMember) {
        onInspectMember(memberId);
      } else {
        setInspectedMemberId(memberId);
      }
    },
    [onInspectMember],
  );

  const handleReorderMembers = useCallback(
    (fromIndex, toIndex) => {
      if (
        !Number.isInteger(fromIndex) ||
        !Number.isInteger(toIndex) ||
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= members.length ||
        toIndex >= members.length
      ) {
        return;
      }
      const next = [...members];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      onUpdateGroup?.({ members: next });
    },
    [members, onUpdateGroup],
  );

  const handleToggleMute = useCallback(
    (avatar) => {
      const nextDisabled = new Set(disabledSet);
      if (nextDisabled.has(avatar)) nextDisabled.delete(avatar);
      else nextDisabled.add(avatar);
      onUpdateGroup?.({ disabledMembers: Array.from(nextDisabled) });
    },
    [disabledSet, onUpdateGroup],
  );

  const handleRemoveMember = useCallback(
    (avatar) => {
      const nextMembers = members.filter((m) => m !== avatar);
      const nextDisabled = Array.from(disabledSet).filter((m) => m !== avatar);
      if (inspectedMemberId === avatar) setInspectedMemberId(null);
      onUpdateGroup?.({ members: nextMembers, disabledMembers: nextDisabled });
    },
    [members, disabledSet, inspectedMemberId, onUpdateGroup],
  );

  const handleNativeDragOver = useCallback((e) => {
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    setIsDragOver(true);
  }, []);

  const handleNativeDragLeave = useCallback((e) => {
    if (!e.currentTarget.contains(e.relatedTarget)) {
      setIsDragOver(false);
    }
  }, []);

  const handleNativeDrop = useCallback(
    (e) => {
      e.preventDefault();
      setIsDragOver(false);
      const cardId =
        e.dataTransfer?.getData('application/x-nexustavern-card') ||
        e.dataTransfer?.getData('text/plain') ||
        '';
      if (cardId && cardById.has(cardId)) {
        handleAddMember(cardId);
      }
    },
    [cardById, handleAddMember],
  );

  if (!group) {
    return (
      <EmptyState
        icon="users"
        title="No Group Selected"
        description="Pick a group chat from Characters to manage its roster and prompt settings."
      />
    );
  }

  const activeCount = memberItems.filter((m) => !m.isMuted).length;
  const inspectedSummary = inspectedMemberId ? cardById.get(inspectedMemberId) || null : null;
  const isScenarioHover = dragHover?.target === 'scenario';
  const memberInsertIndex =
    dragHover?.target === 'member' && Number.isInteger(dragHover.insertIndex)
      ? Math.max(0, Math.min(memberItems.length, dragHover.insertIndex))
      : null;

  return (
    <div
      className={`bb-gs-shell ${embedded ? 'bb-gs-shell--embedded' : ''} ${isDragOver || dragHover ? 'is-drag-over' : ''}`.trim()}
      data-group-dropzone="true"
      onDragOver={handleNativeDragOver}
      onDragLeave={handleNativeDragLeave}
      onDrop={handleNativeDrop}
    >
      <ViewTransitionStage
        viewKey={inspectedMemberId ? `member:${inspectedMemberId}` : 'group:root'}
        depth={inspectedMemberId ? 1 : 0}
        mode="auto"
        fill
      >
        {inspectedMemberId ? (
          <MemberDetailSubscreen
            groupName={group.name}
            memberAvatar={inspectedMemberId}
            memberSummary={inspectedSummary}
            isMuted={disabledSet.has(inspectedMemberId)}
            onBack={() => setInspectedMemberId(null)}
            onToggleMute={() => handleToggleMute(inspectedMemberId)}
            onRemove={() => handleRemoveMember(inspectedMemberId)}
            onOpenSoloChat={onOpenSoloChat}
          />
        ) : (
          <div className="bb-group-sheet">
            {!embedded && (
              <div className="bb-gs-top">
                <div className="bb-gs-header">
                  <div className="bb-gs-header__lead">
                    {avatarStackItems.length > 0 ? (
                      <AvatarStack items={avatarStackItems} size={36} maxVisible={4} />
                    ) : (
                      <span className="bb-gs-header__icon">
                        <Icon name="users" size={18} />
                      </span>
                    )}
                    <div className="bb-gs-header__title-wrap">
                      <InlineEditableTitle
                        value={group.name}
                        placeholder="Group name"
                        className="bb-gs-header__title"
                        onSave={(nextName) => {
                          const clean = String(nextName || '').trim();
                          if (clean && clean !== group.name) {
                            onUpdateGroup?.({ name: clean });
                          }
                        }}
                      />
                      <div className="bb-gs-header__meta">
                        <Badge variant="tonal" size="sm">
                          {activeCount} active
                        </Badge>
                        <Badge variant="neutral" size="sm">
                          {memberItems.length} {memberItems.length === 1 ? 'member' : 'members'}
                        </Badge>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {isDragOver && (
              <div className="bb-gs-drop-banner">
                <Icon name="plus" size={15} />
                <span>Drop character to add to this group</span>
              </div>
            )}

            <div className="bb-gs-body-wrap">
              <div className="bb-gs-body bb-scrollbar--hidden" ref={bodyScrollRef}>
                <div className="bb-gs-roster-tab">
                  <div
                    className={`bb-gs-group-block bb-gs-scenario-block ${isScenarioHover ? 'is-drop-target' : ''}`.trim()}
                    data-group-scenario-dropzone="true"
                  >
                    <div className="bb-gs-block-head">
                      <SectionHeading title="Scenario" icon="bookOpen" />
                      <HelpTooltip
                        placement="top"
                        ariaLabel="About group scenario card"
                        content="Assign up to 1 character card to supply the shared scene context and default group portrait. You can also drag a card from Characters here."
                      />
                    </div>

                    {scenarioCardId ? (
                      <div className="bb-gs-member-row">
                        <button
                          type="button"
                          className="bb-gs-member-row__main"
                          onClick={() => handleOpenMemberProfile(scenarioCardId)}
                          aria-label={`Inspect scenario ${scenarioCardObj?.name || scenarioCardId}`}
                        >
                          <div className="bb-gs-member-row__avatar">
                            {scenarioCardObj?.thumbnailUrl || group?.scenarioThumbnailUrl ? (
                              <SafeImage
                                src={scenarioCardObj?.thumbnailUrl || group?.scenarioThumbnailUrl}
                                alt={scenarioCardObj?.name || scenarioCardId}
                              />
                            ) : (
                              <Icon name="bookOpen" size={16} />
                            )}
                          </div>
                          <div className="bb-gs-member-row__copy">
                            <span className="bb-gs-member-row__name">
                              {scenarioCardObj?.name || scenarioCardId.replace(/\.[^.]+$/, '')}
                            </span>
                            <span className="bb-gs-member-row__sub">
                              Default portrait &amp; scene context
                            </span>
                          </div>
                        </button>
                        <div className="bb-gs-member-row__actions" data-no-drag>
                          <Tooltip content="Change scenario card">
                            <Button
                              variant="b2"
                              size="sm"
                              icon="swapHoriz"
                              onClick={() => setCatalogModalMode('scenario')}
                              aria-label="Change scenario card"
                            />
                          </Tooltip>
                          <Tooltip content="Remove scenario card">
                            <Button
                              variant="b2"
                              size="sm"
                              icon="close"
                              onClick={() => handleSetScenarioCard('')}
                              aria-label="Remove scenario card"
                            />
                          </Tooltip>
                        </div>
                      </div>
                    ) : (
                      <Button
                        variant="b1"
                        emphasis="outlined"
                        size="sm"
                        icon="bookOpen"
                        disabled={availableScenarioCount === 0}
                        onClick={() => setCatalogModalMode('scenario')}
                      >
                        Choose scenario card…
                      </Button>
                    )}
                  </div>

                  <div className="bb-gs-group-block bb-gs-lorebook-block">
                    <div className="bb-gs-block-head">
                      <SectionHeading title="Lorebook" icon="bookAtlas" />
                      <HelpTooltip
                        placement="top"
                        ariaLabel="About group lorebook"
                        content="Bind a shared World Info lorebook to this group chat. Active members' own lorebooks are also scanned automatically."
                      />
                    </div>
                    <Dropdown
                      className="bb-gs-lorebook-selector"
                      popoverClassName="bb-gs-lorebook-options"
                      options={lorebookOptions}
                      value={groupLorebook}
                      onChange={(nextLorebook) =>
                        onUpdateGroup?.({ lorebook: String(nextLorebook || '').trim() })
                      }
                      allowStars={false}
                      placeholder="— None —"
                      searchPlaceholder="Search lorebooks…"
                      renderTriggerContent={(option) => option?.book
                        ? <LorebookCardContent book={option.book} />
                        : <span className="bb-custom-select-trigger-label">— None —</span>}
                      renderOptionContent={(option) => option.book
                        ? <LorebookCardContent book={option.book} />
                        : <span className="bb-starred-dropdown-item-label">{option.label}</span>}
                    />
                  </div>

                  <div className="bb-gs-group-block">
                    <div className="bb-gs-block-head">
                      <SectionHeading title="Characters" icon="users">
                        <Badge counter size="sm" mono>
                          {activeCount}
                        </Badge>
                      </SectionHeading>
                      <HelpTooltip
                        placement="top"
                        ariaLabel="About group characters"
                        content="Drag rows to reorder characters in the prompt, drag a row out into the chat to remove it, or drag cards from Characters here."
                      />
                    </div>

                    {memberItems.length === 0 ? (
                      <div
                        className={`bb-gs-empty-drop-wrap ${memberInsertIndex !== null ? 'is-drop-target' : ''}`.trim()}
                        data-group-roster-list="true"
                      >
                        {memberInsertIndex !== null ? (
                          <div className="bb-gs-drop-indicator bb-gs-drop-indicator--slot">
                            <Icon name="plus" size={14} />
                            <span>Drop character here</span>
                          </div>
                        ) : (
                          <EmptyState
                            icon="users"
                            title="No Characters"
                            description="Add characters below or drag cards from the Characters panel."
                          />
                        )}
                      </div>
                    ) : (
                      <div className="bb-gs-roster-drop-wrap" data-group-roster-list="true">
                        <SortableStack
                          items={memberItems}
                          getKey={(item) => item.id}
                          onReorder={handleReorderMembers}
                          onDropOutside={(item) => {
                            if (!item?.avatar) return;
                            handleRemoveMember(item.avatar);
                            onNotifyToast?.({
                              variant: 'info',
                              message: `Removed ${item.name} from group.`,
                            });
                          }}
                          className="bb-gs-roster-list"
                          renderItem={(item, idx) => (
                            <div className="bb-gs-member-slot" data-group-member-index={idx}>
                              {memberInsertIndex === idx && (
                                <div className="bb-gs-drop-indicator" aria-hidden="true">
                                  <span className="bb-gs-drop-indicator__dot" />
                                  <span className="bb-gs-drop-indicator__line" />
                                </div>
                              )}
                              <div
                                className={`bb-gs-member-row ${item.isMuted ? 'is-muted' : ''}`}
                              >
                                <span
                                  className="bb-gs-member-row__grip"
                                  data-bb-drag-handle
                                  title="Drag to reorder, or drag into chat to remove"
                                >
                                  <Icon name="gripVertical" size={15} />
                                </span>

                                <button
                                  type="button"
                                  className="bb-gs-member-row__main"
                                  onClick={() => handleOpenMemberProfile(item.avatar)}
                                  aria-label={`Inspect ${item.name}`}
                                >
                                  <div className="bb-gs-member-row__avatar">
                                    {item.thumbnailUrl ? (
                                      <SafeImage src={item.thumbnailUrl} alt={item.name} />
                                    ) : (
                                      <span>{String(item.name).slice(0, 2).toUpperCase()}</span>
                                    )}
                                  </div>
                                  <div className="bb-gs-member-row__copy">
                                    <span className="bb-gs-member-row__name">{item.name}</span>
                                    {item.isMuted ? (
                                      <span className="bb-gs-member-row__status">
                                        Inactive in prompt
                                      </span>
                                    ) : item.subtitle ? (
                                      <span className="bb-gs-member-row__sub">{item.subtitle}</span>
                                    ) : null}
                                  </div>
                                </button>

                                <div className="bb-gs-member-row__actions" data-no-drag>
                                  <Tooltip
                                    content={
                                      item.isMuted
                                        ? 'Activate in prompt'
                                        : 'Mute (exclude from prompt)'
                                    }
                                  >
                                    <Button
                                      variant="b2"
                                      size="sm"
                                      icon={item.isMuted ? 'eyeOff' : 'eye'}
                                      onClick={() => handleToggleMute(item.avatar)}
                                      aria-label={
                                        item.isMuted
                                          ? `Activate ${item.name}`
                                          : `Mute ${item.name}`
                                      }
                                    />
                                  </Tooltip>
                                  <Tooltip content="Remove from group">
                                    <Button
                                      variant="b2"
                                      size="sm"
                                      icon="close"
                                      onClick={() => handleRemoveMember(item.avatar)}
                                      aria-label={`Remove ${item.name}`}
                                    />
                                  </Tooltip>
                                </div>
                              </div>
                            </div>
                          )}
                        />
                        {memberInsertIndex === memberItems.length && (
                          <div className="bb-gs-drop-indicator bb-gs-drop-indicator--end" aria-hidden="true">
                            <span className="bb-gs-drop-indicator__dot" />
                            <span className="bb-gs-drop-indicator__line" />
                          </div>
                        )}
                      </div>
                    )}

                    <Button
                      variant="b1"
                      emphasis="tonal"
                      size="sm"
                      icon="userPlus"
                      disabled={availableAddCount === 0}
                      onClick={() => setCatalogModalMode('members')}
                    >
                      {availableAddCount > 0 ? 'Add characters…' : 'All characters already in group'}
                    </Button>
                  </div>
                </div>
              </div>
              <ScrollIndicator
                scrollRef={bodyScrollRef}
                className="bb-scroll-indicator--panel"
              />
            </div>
          </div>
        )}
      </ViewTransitionStage>

      <GroupCardCatalogModal
        open={catalogModalMode === 'members'}
        mode="multi"
        icon="userPlus"
        cards={cards}
        excludeIds={memberExcludeIds}
        onClose={() => setCatalogModalMode(null)}
        onConfirm={handleAddMembersBatch}
      />

      <GroupCardCatalogModal
        open={catalogModalMode === 'scenario'}
        mode="single"
        icon="bookOpen"
        cards={cards}
        initialSelectedIds={scenarioCardId ? [scenarioCardId] : []}
        onClose={() => setCatalogModalMode(null)}
        onConfirm={(pickedIds) => {
          if (pickedIds?.[0]) handleSetScenarioCard(pickedIds[0]);
        }}
        onClear={() => handleSetScenarioCard('')}
      />
    </div>
  );
}
