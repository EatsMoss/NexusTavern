import React, { useState, useMemo, useEffect } from 'react';
import { cleanChatPreview } from '@core/chats/timelineForest.js';
import { filterDeadEndCandidates } from '@core/chats/timelineOperations.js';
import { Button } from '../../atoms/Button/Button.jsx';
import { Checkbox } from '../../atoms/Checkbox/Checkbox.jsx';
import { OverlayScrollArea } from '../../atoms/OverlayScrollArea/OverlayScrollArea.jsx';
import { ToggleGroup } from '../../molecules/ToggleGroup/ToggleGroup.jsx';
import { Modal } from '../Modal/Modal.jsx';
import './DeadEndCleanupModal.css';

const AGE_OPTIONS = [
  { value: 0, label: 'Any age', title: 'Include branches of any age' },
  { value: 1, label: '≥ 1d', title: 'Older than 1 day' },
  { value: 7, label: '≥ 7d', title: 'Older than 7 days (default)' },
  { value: 30, label: '≥ 30d', title: 'Older than 30 days' },
];

const NEW_MSG_OPTIONS = [
  { value: 0, label: '0 new', title: 'Zero new messages after fork/greeting' },
  { value: 2, label: '≤ 2 new', title: 'At most 2 new messages after fork/greeting (default)' },
  { value: 4, label: '≤ 4 new', title: 'At most 4 new messages after fork/greeting' },
];

function formatRelativeAge(ageDays = 0) {
  const d = Number(ageDays) || 0;
  if (d >= 1) return `${Math.floor(d)}d ago`;
  const hours = d * 24;
  if (hours >= 1) return `${Math.floor(hours)}h ago`;
  return `${Math.max(1, Math.round(hours * 60))}m ago`;
}

export function DeadEndCleanupModal({
  open = false,
  plan = null,
  busy = false,
  onClose,
  onConfirm,
}) {
  const [minAgeDays, setMinAgeDays] = useState(7);
  const [maxNewMessages, setMaxNewMessages] = useState(2);
  const [uncheckedFiles, setUncheckedFiles] = useState(() => new Set());

  const allCandidates = useMemo(
    () => (Array.isArray(plan?.candidates) ? plan.candidates : []),
    [plan?.candidates],
  );

  useEffect(() => {
    if (open) {
      setMinAgeDays(7);
      setMaxNewMessages(2);
      setUncheckedFiles(new Set());
    }
  }, [open, plan]);

  const filtered = useMemo(
    () => filterDeadEndCandidates(allCandidates, { minAgeDays, maxNewMessages }),
    [allCandidates, minAgeDays, maxNewMessages],
  );

  const selectedFiles = useMemo(
    () => filtered.filter((it) => !uncheckedFiles.has(it.fileName)).map((it) => it.fileName),
    [filtered, uncheckedFiles],
  );

  const toggleItem = (fileName) => {
    if (busy) return;
    setUncheckedFiles((prev) => {
      const next = new Set(prev);
      if (next.has(fileName)) next.delete(fileName);
      else next.add(fileName);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (busy || filtered.length === 0) return;
    if (selectedFiles.length === filtered.length) {
      setUncheckedFiles(new Set(filtered.map((f) => f.fileName)));
    } else {
      setUncheckedFiles(new Set());
    }
  };

  return (
    <Modal
      open={Boolean(open && plan)}
      onClose={() => !busy && onClose?.()}
      title="Clean Dead-End Branches"
      subtitle={
        plan?.scopeTitle
          ? `Timeline "${plan.scopeTitle}" • Abandoned leaf branches only`
          : 'Prune old abandoned leaf branches with little or no continuation'
      }
      icon="cleanBranches"
      width={540}
      footer={
        <>
          <Button variant="b1" emphasis="outlined" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="b4"
            icon="cleanBranches"
            disabled={busy || selectedFiles.length === 0}
            onClick={() => onConfirm?.(selectedFiles)}
          >
            {busy
              ? 'Cleaning...'
              : selectedFiles.length > 0
                ? `Clean ${selectedFiles.length} ${
                    selectedFiles.length === 1 ? 'Branch' : 'Branches'
                  }`
                : 'No Branches Selected'}
          </Button>
        </>
      }
    >
      {plan && (
        <div className="bb-deadend-modal">
          <div className="bb-deadend-modal__filters">
            <div className="bb-deadend-modal__filter-col">
              <span className="bb-deadend-modal__filter-label">Minimum Age</span>
              <ToggleGroup
                size="sm"
                options={AGE_OPTIONS}
                value={minAgeDays}
                onChange={setMinAgeDays}
              />
            </div>

            <div className="bb-deadend-modal__filter-col">
              <span className="bb-deadend-modal__filter-label">New Messages Since Fork</span>
              <ToggleGroup
                size="sm"
                options={NEW_MSG_OPTIONS}
                value={maxNewMessages}
                onChange={setMaxNewMessages}
              />
            </div>
          </div>

          <div className="bb-deadend-modal__summary-bar">
            <span className="bb-caption-text">
              {filtered.length === 0
                ? 'No dead-end leaf branches match the selected age & message thresholds.'
                : `${selectedFiles.length} of ${filtered.length} matching leaf ${
                    filtered.length === 1 ? 'branch' : 'branches'
                  } selected (active chat & parent forks are protected)`}
            </span>
            {filtered.length > 1 && (
              <button
                type="button"
                className="bb-deadend-modal__toggle-all"
                disabled={busy}
                onClick={toggleSelectAll}
              >
                {selectedFiles.length === filtered.length ? 'Deselect all' : 'Select all'}
              </button>
            )}
          </div>

          {filtered.length === 0 ? (
            <div className="bb-deadend-modal__empty">
              {allCandidates.length > 0
                ? 'Try lowering Minimum Age (e.g. "Any age") or raising the New Messages limit above.'
                : 'No inactive leaf branches available to clean.'}
            </div>
          ) : (
            <OverlayScrollArea className="bb-deadend-modal__scroll">
              <div className="bb-deadend-modal__list">
                {filtered.map((item) => {
                  const checked = !uncheckedFiles.has(item.fileName);
                  const snippet = cleanChatPreview(item.lastPreview);
                  return (
                    <div
                      key={item.fileName}
                      role="button"
                      tabIndex={0}
                      className={`bb-deadend-modal__row ${checked ? 'is-checked' : ''}`}
                      onClick={() => toggleItem(item.fileName)}
                      onKeyDown={(e) => {
                        if (e.key === ' ' || e.key === 'Enter') {
                          e.preventDefault();
                          toggleItem(item.fileName);
                        }
                      }}
                    >
                      <Checkbox variant="overlay" checked={checked} interactive={false} />
                      <div className="bb-deadend-modal__row-body">
                        <div className="bb-deadend-modal__row-top">
                          <span className="bb-deadend-modal__row-title" title={item.fileName}>
                            {item.displayTitle}
                          </span>
                          <span className="bb-deadend-modal__pill bb-deadend-modal__pill--new">
                            +{item.newMessagesCount} new
                          </span>
                          <span className="bb-deadend-modal__meta">
                            {item.totalMessages} total · {formatRelativeAge(item.ageDays)}
                          </span>
                        </div>
                        {snippet && <div className="bb-deadend-modal__snippet">{snippet}</div>}
                      </div>
                    </div>
                  );
                })}
              </div>
            </OverlayScrollArea>
          )}
        </div>
      )}
    </Modal>
  );
}

