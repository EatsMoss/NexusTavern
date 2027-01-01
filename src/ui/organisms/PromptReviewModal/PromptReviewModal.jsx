import React, { useId, useState } from 'react';
import { Modal } from '../Modal/Modal.jsx';
import { Button } from '../../atoms/Button/Button.jsx';
import { Textarea } from '../../atoms/Input/Input.jsx';
import './PromptReviewModal.css';

export function PromptReviewModal({ open = false, prompts = { positive: '', negative: '' }, negativeAvailable = true,
  busy = false, onConfirm, onCancel }) {
  const id = useId();
  const [draft, setDraft] = useState(() => ({ ...prompts }));
  return (
    <Modal open={open} title="Review Image Prompt" icon="images" width={640}
      subtitle="Prefixes are already included. Only these final prompts will be sent."
      onClose={() => !busy && onCancel?.()}
      footer={<div className="bb-prompt-review__footer">
        <Button variant="b1" emphasis="outlined" disabled={busy} onClick={onCancel}>Cancel</Button>
        <Button variant="b1" emphasis="filled" icon="images" disabled={busy || !draft.positive.trim()}
          onClick={() => onConfirm?.(draft)}>Generate</Button>
      </div>}>
      <div className="bb-prompt-review__fields">
        <Textarea id={`${id}-positive`} label="Positive Prompt" rows={7} maxLength={1016001} value={draft.positive}
          disabled={busy} autoFocus onChange={(event) => setDraft((current) => ({ ...current, positive: event.target.value }))} />
        <Textarea id={`${id}-negative`} label="Negative Prompt" rows={4} maxLength={1016001}
          value={negativeAvailable ? draft.negative : ''} disabled={busy || !negativeAvailable}
          hint={!negativeAvailable ? 'This workflow has no negative prompt binding.' : undefined}
          onChange={(event) => setDraft((current) => ({ ...current, negative: event.target.value }))} />
      </div>
    </Modal>
  );
}