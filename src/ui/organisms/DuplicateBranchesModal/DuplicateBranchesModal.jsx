import React from 'react';
import { cleanChatPreview } from '@core/chats/timelineForest.js';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { Button } from '../../atoms/Button/Button.jsx';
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
          ? `Timeline "${plan.scopeTitle}" • ${duplicateCount} identical ${
              duplicateCount === 1 ? 'branch' : 'branches'
            }`
          : `${duplicateCount} identical ${
              duplicateCount === 1 ? 'chat file' : 'chat files'
            } found with zero message differences`
      }
      icon="deduplicate"
      width={500}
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
          <p className="bb-caption-text bb-dup-modal__lead">
            Each group below contains chats with <strong>100% identical messages &amp; swipes</strong>.
            The primary branch is kept, rotating backups are saved, and any child branches are
            re-linked automatically.
            {reparentCount > 0 && (
              <>
                {' '}
                (<strong>{reparentCount}</strong> child {reparentCount === 1 ? 'branch' : 'branches'}{' '}
                will be safely re-linked.)
              </>
            )}
          </p>

          <OverlayScrollArea className="bb-dup-modal__scroll">
            <div className="bb-dup-modal__groups">
              {groups.map((grp) => {
                const snippet = cleanChatPreview(grp.lastPreview);
                return (
                  <div key={grp.keeperFile} className="bb-dup-modal__group">
                    <div className="bb-dup-modal__keeper">
                      <span className="bb-dup-modal__badge bb-dup-modal__badge--keep">
                        Keep
                      </span>
                      <span className="bb-dup-modal__file" title={grp.keeperFile}>
                        {grp.keeperTitle || grp.keeperFile.replace(/\.jsonl$/i, '')}
                      </span>
                      <span className="bb-dup-modal__meta">
                        {grp.messageCount} {grp.messageCount === 1 ? 'msg' : 'msgs'}
                      </span>
                    </div>

                    {snippet && <div className="bb-dup-modal__snippet">{snippet}</div>}

                    <div className="bb-dup-modal__dups">
                      {(grp.duplicates || []).map((dup) => (
                        <div key={dup.fileName} className="bb-dup-modal__dup-row">
                          <Icon name="trash" size={13} className="bb-dup-modal__dup-icon" />
                          <span className="bb-dup-modal__dup-name" title={dup.fileName}>
                            {dup.displayTitle || dup.fileName.replace(/\.jsonl$/i, '')}
                          </span>
                          <span className="bb-dup-modal__badge bb-dup-modal__badge--dup">
                            Duplicate
                          </span>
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
