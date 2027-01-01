import React, { useId, useRef, useState } from 'react';
import { Button } from '../../atoms/Button/Button.jsx';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import './FileImportField.css';

export function FileImportField({ label = 'Import file', title = 'No file imported', icon = 'fileImport', description = '', badge = null, hint = '', accept, disabled = false, onFile, onError }) {
  const inputRef = useRef(null);
  const hintId = useId();
  const [dragging, setDragging] = useState(false);
  const receiveFiles = (files) => {
    if (disabled) return;
    if (files.length !== 1) { onError?.('Choose exactly one file.'); return; }
    onFile?.(files[0]);
  };
  return (
    <div
      className={`bb-file-import-field ${dragging ? 'is-dragging' : ''}`}
      tabIndex={disabled ? -1 : 0}
      role="group"
      aria-label={label}
      aria-describedby={hint ? hintId : undefined}
      aria-disabled={disabled}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false); }}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        receiveFiles(Array.from(event.dataTransfer.files));
      }}
      onPaste={(event) => {
        const files = Array.from(event.clipboardData.files);
        if (!files.length) return;
        event.preventDefault();
        receiveFiles(files);
      }}
    >
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        disabled={disabled}
        hidden
        onChange={(event) => {
          receiveFiles(Array.from(event.target.files));
          event.target.value = '';
        }}
      />
      <div className="bb-file-import-field__row">
        <div className="bb-file-import-field__summary">
          <Icon name={icon} size={24} className="bb-file-import-field__icon" />
          <div className="bb-file-import-field__details">
            <span className="bb-file-import-field__title">{title}</span>
            {badge && <div className="bb-file-import-field__badge">{badge}</div>}
            {description && <span className="bb-file-import-field__description">{description}</span>}
          </div>
        </div>
        <Button icon="fileImport" disabled={disabled} onClick={() => inputRef.current?.click()}>{label}</Button>
      </div>
      {hint && <span id={hintId} className="bb-file-import-field__hint">{hint}</span>}
    </div>
  );
}