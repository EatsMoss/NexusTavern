import React, { memo, useCallback, useMemo, useRef, useLayoutEffect } from 'react';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { Button } from '../../atoms/Button/Button.jsx';
import { Tooltip } from '../../atoms/Tooltip/Tooltip.jsx';
import { KebabMenu } from '../../molecules/KebabMenu/KebabMenu.jsx';
import { TimelineLeafRow } from './TimelineLeafRow.jsx';
import { TimelineStartPreview } from './TimelineStartPreview.jsx';
import { TL_BRANCH_WINDOW_THRESHOLD } from './timelineBranchWindow.js';

function TimelineGroupCardInner({
  group,
  chatCardId,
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
  onRemoveGroupDuplicates,
  onCleanGroupDeadEnds,
  onMergeLegacyBranches,
  onRequestDeleteTimeline,
  onRowPrimaryClick,
  onRowDoubleClick,
  onRowEnterKey,
  onRowBranch,
  onSelectBranch,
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
  const totalBranches = group.totalBranches || 0;
  const canMeasureWholeCard = isCollapsed || rowsCount <= TL_BRANCH_WINDOW_THRESHOLD;

  useLayoutEffect(() => {
    if (!canMeasureWholeCard || !onMeasureHeight) return;
    const el = sectionRef.current;
    if (!el) return;
    const h = el.offsetHeight;
    if (h > 0) {
      onMeasureHeight(group.rootFile, isCollapsed, h);
    }
  }, [canMeasureWholeCard, group.rootFile, isCollapsed, rowsCount, totalCheckpoints, totalBranches, group.startPreview, group.introTitle, onMeasureHeight]);

  const statsLabel = useMemo(() => {
    const parts = [];
    if (group.startedDateLabel) {
      parts.push(`Started ${group.startedDateLabel}`);
    }
    const totalSaves = totalCheckpoints + totalBranches + Math.max(0, group.totalLeafBranches - 1);
    if (totalSaves > 0) {
      parts.push(`${totalSaves} ${totalSaves === 1 ? 'save' : 'saves'}`);
    }
    return parts.join(' · ') || 'Active story';
  }, [group.startedDateLabel, group.totalLeafBranches, totalCheckpoints, totalBranches]);

  const showStartBlock = useMemo(() => {
    if (isCollapsed) return false;
    const hasDistinctIntro = Boolean(group.introTitle && group.introTitle !== group.title);
    const hasStartExcerpt =
      Boolean(group.startPreview) &&
      (Number(group.rootNode?.messageCount || 0) > 1 || hasDistinctIntro);
    return hasDistinctIntro || hasStartExcerpt;
  }, [isCollapsed, group.introTitle, group.title, group.startPreview, group.rootNode?.messageCount]);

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
        id: 'rename-timeline',
        label: 'Rename Story',
        icon: 'edit',
        hidden: !hasRenameTimeline,
        onClick: () => onRenameTimeline?.(group.rootFile),
      },
      {
        id: 'duplicate-story',
        label: 'Duplicate Story',
        icon: 'copy',
        hidden: !onRowBranch,
        onClick: () => onRowBranch?.(activeChatFileInGroup || group.leafNodes?.[0]?.fileName || group.rootFile),
      },
      {
        id: 'focus-tree',
        label: 'Open Timeline Graph',
        icon: 'timeline',
        onClick: () => onFocusGroupOnTree?.(group),
      },
      {
        id: 'merge-legacy',
        label: 'Merge Legacy Files',
        icon: 'codeBranch',
        hidden: !onMergeLegacyBranches || group.totalChats < 2,
        disabled: busyBulkAction || loadingChat,
        onClick: () => onMergeLegacyBranches?.({ rootFile: group.rootFile }),
      },
      {
        id: 'remove-group-duplicates',
        label: 'Remove Duplicate Files',
        icon: 'deduplicate',
        disabled: Boolean(group.totalChats < 2 || busyBulkAction || loadingChat),
        hidden: !hasRemoveDuplicateBranches || group.totalChats < 2,
        onClick: () => onRemoveGroupDuplicates?.(group),
      },
      {
        id: 'clean-group-dead-ends',
        label: 'Clean Dead-End Files',
        icon: 'cleanBranches',
        disabled: Boolean(group.totalChats < 2 || busyBulkAction || loadingChat),
        hidden: !hasCleanDeadEndBranches || group.totalChats < 2,
        onClick: () => onCleanGroupDeadEnds?.(group),
      },
      { id: 'div-group-danger', divider: true },
      {
        id: 'delete-timeline',
        label:
          group.totalChats > 1
            ? `Delete Story (${group.totalChats} files)`
            : 'Delete Story',
        icon: 'trash',
        danger: true,
        onClick: () => onRequestDeleteTimeline?.(group),
      },
    ],
    [
      group,
      activeChatFileInGroup,
      busyBulkAction,
      loadingChat,
      hasRenameTimeline,
      hasRemoveDuplicateBranches,
      hasCleanDeadEndBranches,
      onRenameTimeline,
      onRowBranch,
      onFocusGroupOnTree,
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
    >
      <div className="bb-tl-group-card__head" onClick={handleHeadClick}>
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
              title="Rename story"
              aria-label={`Rename story ${group.title}`}
              onClick={handleRenameClick}
            />
          )}
          <KebabMenu size="sm" title="Story actions" getItems={getGroupKebabItems} />
        </div>
      </div>

      {showStartBlock && (
        <TimelineStartPreview key={`${chatCardId}:${group.rootFile}`} group={group} chatCardId={chatCardId} />
      )}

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
            const isAutoBranch = Boolean(branch.isBranchRow);
            const isNested = isCheckpoint || isAutoBranch;
            const rowKey = isNested ? branch.rowKey : branch.fileName;
            const ownerFile = isNested ? branch.parentFileName : branch.fileName;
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
                  isNested
                    ? isOwnerActive
                    : ownerFile === activeChatFileInGroup && !activeCheckpointIdInGroup
                }
                isCurrentCheckpoint={isCurrentCheckpoint}
                isFocusedOnTree={
                  !isNested && timelinesOpen && branch.fileName === focusedTreeFileInGroup
                }
                multiSelectActive={multiSelectActive}
                isSelected={
                  Boolean(
                    !isNested && multiSelectActive && selectedFilesSet?.has(branch.fileName),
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
                onSelectBranch={onSelectBranch}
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
    prev.chatCardId !== next.chatCardId ||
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
    prev.onMergeLegacyBranches !== next.onMergeLegacyBranches ||
    prev.onSelectBranch !== next.onSelectBranch
  ) {
    return false;
  }

  if (next.multiSelectActive && prev.selectedFilesSet !== next.selectedFilesSet) {
    const rows = next.group.visibleRows;
    const end = Math.min(rows.length, next.endIndex);
    for (let i = next.startIndex; i < end; i += 1) {
      if (rows[i]?.isCheckpointRow || rows[i]?.isBranchRow) continue;
      const f = rows[i].fileName;
      if (Boolean(prev.selectedFilesSet?.has(f)) !== Boolean(next.selectedFilesSet?.has(f))) {
        return false;
      }
    }
  }

  return true;
}

export const TimelineGroupCard = memo(TimelineGroupCardInner, areGroupCardPropsEqual);

