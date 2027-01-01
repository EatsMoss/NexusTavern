import React from 'react';
import { cleanChatPreview } from '@core/chats/timelineForest.js';
import { Badge } from '../../atoms/Badge/Badge.jsx';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { Button } from '../../atoms/Button/Button.jsx';
import { Tooltip } from '../../atoms/Tooltip/Tooltip.jsx';
import { OverlayScrollArea } from '../../atoms/OverlayScrollArea/OverlayScrollArea.jsx';
import { Modal } from '../Modal/Modal.jsx';
import './DuplicateBranchesModal.css';

/**
 * DuplicateBranchesModal — Reusable M3 confirmation & inspection dialog
 * displaying 100%-identical `.jsonl` branches slated for removal alongside
 * the canonical branch that will be preserved.
 */
export function DuplicateBranchesModal({
  open = false,
  plan = null,
  busy = false,
  onClose,
  onConfirm,
}) {
  const duplicateCount = Number(plan?.duplicateCount) || 0;
  const groups = Array.isArray(plan?.duplicateGroups) ? plan.duplicateGroups : [];
  const reparentCount = Array.isArray(plan?.reparents) ? plan.reparents.length : 0;

  return (
    <Modal
      open={Boolean(open && plan && duplicateCount > 0)}
      onClose={() => !busy && onClose?.()}
      title="Remove Duplicate Branches"
      subtitle={
        plan?.scopeTitle
          ? `Timeline "${plan.scopeTitle}"${reparentCount > 0 ? ` · ${reparentCount} child branches re-linked` : ''}`
          : reparentCount > 0
            ? `${reparentCount} child ${reparentCount === 1 ? 'branch' : 'branches'} will be safely re-linked`
            : '100% identical branches (primary branch is kept)'
      }
      badge={
        <Badge counter variant="tonal" size="sm" mono>
          {duplicateCount} {duplicateCount === 1 ? 'duplicate' : 'duplicates'}
        </Badge>
      }
      icon="deduplicate"
      width={480}
      footer={
        <>
          <Button
            variant="b1"
            emphasis="outlined"
            disabled={busy}
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button
            variant="b4"
            icon="trash"
            disabled={busy || duplicateCount === 0}
            onClick={onConfirm}
          >
            {busy
              ? 'Removing...'
              : `Remove ${duplicateCount} ${duplicateCount === 1 ? 'Duplicate' : 'Duplicates'}`}
          </Button>
        </>
      }
    >
      {plan && (
        <div className="bb-dup-modal">
          <OverlayScrollArea className="bb-dup-modal__scroll">
            <div className="bb-dup-modal__groups">
              {groups.map((grp) => {
                const snippet = cleanChatPreview(grp.lastPreview);
                return (
                  <div key={grp.keeperFile} className="bb-dup-modal__group">
                    <div className="bb-dup-modal__keeper">
                      <Badge size="xs" variant="tonal">
                        Keep
                      </Badge>
                      <Tooltip content={grp.keeperFile} mono>
                        <span className="bb-dup-modal__file">
                          {grp.keeperTitle || grp.keeperFile.replace(/\.jsonl$/i, '')}
                        </span>
                      </Tooltip>
                      <span className="bb-dup-modal__meta">
                        {grp.messageCount} {grp.messageCount === 1 ? 'msg' : 'msgs'}
                      </span>
                    </div>

                    {snippet && <div className="bb-dup-modal__snippet">{snippet}</div>}

                    <div className="bb-dup-modal__dups">
                      {(grp.duplicates || []).map((dup) => (
                        <div key={dup.fileName} className="bb-dup-modal__dup-row">
                          <Icon name="trash" size={13} className="bb-dup-modal__dup-icon" />
                          <Tooltip content={dup.fileName} mono>
                            <span className="bb-dup-modal__dup-name">
                              {dup.displayTitle || dup.fileName.replace(/\.jsonl$/i, '')}
                            </span>
                          </Tooltip>
                          <Badge size="xs" variant="danger">
                            Duplicate
                          </Badge>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </OverlayScrollArea>
        </div>
      )}
    </Modal>
  );
}
