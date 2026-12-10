import React from 'react';
import { Modal } from '../Modal/Modal.jsx';
import './EditorModal.css';
import { EDITOR_MODAL_EXIT_MS } from './useEditorModalPresence.js';

/** Desktop editor shell; the editor owns its title, controls and scroll regions. */
export function EditorModal({ open = false, title, onClose, children }) {
  return (
    <Modal
      open={open}
      title={title}
      onClose={onClose}
      showHeader={false}
      showCloseButton={false}
      bodyScrollable={false}
      className="bb-editor-modal"
      overlayClassName="bb-editor-modal-overlay"
      closeDurationMs={EDITOR_MODAL_EXIT_MS}
      bodyClassName="bb-editor-modal__body"
    >
      {children}
    </Modal>
  );
}