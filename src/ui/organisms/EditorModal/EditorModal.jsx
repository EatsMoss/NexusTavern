import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { useViewport } from '@core/hooks/useViewport.js';
import { TomeResizeCurtain } from '../../molecules/TomeResizeCurtain/TomeResizeCurtain.jsx';
import { Modal } from '../Modal/Modal.jsx';
import './EditorModal.css';
import { EDITOR_MODAL_EXIT_MS } from './useEditorModalPresence.js';
import { loadEditorModalWidth, saveEditorModalWidth } from './editorModalWidthStorage.js';

/** Desktop editor shell; the editor owns its title, controls and scroll regions. */
export function EditorModal({ open = false, title, onClose, children, widthStorageKey, showHeader = false, icon = 'window', className = '' }) {
  const { isMobile } = useViewport();
  const anchorRef = useRef(null);
  const [size, setSize] = useState({ width: 1200, max: 1200, options: 0 });
  const attachResizeEdges = useCallback((node) => {
    anchorRef.current = node;
    const frame = node?.closest('.bb-modal-frame');
    if (!frame) return;
    const width = loadEditorModalWidth(widthStorageKey);
    if (width !== null) {
      frame.style.setProperty('--bb-editor-expanded-width', `min(${width}px, calc(100vw - 2 * var(--bb-space-4)))`);
    } else {
      frame.style.removeProperty('--bb-editor-expanded-width');
    }
  }, [widthStorageKey]);

  useLayoutEffect(() => {
    if (!open || isMobile) return undefined;
    const frame = anchorRef.current?.closest('.bb-modal-frame');
    if (!frame) return undefined;
    const measure = () => {
      const styles = getComputedStyle(frame);
      const spacing = parseFloat(styles.getPropertyValue('--bb-space-4')) || 16;
      const options = frame.querySelector('.bb-pm-sheet.has-collapsed-options, .bb-lore-sheet.has-collapsed-options, .bb-rx-editor-sheet.has-collapsed-options')
        ? parseFloat(styles.getPropertyValue('--bb-editor-options-width')) || 320
        : 0;
      const max = Math.max(0, window.innerWidth - 2 * spacing - options);
      const width = frame.offsetWidth;
      setSize((previous) => previous.width === width && previous.max === max && previous.options === options
        ? previous
        : { width, max, options });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    window.addEventListener('resize', measure);
    measure();
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [open, isMobile]);

  const changeWidth = (width) => {
    anchorRef.current?.closest('.bb-modal-frame')?.style.setProperty(
      '--bb-editor-expanded-width',
      `min(${width + size.options}px, calc(100vw - 2 * var(--bb-space-4)))`,
    );
    saveEditorModalWidth(widthStorageKey, width + size.options);
  };
  const resetWidth = () => {
    anchorRef.current?.closest('.bb-modal-frame')?.style.removeProperty('--bb-editor-expanded-width');
    saveEditorModalWidth(widthStorageKey, null);
  };
  const curtains = !isMobile && open ? (
    <div ref={attachResizeEdges} className="bb-editor-modal__resize-edges">
      {['right', 'left'].map((side) => (
        <TomeResizeCurtain
          key={side}
          side={side}
          symmetric
          width={size.width}
          minWidth={Math.min(600, size.max)}
          maxWidth={size.max}
          defaultWidth={Math.min(1200, size.max)}
          label="Editor dialog"
          onChangeWidth={changeWidth}
          onReset={resetWidth}
        />
      ))}
    </div>
  ) : null;
  return (
    <Modal
      open={open}
      title={title}
      onClose={onClose}
      showHeader={showHeader}
      showCloseButton={showHeader}
      icon={icon}
      bodyScrollable={false}
      className={`bb-editor-modal ${className}`.trim()}
      overlayClassName="bb-editor-modal-overlay"
      closeDurationMs={EDITOR_MODAL_EXIT_MS}
      bodyClassName="bb-editor-modal__body"
      frameActions={curtains}
    >
      {children}
    </Modal>
  );
}