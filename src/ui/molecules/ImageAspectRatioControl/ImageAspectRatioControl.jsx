import React from 'react';
import { Dropdown } from '../Dropdown/Dropdown.jsx';
import './ImageAspectRatioControl.css';

/** Workflow-supplied aspect choices; persistence and generation stay with the caller. */
export function ImageAspectRatioControl({ value = 'auto', options = [], disabled = false, busy = false, onChange }) {
  return <div className="bb-image-aspect-ratio-control" aria-busy={busy || undefined}>
    <Dropdown value={value} options={[{ value: 'auto', label: 'Auto' }, ...options]}
      placeholder="Ratio" searchable={false} allowStars={false} disabled={disabled || !onChange}
      onChange={(next) => { if (!busy) onChange?.(next); }} />
  </div>;
}