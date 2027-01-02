import React, { useMemo, useRef } from 'react';
import { Button, Icon, SafeImage, Tooltip } from '@ui/index.js';
import './GroupMemberSwitcherBar.css';

/**
 * Compact participant switcher bar rendered above CharacterSheet in Right Tome
 * when a Group Chat is active. Allows cycling through the Scenario card and
 * all group members with left/right arrows or clicking circular portraits.
 */
export function GroupMemberSwitcherBar({
  group,
  cards = [],
  activeMemberId = '',
  onSelectMember,
}) {
  const stripRef = useRef(null);

  const participants = useMemo(() => {
    if (!group) return [];
    const cardById = new Map();
    for (const c of Array.isArray(cards) ? cards : []) {
      if (c?.id) cardById.set(c.id, c);
      if (c?.avatar) cardById.set(c.avatar, c);
    }
    const disabledSet = new Set(Array.isArray(group.disabledMembers) ? group.disabledMembers : []);
    const list = [];
    const seen = new Set();

    const scenarioId = String(group.scenarioCard || '').trim();
    if (scenarioId) {
      seen.add(scenarioId);
      const card = cardById.get(scenarioId) || null;
      list.push({
        id: scenarioId,
        kind: 'scenario',
        name: card?.name || scenarioId.replace(/\.[^.]+$/, ''),
        thumbnailUrl: card?.thumbnailUrl || card?.avatarUrl || group.scenarioThumbnailUrl || null,
        isMuted: false,
      });
    }

    for (const memberId of Array.isArray(group.members) ? group.members : []) {
      if (!memberId || seen.has(memberId)) continue;
      seen.add(memberId);
      const card = cardById.get(memberId) || null;
      list.push({
        id: memberId,
        kind: 'member',
        name: card?.name || memberId.replace(/\.[^.]+$/, ''),
        thumbnailUrl: card?.thumbnailUrl || card?.avatarUrl || null,
        isMuted: disabledSet.has(memberId),
      });
    }
    return list;
  }, [group, cards]);

  if (participants.length === 0) return null;

  const activeIdx = Math.max(
    0,
    participants.findIndex((p) => p.id === activeMemberId),
  );
  const canCycle = participants.length > 1;

  const handleStep = (delta) => {
    if (!canCycle) return;
    const nextIdx = (activeIdx + delta + participants.length) % participants.length;
    onSelectMember?.(participants[nextIdx].id);
  };

  return (
    <div className="bb-group-switcher" role="tablist" aria-label="Group participants">
      <Button
        variant="b2"
        size="sm"
        icon="chevronLeft"
        disabled={!canCycle}
        className="bb-group-switcher__arrow"
        title="Previous participant"
        aria-label="Previous participant"
        onClick={() => handleStep(-1)}
      />

      <div className="bb-group-switcher__strip bb-scrollbar--hidden" ref={stripRef}>
        {participants.map((p) => {
          const isActive = p.id === activeMemberId;
          const tooltipText =
            p.kind === 'scenario'
              ? `Scenario: ${p.name}`
              : p.isMuted
                ? `${p.name} (muted in prompt)`
                : p.name;
          return (
            <Tooltip key={p.id} content={tooltipText} placement="bottom">
              <button
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-label={tooltipText}
                className={[
                  'bb-group-switcher__avatar',
                  isActive ? 'is-active' : '',
                  p.kind === 'scenario' ? 'is-scenario' : '',
                  p.isMuted ? 'is-muted' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                onClick={() => onSelectMember?.(p.id)}
              >
                {p.thumbnailUrl ? (
                  <SafeImage src={p.thumbnailUrl} alt={p.name} />
                ) : (
                  <span className="bb-group-switcher__initials">
                    {String(p.name || '?').slice(0, 2).toUpperCase()}
                  </span>
                )}
                {p.kind === 'scenario' && (
                  <span className="bb-group-switcher__badge" aria-hidden="true">
                    <Icon name="scroll" size={9} />
                  </span>
                )}
              </button>
            </Tooltip>
          );
        })}
      </div>

      <Button
        variant="b2"
        size="sm"
        icon="chevronRight"
        disabled={!canCycle}
        className="bb-group-switcher__arrow"
        title="Next participant"
        aria-label="Next participant"
        onClick={() => handleStep(1)}
      />
    </div>
  );
}
