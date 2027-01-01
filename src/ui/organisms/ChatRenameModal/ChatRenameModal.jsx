import React, { useState, useEffect, useRef } from 'react';
import { Button } from '../../atoms/Button/Button.jsx';
import { Input } from '../../atoms/Input/Input.jsx';
import { Modal } from '../Modal/Modal.jsx';
import './ChatRenameModal.css';

export function ChatRenameModal({
  open = false,
  target = null,
  saving = false,
  onSave,
  onRemove,
  onClose,
}) {
  const [draft, setDraft] = useState('');
  const inputWrapRef = useRef(null);

  useEffect(() => {
    if (!open || !target) return;
    setDraft(target.currentTitle || '');
    const raf = requestAnimationFrame(() => {
      const inp = inputWrapRef.current?.querySelector('input');
      if (inp) {
        inp.focus();
        inp.select();
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [open, target]);

  const isTimeline = target?.kind === 'timeline';
  const isCheckpoint = target?.kind === 'checkpoint';
  const isCreateCheckpoint = isCheckpoint && !target?.checkpointId;
  const busy = Boolean(saving);
  const cleanDraft = String(draft ?? '').trim();

  const handleSubmit = (e) => {
    if (e) e.preventDefault();
    if (busy || !target) return;
    onSave?.(cleanDraft);
  };

  const modalTitle = isCheckpoint
    ? isCreateCheckpoint
      ? 'Set Checkpoint'
      : 'Rename Checkpoint'
    : isTimeline
      ? 'Rename Timeline'
      : 'Rename Chat Branch';

  const fieldLabel = isCheckpoint
    ? 'Checkpoint Name'
    : isTimeline
      ? 'Timeline Title'
      : 'Branch Title';

  return (
    <Modal
      open={Boolean(open && target)}
      onClose={() => !busy && onClose?.()}
      title={modalTitle}
      subtitle={
        isCheckpoint
          ? target?.subtitle || (target?.defaultTitle ? `Default: ${target.defaultTitle}` : undefined)
          : target?.defaultTitle
            ? `Default: ${target.defaultTitle}`
            : undefined
      }
      icon={isCheckpoint ? 'flag' : 'edit'}
      width={440}
      footer={
        <div className="bb-chat-rename__footer">
          {isCheckpoint && target?.checkpointId && onRemove ? (
            <Button
              variant="b4"
              size="sm"
              icon="trash"
              disabled={busy}
              title="Remove this checkpoint"
              onClick={() => !busy && onRemove?.(target)}
            >
              Remove
            </Button>
          ) : !isCheckpoint && target?.hasCustomTitle ? (
            <Button
              variant="b2"
              size="sm"
              icon="undo"
              disabled={busy}
              title="Restore default name"
              onClick={() => !busy && onSave?.('')}
            >
              Reset Default
            </Button>
          ) : (
            <span />
          )}

          <div className="bb-chat-rename__footer-right">
            <Button variant="b1" emphasis="outlined" disabled={busy} onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="b1"
              emphasis="filled"
              icon="check"
              disabled={busy}
              onClick={handleSubmit}
            >
              {saving ? 'Saving...' : 'Save'}
            </Button>
          </div>
        </div>
      }
    >
      {target && (
        <form className="bb-chat-rename" onSubmit={handleSubmit}>
          <div ref={inputWrapRef} className="bb-chat-rename__field">
            <Input
              label={fieldLabel}
              value={draft}
              maxLength={120}
              disabled={busy}
              placeholder={
                target.defaultTitle ||
                (isCheckpoint
                  ? 'Checkpoint name...'
                  : isTimeline
                    ? 'Timeline title...'
                    : 'Branch title...')
              }
              onChange={(e) => setDraft(e.target.value)}
            />
          </div>
        </form>
      )}
    </Modal>
  );
}
