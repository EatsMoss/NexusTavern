import React, { memo, useMemo, useCallback } from 'react';
import { cleanChatPreview, formatShortChatDate } from '@core/chats/timelineForest.js';
import { Badge } from '../../atoms/Badge/Badge.jsx';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { Checkbox } from '../../atoms/Checkbox/Checkbox.jsx';
import { Tooltip } from '../../atoms/Tooltip/Tooltip.jsx';
import { AvatarStack } from '../../molecules/AvatarStack/AvatarStack.jsx';
import { KebabMenu } from '../../molecules/KebabMenu/KebabMenu.jsx';

function TimelineCheckpointRow({
  row,
  isChatActive = false,
  isCurrentCheckpoint = false,
  multiSelectActive = false,
  onSelectCheckpoint,
  onRenameCheckpoint,
  onRemoveCheckpoint,
}) {
  const cp = row.checkpoint;
  const parentFileName = row.parentFileName;
  const dateLabel = useMemo(
    () =>
      row.shortDateLabel ||
      formatShortChatDate({
        sortTimestampMs: cp?.createdAt || 0,
        lastSendDate: cp?.sendDate || '',
      }),
    [row.shortDateLabel, cp?.createdAt, cp?.sendDate],
  );
  const preview = useMemo(
    () =>
      typeof row.cleanedPreview === 'string'
        ? row.cleanedPreview
        : cleanChatPreview(cp?.preview || ''),
    [row.cleanedPreview, cp?.preview],
  );

  const getKebabItems = useCallback(
    () => [
      {
        id: 'jump-checkpoint',
        label: 'Load Save',
        icon: 'flag',
        hidden: !onSelectCheckpoint,
        onClick: () => onSelectCheckpoint?.(parentFileName, cp.id),
      },
      {
        id: 'rename-checkpoint',
        label: 'Rename Save',
        icon: 'edit',
        hidden: !onRenameCheckpoint,
        onClick: () => onRenameCheckpoint?.(parentFileName, cp),
      },
      {
        id: 'remove-checkpoint',
        label: 'Remove Save',
        icon: 'trash',
        danger: true,
        hidden: !onRemoveCheckpoint,
        onClick: () => onRemoveCheckpoint?.(parentFileName, cp.id),
      },
    ],
    [parentFileName, cp, onSelectCheckpoint, onRenameCheckpoint, onRemoveCheckpoint],
  );

  const handleActivate = useCallback(
    (e) => {
      if (multiSelectActive) return;
      if (e?.target?.closest?.('.bb-tl-leaf-item__actions, .bb-kebab-menu')) return;
      onSelectCheckpoint?.(parentFileName, cp.id);
    },
    [multiSelectActive, onSelectCheckpoint, parentFileName, cp.id],
  );

  const handleKeyDown = useCallback(
    (e) => {
      if (multiSelectActive) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onSelectCheckpoint?.(parentFileName, cp.id);
      }
    },
    [multiSelectActive, onSelectCheckpoint, parentFileName, cp.id],
  );

  const isForkCheckpoint = cp?.kind === 'merged-fork';
  const checkpointDisplayName =
    cp?.autoTitle && cp?.labelSource !== 'manual'
      ? `${cp.autoTitle} (${cp.label})`
      : cp.label;

  return (
    <Tooltip content={`Save "${checkpointDisplayName}" · Message #${cp.messageIndex + 1}\nClick to jump here`}>
      <div
        role="button"
        tabIndex={multiSelectActive ? -1 : 0}
        className={[
          'bb-tl-leaf-item',
          'bb-tl-leaf-item--checkpoint',
          isCurrentCheckpoint ? 'is-active' : '',
          multiSelectActive ? 'is-disabled-in-select' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        onClick={handleActivate}
        onKeyDown={handleKeyDown}
      >
        <div className="bb-tl-checkpoint-marker" aria-hidden="true">
          <span className="bb-tl-checkpoint-marker__icon">
            <Icon name={isForkCheckpoint ? 'codeBranch' : 'flag'} size={13} />
          </span>
        </div>

        <div className="bb-tl-leaf-item__body">
          <div className="bb-tl-leaf-item__top">
            <div className="bb-tl-leaf-item__name-row">
              <span className="bb-tl-leaf-item__name">{checkpointDisplayName}</span>
            </div>

            {!multiSelectActive && (
              <div className="bb-tl-leaf-item__actions">
                <KebabMenu size="sm" title="Save actions" getItems={getKebabItems} />
              </div>
            )}
          </div>

          <div className="bb-tl-leaf-item__badges">
            <Badge size="xs" mono variant="neutral">
              #{cp.messageIndex + 1}
            </Badge>
            {isCurrentCheckpoint ? (
              <Badge size="xs" variant="tonal">
                Current
              </Badge>
            ) : isChatActive && cp.isActivePath ? (
              <Badge size="xs" variant="outlined">
                In History
              </Badge>
            ) : null}
            {cp.speakerName && (
              <span className="bb-tl-leaf-item__meta">{cp.speakerName}</span>
            )}
            {dateLabel && <span className="bb-tl-leaf-item__meta">{dateLabel}</span>}
          </div>

          {preview && <div className="bb-tl-leaf-item__preview">{preview}</div>}
        </div>
      </div>
    </Tooltip>
  );
}

function TimelineAutoBranchRow({
  row,
  multiSelectActive = false,
  onSelectBranch,
}) {
  const br = row.autoBranch;
  const parentFileName = row.parentFileName;
  const dateLabel = useMemo(
    () => row.shortDateLabel || formatShortChatDate({ lastSendDate: br?.sendDate || '' }),
    [row.shortDateLabel, br?.sendDate],
  );
  const preview = useMemo(
    () =>
      typeof row.cleanedPreview === 'string'
        ? row.cleanedPreview
        : cleanChatPreview(br?.preview || ''),
    [row.cleanedPreview, br?.preview],
  );

  const handleActivate = useCallback(
    (e) => {
      if (multiSelectActive) return;
      if (e?.target?.closest?.('.bb-tl-leaf-item__actions, .bb-kebab-menu')) return;
      onSelectBranch?.(parentFileName, br.path);
    },
    [multiSelectActive, onSelectBranch, parentFileName, br.path],
  );

  const handleKeyDown = useCallback(
    (e) => {
      if (multiSelectActive) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onSelectBranch?.(parentFileName, br.path);
      }
    },
    [multiSelectActive, onSelectBranch, parentFileName, br.path],
  );

  const branchBaseLabel = `Branch from #${br.forkMessageIndex + 1}`;
  const branchDisplayName = br.title ? `${br.title} (${branchBaseLabel})` : branchBaseLabel;

  return (
    <Tooltip
      content={`${branchDisplayName} (${br.totalMessages} messages)\nClick to return to this branch`}
    >
      <div
        role="button"
        tabIndex={multiSelectActive ? -1 : 0}
        className={[
          'bb-tl-leaf-item',
          'bb-tl-leaf-item--checkpoint',
          'bb-tl-leaf-item--auto-branch',
          multiSelectActive ? 'is-disabled-in-select' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        onClick={handleActivate}
        onKeyDown={handleKeyDown}
      >
        <div className="bb-tl-checkpoint-marker bb-tl-checkpoint-marker--branch" aria-hidden="true">
          <span className="bb-tl-checkpoint-marker__icon">
            <Icon name="codeBranch" size={13} />
          </span>
        </div>

        <div className="bb-tl-leaf-item__body">
          <div className="bb-tl-leaf-item__top">
            <div className="bb-tl-leaf-item__name-row">
              <span className="bb-tl-leaf-item__name">
                {branchDisplayName}
              </span>
            </div>
          </div>

          <div className="bb-tl-leaf-item__badges">
            <Badge size="xs" variant="outlined">
              Auto-Save
            </Badge>
            <span className="bb-tl-leaf-item__meta">{br.totalMessages} msgs</span>
            {dateLabel && <span className="bb-tl-leaf-item__meta">{dateLabel}</span>}
          </div>

          {preview && <div className="bb-tl-leaf-item__preview">{preview}</div>}
        </div>
      </div>
    </Tooltip>
  );
}

function TimelineLeafRowInner(props) {
  if (props.branch?.isCheckpointRow) {
    return (
      <TimelineCheckpointRow
        row={props.branch}
        isChatActive={props.isActive}
        isCurrentCheckpoint={props.isCurrentCheckpoint}
        multiSelectActive={props.multiSelectActive}
        onSelectCheckpoint={props.onSelectCheckpoint}
        onRenameCheckpoint={props.onRenameCheckpoint}
        onRemoveCheckpoint={props.onRemoveCheckpoint}
      />
    );
  }
  if (props.branch?.isBranchRow) {
    return (
      <TimelineAutoBranchRow
        row={props.branch}
        multiSelectActive={props.multiSelectActive}
        onSelectBranch={props.onSelectBranch}
      />
    );
  }
  return <TimelineChatLeafRow {...props} />;
}

function TimelineChatLeafRow({
  branch,
  totalChatsInGroup = 1,
  isActive = false,
  isFocusedOnTree = false,
  multiSelectActive = false,
  isSelected = false,
  timelinesOpen = false,
  characterName = 'Character',
  characterAvatarUrl = null,
  characterInitials = 'CH',
  personaName = 'User',
  personaAvatarUrl = null,
  onPrimaryClick,
  onRowDoubleClick,
  onRowEnterKey,
  onRenameBranch,
  onStartSelectBranch,
  onRequestDeleteBranch,
}) {
  const dateLabel = useMemo(
    () => branch.shortDateLabel || formatShortChatDate(branch),
    [branch],
  );
  const preview = useMemo(
    () =>
      typeof branch.cleanedPreview === 'string'
        ? branch.cleanedPreview
        : cleanChatPreview(branch.lastPreview),
    [branch.cleanedPreview, branch.lastPreview],
  );

  const cardCharacterAvatar = branch.characterAvatarUrl || characterAvatarUrl;
  const cardPersonaAvatar = branch.personaAvatarMissing
    ? null
    : branch.personaAvatarUrl || personaAvatarUrl;
  const cardPersonaName = branch.personaName || personaName || 'User';
  const cardPersonaInitials = String(cardPersonaName).slice(0, 2).toUpperCase();

  const avatarItems = useMemo(
    () => [
      {
        id: `char-${branch.fileName}`,
        name: characterName || 'Character',
        avatarUrl: cardCharacterAvatar,
        initials: characterInitials || 'CH',
      },
      {
        id: `persona-${branch.fileName}`,
        kind: 'persona',
        name: cardPersonaName,
        avatarUrl: cardPersonaAvatar,
        initials: cardPersonaInitials,
      },
    ],
    [
      branch.fileName,
      characterName,
      cardCharacterAvatar,
      characterInitials,
      cardPersonaName,
      cardPersonaAvatar,
      cardPersonaInitials,
    ],
  );

  const hasSavedPoints =
    (Array.isArray(branch.checkpoints) && branch.checkpoints.length > 0) ||
    (Array.isArray(branch.branches) && branch.branches.length > 0);
  const hasCustomBranchTitle = Boolean(branch.customTitle);
  const displayBranchTitle =
    totalChatsInGroup === 1
      ? isActive
        ? 'Playing Now'
        : 'Continue Story'
      : hasCustomBranchTitle
        ? branch.customTitle
        : branch.branchLabel
          ? `Saved ${branch.branchLabel}`
          : 'Main Story';

  const getRowKebabItems = useCallback(
    () => [
      {
        id: 'rename',
        label: 'Rename Story',
        icon: 'edit',
        hidden: !onRenameBranch,
        onClick: () => onRenameBranch?.(branch.fileName),
      },
      {
        id: 'select',
        label: 'Select',
        icon: 'selectAll',
        onClick: () => onStartSelectBranch?.(branch.fileName),
      },
      {
        id: 'delete',
        label: 'Delete Chat',
        icon: 'trash',
        danger: true,
        onClick: () => onRequestDeleteBranch?.(branch.fileName),
      },
    ],
    [
      branch.fileName,
      onRenameBranch,
      onStartSelectBranch,
      onRequestDeleteBranch,
    ],
  );

  const handleClick = useCallback(
    (e) => {
      if (e.target.closest('.bb-tl-leaf-item__actions, .bb-kebab-menu')) {
        return;
      }
      onPrimaryClick?.(branch.fileName, e);
    },
    [branch.fileName, onPrimaryClick],
  );

  const handleDoubleClick = useCallback(
    (e) => {
      if (e.target.closest('.bb-tl-leaf-item__actions, .bb-kebab-menu')) {
        return;
      }
      onRowDoubleClick?.(branch.fileName, e);
    },
    [branch.fileName, onRowDoubleClick],
  );

  const handleKeyDown = useCallback(
    (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        onRowEnterKey?.(branch.fileName);
      } else if (e.key === ' ') {
        e.preventDefault();
        onPrimaryClick?.(branch.fileName, e);
      }
    },
    [branch.fileName, onRowEnterKey, onPrimaryClick],
  );

  return (
    <Tooltip
      content={
        timelinesOpen
          ? `${branch.fileName}\nClick: Focus on tree • Double-click: Open chat`
          : branch.fileName
      }
    >
      <div
        role="button"
        tabIndex={0}
        className={[
          'bb-tl-leaf-item',
          isActive ? 'is-active' : '',
          isFocusedOnTree ? 'is-focused-on-tree' : '',
          isSelected ? 'is-selected' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        onClick={handleClick}
        onDoubleClick={handleDoubleClick}
        onKeyDown={handleKeyDown}
      >
      <AvatarStack
        size={32}
        overlap={0.35}
        cutoutGapPx={1.75}
        className="bb-tl-leaf-item__avatar-stack"
        items={avatarItems}
      />

      <div className="bb-tl-leaf-item__body">
        <div className="bb-tl-leaf-item__top">
          <div className="bb-tl-leaf-item__name-row">
            <Icon name={branch.depth > 0 ? 'codeBranch' : 'comments'} size={12} />
            <span className="bb-tl-leaf-item__name">{displayBranchTitle}</span>
          </div>

          {multiSelectActive ? (
            <Checkbox variant="overlay" checked={isSelected} interactive={false} />
          ) : (
            <div className="bb-tl-leaf-item__actions">
              <KebabMenu size="sm" title="Branch actions" getItems={getRowKebabItems} />
            </div>
          )}
        </div>

        <div className="bb-tl-leaf-item__badges">
          {isActive ? (
            <Badge size="xs" variant="tonal">
              Active
            </Badge>
          ) : hasSavedPoints ? (
            <Badge size="xs" variant="outlined">
              Latest
            </Badge>
          ) : null}
          {branch.messageCount != null && (
            <span className="bb-tl-leaf-item__meta">{branch.messageCount} msgs</span>
          )}
          <span className="bb-tl-leaf-item__meta">{dateLabel}</span>
        </div>

        {preview && <div className="bb-tl-leaf-item__preview">{preview}</div>}
      </div>
      </div>
    </Tooltip>
  );
}

export const TimelineLeafRow = memo(TimelineLeafRowInner);
