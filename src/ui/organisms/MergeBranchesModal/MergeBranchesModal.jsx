import React, { useState } from 'react';
import { Modal } from '../Modal/Modal.jsx';
import { Button } from '../../atoms/Button/Button.jsx';
import { Badge } from '../../atoms/Badge/Badge.jsx';
import { OverlayScrollArea } from '../../atoms/OverlayScrollArea/OverlayScrollArea.jsx';
import { SettingsGroup, SettingsCard } from '../../molecules/SettingsCard/SettingsCard.jsx';
import { ToggleGroup } from '../../molecules/ToggleGroup/ToggleGroup.jsx';
import { EmptyState } from '../../molecules/EmptyState/EmptyState.jsx';
import './MergeBranchesModal.css';

const MODES = [
  { value: 'archive', label: 'Archive Backup' },
  { value: 'delete', label: 'Delete Immediately' },
];

export function MergeBranchesModal({ open = false, plan, busy = false, onClose, onConfirm }) {
  const [mode, setMode] = useState('archive');
  const groups = plan?.mergeGroups || [];
  return (
    <Modal open={open} title="Merge Legacy Branches" subtitle={plan?.scopeTitle || 'Convert file branches into swipe continuations'}
      icon="codeBranch" width={600} onClose={() => !busy && onClose?.()}
      footer={<><Button variant="b1" emphasis="outlined" disabled={busy} onClick={onClose}>Cancel</Button>
        <Button variant={mode === 'delete' ? 'b4' : 'b1'} disabled={busy || !groups.length}
          onClick={() => onConfirm?.(mode)}>{busy ? 'Merging...' : 'Merge Branches'}</Button></>}>
      <div className="bb-merge-branches">
        <SettingsGroup spacing="compact"><SettingsCard title="Original files" description={mode === 'archive'
          ? 'Keep original files in Legacy Branch Backups before replacing chats.'
          : 'Absorbed files will be deleted without a legacy archive. This cannot be undone from this dialog.'}
          control={<ToggleGroup title="Original file handling" size="sm" options={MODES.map((option) => ({ ...option, disabled: busy }))} value={mode} onChange={setMode} />} /></SettingsGroup>
        <OverlayScrollArea className="bb-merge-branches__scroll">
          {groups.length === 0 && <EmptyState compact icon="codeBranch" title="No branches to merge" description="No compatible legacy file branches were found." />}
          {groups.map((group) => <section className="bb-merge-branches__group" key={group.targetFile}>
            <strong>{group.timelineTitle || group.targetTitle}</strong>
            <span className="bb-merge-branches__file">Target: {group.targetFile}</span>
            <div><Badge counter variant="tonal" size="sm">{group.estimatedForkCount} forks</Badge>{' '}
              <Badge counter variant="tonal" size="sm">{group.estimatedCheckpointCount} checkpoints</Badge></div>
            <span className="bb-merge-branches__file">Active path: {group.activeSourceFile}</span>
            {(group.absorbedBranches || []).map((branch) => <div key={branch.fileName} className="bb-merge-branches__file">
              {branch.displayTitle || branch.fileName} · {branch.messageCount} messages
            </div>)}
          </section>)}
          {(plan?.keptSeparate || []).length > 0 && <section className="bb-merge-branches__group">
            <strong>Kept separate</strong>
            {plan.keptSeparate.map((chat) => <div key={chat.fileName} className="bb-merge-branches__file">
              {chat.displayTitle || chat.fileName} · {chat.reason === 'rule-a-root-mismatch' ? 'Different first message'
                : chat.reason === 'rule-b-role-mismatch' ? 'Different message role' : chat.reason === 'already-migrated' ? 'Already migrated' : 'Independent chat'}
            </div>)}
          </section>}
        </OverlayScrollArea>
      </div>
    </Modal>
  );
}