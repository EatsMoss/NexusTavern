import React, { memo, useCallback, useMemo, useRef, useLayoutEffect } from 'react';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { Button } from '../../atoms/Button/Button.jsx';
import { Tooltip } from '../../atoms/Tooltip/Tooltip.jsx';
import { KebabMenu } from '../../molecules/KebabMenu/KebabMenu.jsx';
import { TimelineLeafRow } from './TimelineLeafRow.jsx';
import { TL_BRANCH_WINDOW_THRESHOLD } from './timelineBranchWindow.js';

function TimelineGroupCardInner({
  group,
  isCollapsed = false,
  startIndex = 0,
  endIndex = 0,
  topPadPx = 2,
  bottomPadPx = 2,
  activeChatFileInGroup = '',
  activeCheckpointIdInGroup = '',
  focusedTreeFileInGroup = '',
  multiSelectActive = false,
  selectedFilesSet = null,
  timelinesOpen = false,
  isMobile = false,
  characterName = 'Character',
  characterAvatarUrl = null,
  characterInitials = 'CH',
  personaName = 'User',
  personaAvatarUrl = null,
  busyBulkAction = false,
  loadingChat = false,
  hasRenameTimeline = false,
  hasRenameBranch = false,
  hasRemoveDuplicateBranches = false,
  hasCleanDeadEndBranches = false,
  onToggleCollapse,
  onRenameTimeline,
  onFocusGroupOnTree,
  onSelectGroupLeaves,
  onRemoveGroupDuplicates,
  onCleanGroupDeadEnds,
  onMergeLegacyBranches,
  onRequestDeleteTimeline,
  onRowPrimaryClick,
  onRowDoubleClick,
  onRowEnterKey,
  onRowBranch,
  onRowRename,
  onRowStartSelect,
  onRowRequestDelete,
  onSelectCheckpoint,
  onRenameCheckpoint,
  onRemoveCheckpoint,
  onMeasureHeight,
}) {
  const sectionRef = useRef(null);
  const rowsCount = group.visibleRows.length;
  const totalCheckpoints = group.totalCheckpoints || 0;
  const canMeasureWholeCard = isCollapsed || rowsCount <= TL_BRANCH_WINDOW_THRESHOLD;

  useLayoutEffect(() => {
    if (!canMeasureWholeCard || !onMeasureHeight) return;
    const el = sectionRef.current;
    if (!el) return;
    const h = el.offsetHeight;
    if (h > 0) {
      onMeasureHeight(group.rootFile, isCollapsed, h);
    }
  }, [canMeasureWholeCard, group.rootFile, isCollapsed, rowsCount, totalCheckpoints, onMeasureHeight]);

  const statsLabel = useMemo(() => {
    const cpSuffix =
      totalCheckpoints > 0
        ? `${totalCheckpoints} ${totalCheckpoints === 1 ? 'checkpoint' : 'checkpoints'}`
        : '';
    if (group.totalChats <= 1) {
      return cpSuffix ? `Active head · ${cpSuffix}` : 'Single thread';
    }
    const hiddenIntermediateCount = Math.max(0, group.totalChats - group.totalLeafBranches);
    return `${group.totalLeafBranches} ${
      group.totalLeafBranches === 1 ? 'endpoint' : 'endpoints'
    }${
      hiddenIntermediateCount > 0
        ? ` · ${hiddenIntermediateCount} ${
            hiddenIntermediateCount === 1 ? 'fork' : 'forks'
          } in tree`
        : ''
    }${cpSuffix ? ` · ${cpSuffix}` : ''}`;
  }, [group.totalChats, group.totalLeafBranches, totalCheckpoints]);

  const slicedBranches = useMemo(() => {
    if (isCollapsed) return [];
    if (startIndex === 0 && endIndex >= group.visibleRows.length) {
      return group.visibleRows;
    }
    return group.visibleRows.slice(startIndex, endIndex);
  }, [isCollapsed, group.visibleRows, startIndex, endIndex]);

  const getGroupKebabItems = useCallback(
    () => [
      {
        id: 'merge-legacy', label: 'Merge Legacy Branches', icon: 'codeBranch',
        hidden: !onMergeLegacyBranches || group.totalChats < 2,
        disabled: busyBulkAction || loadingChat,
        onClick: () => onMergeLegacyBranches?.({ rootFile: group.rootFile }),
      },
      {
        id: 'rename-timeline',
        label: 'Rename Timeline',
        icon: 'edit',
        hidden: !hasRenameTimeline,
        onClick: () => onRenameTimeline?.(group.rootFile),
      },
      {
        id: 'focus-tree',
        label: 'Show in Timelines',
        icon: 'timeline',
        onClick: () => onFocusGroupOnTree?.(group),
      },
      {
        id: 'select-leaves',
        label: 'Select Endpoints',
        icon: 'selectAll',
        onClick: () => onSelectGroupLeaves?.(group),
      },
      {
        id: 'remove-group-duplicates',
        label: 'Remove Duplicate Branches',
        icon: 'deduplicate',
        disabled: Boolean(group.totalChats < 2 || busyBulkAction || loadingChat),
        hidden: !hasRemoveDuplicateBranches,
        onClick: () => onRemoveGroupDuplicates?.(group),
      },
      {
        id: 'clean-group-dead-ends',
        label: 'Clean Dead-End Branches',
        icon: 'cleanBranches',
        disabled: Boolean(group.totalChats < 2 || busyBulkAction || loadingChat),
        hidden: !hasCleanDeadEndBranches,
        onClick: () => onCleanGroupDeadEnds?.(group),
      },
      { id: 'div-group-danger', divider: true },
      {
        id: 'delete-timeline',
        label:
          group.totalChats > 1
            ? `Delete Timeline (${group.totalChats} files)`
            : 'Delete Timeline',
        icon: 'trash',
        danger: true,
        onClick: () => onRequestDeleteTimeline?.(group),
      },
    ],
    [
      group,
      busyBulkAction,
      loadingChat,
      hasRenameTimeline,
      hasRemoveDuplicateBranches,
      hasCleanDeadEndBranches,
      onRenameTimeline,
      onFocusGroupOnTree,
      onSelectGroupLeaves,
      onRemoveGroupDuplicates,
      onCleanGroupDeadEnds,
      onMergeLegacyBranches,
      onRequestDeleteTimeline,
    ],
  );
  const handleHeadClick = useCallback(
    (e) => {
      if (e.target.closest('.bb-tl-group-card__actions, .bb-kebab-menu')) {
        return;
      }
      onToggleCollapse?.(group.rootFile);
    },
    [group.rootFile, onToggleCollapse],
  );

  const handleRenameClick = useCallback(
    (e) => {
      e.stopPropagation();
      onRenameTimeline?.(group.rootFile);
    },
    [group.rootFile, onRenameTimeline],
  );

  return (
    <section
      ref={sectionRef}
      className={[
        'bb-tl-group-card',
        group.containsActiveChat ? 'has-active' : '',
        isCollapsed ? 'is-collapsed' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      style={{ '--bb-tl-family-color': group.familyColor }}
    >
      <div className="bb-tl-group-card__head" onClick={handleHeadClick}>
        <span className="bb-tl-group-card__swatch" />
        <div className="bb-tl-group-card__title-wrap">
          <Tooltip content={group.rootFile} mono>
            <span className="bb-tl-group-card__title">{group.title}</span>
          </Tooltip>
          <span className="bb-tl-group-card__stats">{statsLabel}</span>
        </div>
        <Icon name="chevronDown" size={15} className="bb-tl-group-card__chevron" />
        <div className="bb-tl-group-card__actions">
          {!isMobile && hasRenameTimeline && (
            <Button
              variant="b2"
              size="sm"
              icon="edit"
              title="Rename timeline"
              aria-label={`Rename timeline ${group.title}`}
              onClick={handleRenameClick}
            />
          )}
          <KebabMenu size="sm" title="Timeline actions" getItems={getGroupKebabItems} />
        </div>
      </div>

      {!isCollapsed && (
        <div
          className="bb-tl-group-card__branches"
          style={{
            paddingTop: `${topPadPx}px`,
            paddingBottom: `${bottomPadPx}px`,
          }}
        >
          {slicedBranches.map((branch) => {
            const isCheckpoint = Boolean(branch.isCheckpointRow);
            const rowKey = isCheckpoint ? branch.rowKey : branch.fileName;
            const ownerFile = isCheckpoint ? branch.parentFileName : branch.fileName;
            const isOwnerActive = ownerFile === activeChatFileInGroup;
            const isCurrentCheckpoint = Boolean(
              isCheckpoint &&
                isOwnerActive &&
                (activeCheckpointIdInGroup
                  ? branch.checkpoint?.id === activeCheckpointIdInGroup
                  : branch.isMatchedByActiveHead),
            );
            return (
              <TimelineLeafRow
                key={rowKey}
                branch={branch}
                totalChatsInGroup={group.totalChats}
                isActive={
                  isCheckpoint
                    ? isOwnerActive
                    : ownerFile === activeChatFileInGroup && !activeCheckpointIdInGroup
                }
                isCurrentCheckpoint={isCurrentCheckpoint}
                isFocusedOnTree={
                  !isCheckpoint && timelinesOpen && branch.fileName === focusedTreeFileInGroup
                }
                multiSelectActive={multiSelectActive}
                isSelected={
                  Boolean(
                    !isCheckpoint && multiSelectActive && selectedFilesSet?.has(branch.fileName),
                  )
                }
                timelinesOpen={timelinesOpen}
                characterName={characterName}
                characterAvatarUrl={characterAvatarUrl}
                characterInitials={characterInitials}
                personaName={personaName}
                personaAvatarUrl={personaAvatarUrl}
                onPrimaryClick={onRowPrimaryClick}
                onRowDoubleClick={onRowDoubleClick}
                onRowEnterKey={onRowEnterKey}
                onBranchChat={onRowBranch}
                onRenameBranch={hasRenameBranch ? onRowRename : null}
                onStartSelectBranch={onRowStartSelect}
                onRequestDeleteBranch={onRowRequestDelete}
                onSelectCheckpoint={onSelectCheckpoint}
                onRenameCheckpoint={onRenameCheckpoint}
                onRemoveCheckpoint={onRemoveCheckpoint}
              />
            );
          })}
        </div>
      )}
    </section>
  );
}

function areGroupCardPropsEqual(prev, next) {
  if (
    prev.group !== next.group ||
    prev.isCollapsed !== next.isCollapsed ||
    prev.startIndex !== next.startIndex ||
    prev.endIndex !== next.endIndex ||
    prev.topPadPx !== next.topPadPx ||
    prev.bottomPadPx !== next.bottomPadPx ||
    prev.activeChatFileInGroup !== next.activeChatFileInGroup ||
    prev.activeCheckpointIdInGroup !== next.activeCheckpointIdInGroup ||
    prev.focusedTreeFileInGroup !== next.focusedTreeFileInGroup ||
    prev.multiSelectActive !== next.multiSelectActive ||
    prev.timelinesOpen !== next.timelinesOpen ||
    prev.isMobile !== next.isMobile ||
    prev.characterName !== next.characterName ||
    prev.characterAvatarUrl !== next.characterAvatarUrl ||
    prev.characterInitials !== next.characterInitials ||
    prev.personaName !== next.personaName ||
    prev.personaAvatarUrl !== next.personaAvatarUrl ||
    prev.busyBulkAction !== next.busyBulkAction ||
    prev.loadingChat !== next.loadingChat ||
    prev.hasRenameTimeline !== next.hasRenameTimeline ||
    prev.hasRenameBranch !== next.hasRenameBranch ||
    prev.hasRemoveDuplicateBranches !== next.hasRemoveDuplicateBranches ||
    prev.hasCleanDeadEndBranches !== next.hasCleanDeadEndBranches ||
    prev.onMergeLegacyBranches !== next.onMergeLegacyBranches
  ) {
    return false;
  }

  if (next.multiSelectActive && prev.selectedFilesSet !== next.selectedFilesSet) {
    const rows = next.group.visibleRows;
    const end = Math.min(rows.length, next.endIndex);
    for (let i = next.startIndex; i < end; i += 1) {
      if (rows[i]?.isCheckpointRow) continue;
      const f = rows[i].fileName;
      if (Boolean(prev.selectedFilesSet?.has(f)) !== Boolean(next.selectedFilesSet?.has(f))) {
        return false;
      }
    }
  }

  return true;
}

export const TimelineGroupCard = memo(TimelineGroupCardInner, areGroupCardPropsEqual);

