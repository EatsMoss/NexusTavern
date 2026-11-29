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
  const busy = Boolean(saving);
  const cleanDraft = String(draft ?? '').trim();

  const handleSubmit = (e) => {
    if (e) e.preventDefault();
    if (busy || !target) return;
    onSave?.(cleanDraft);
  };

  return (
    <Modal
      open={Boolean(open && target)}
      onClose={() => !busy && onClose?.()}
      title={isTimeline ? 'Rename Timeline' : 'Rename Chat Branch'}
      subtitle={target?.defaultTitle ? `Default: ${target.defaultTitle}` : undefined}
      icon="edit"
      width={440}
      footer={
        <div className="bb-chat-rename__footer">
          {target?.hasCustomTitle ? (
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
              label={isTimeline ? 'Timeline Title' : 'Branch Title'}
              value={draft}
              maxLength={100}
              disabled={busy}
              placeholder={
                target.defaultTitle || (isTimeline ? 'Timeline title...' : 'Branch title...')
              }
              onChange={(e) => setDraft(e.target.value)}
            />
          </div>
        </form>
      )}
    </Modal>
  );
}
