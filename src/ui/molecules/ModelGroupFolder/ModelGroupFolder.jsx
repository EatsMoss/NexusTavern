import React, { useEffect, useState } from 'react';
import { Input } from '@ui/atoms/Input/Input.jsx';
import { CollapsibleTreeGroup } from '@ui/molecules/CollapsibleTreeGroup/CollapsibleTreeGroup.jsx';
import { SelectionIndicator } from '@ui/atoms/SelectionIndicator/SelectionIndicator.jsx';
import { MODEL_GROUP_LIMITS } from '@core/api-hub/modelGroups.js';
import './ModelGroupFolder.css';

/**
 * ModelGroupFolder — one user-defined Model Group rendered as a collapsible group row.
 *
 * The group is a first-class generation target next to a single model: clicking the header
 * selects the whole group (Model Failover then walks its members in order), clicking a member
 * inside selects only that model. Members arrive as `children` so the caller keeps ownership of
 * the model-row visuals it already uses for the rest of the list.
 *
 * There is no per-group switch: the group is used by clicking it, so the row carries only the
 * selection ring, the chevron, the name, the member count and the rename/delete kebab.
 *
 * The row is built on `CollapsibleTreeGroup`, so chevron, count badge and kebab come from the
 * shared kit instead of being re-implemented here.
 */
export function ModelGroupFolder({
  group = null,
  modelCount = 0,
  selected = false,
  open = true,
  busy = false,
  onToggleOpen,
  onSelect,
  onRename,
  onDelete,
  children,
  className = '',
}) {
  const [renaming, setRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');

  // A group can be renamed away from the list (rename in another pane), so the draft resyncs
  // whenever the stored label changes while the row is not being edited.
  useEffect(() => {
    if (!renaming) setRenameDraft(group?.label || '');
  }, [group?.label, renaming]);

  if (!group) return null;

  const submitRename = () => {
    const clean = renameDraft.trim();
    setRenaming(false);
    if (!clean || clean === group.label) return;
    onRename?.(clean);
  };

  const titleSlot = renaming ? (
    // `data-bb-nodrag` is the tree group's own guard for "not a header click", so editing the
    // label never selects the folder or closes the pane by accident.
    <span className="bb-model-group-folder__rename" data-bb-nodrag="1">
      <Input
        size="sm"
        autoFocus
        value={renameDraft}
        maxLength={MODEL_GROUP_LIMITS.maxLabelLength}
        aria-label="Group name"
        onChange={(e) => setRenameDraft(e.target.value)}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') {
            e.preventDefault();
            submitRename();
          }
          if (e.key === 'Escape') {
            e.preventDefault();
            setRenaming(false);
            setRenameDraft(group.label);
          }
        }}
        onBlur={submitRename}
      />
    </span>
  ) : (
    <span className="bb-model-group-folder__title">
      <span className="bb-model-group-folder__name">{group.label}</span>
    </span>
  );

  return (
    <CollapsibleTreeGroup
      variant="folder"
      title={group.label}
      titleSlot={titleSlot}
      icon="layers"
      indicator={selected ? <SelectionIndicator selected={selected} size="sm" /> : null}
      count={modelCount}
      open={open}
      selected={selected}
      selectTooltip="Use this group as the target — retry its models until one responds"
      onToggleOpen={onToggleOpen}
      onSelect={onSelect}
      controlsDisabled={busy}
      kebabItems={[
        {
          label: 'Rename',
          icon: 'edit',
          onClick: () => {
            setRenameDraft(group.label);
            setRenaming(true);
          },
        },
        {
          label: 'Delete group',
          icon: 'trash',
          danger: true,
          onClick: () => onDelete?.(),
        },
      ]}
      kebabTitle={group.label}
      className={['bb-model-group-folder', renaming ? 'is-renaming' : '', className]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="bb-model-group-folder__members">{children}</div>
    </CollapsibleTreeGroup>
  );
}
