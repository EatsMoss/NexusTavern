import React, { createContext, useCallback, useContext, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '../../atoms/Button/Button.jsx';
import { Modal } from '../../organisms/Modal/Modal.jsx';
import './PluginDocumentSurfaces.css';

export const PluginDocumentSurfaceContext = createContext(null);
const noopSubscribe = () => () => {};
const emptySnapshot = () => '[]';

function DocumentSlot({ adapter, entry }) {
  const slot = useCallback((element) => adapter.setSlot(entry.pluginId, element, entry.surface),
    [adapter, entry.pluginId, entry.surface]);
  return <div ref={slot} className="bb-plugin-document-slot" data-plugin-surface={entry.surface}
    aria-label={`${entry.name} ${entry.surface}`} />;
}

function DocumentSurface({ adapter, entry }) {
  const [localOpen, setLocalOpen] = useState(false);
  const open = localOpen || entry.modalOpen;
  const close = () => { setLocalOpen(false); if (entry.surface === 'chat.modal') adapter.closeModal(entry.pluginId); };
  const compact = ['chat.composer.bar', 'chat.header.hud'].includes(entry.surface);
  if (entry.surface === 'chat.overlay') return createPortal(
    <section className="bb-plugin-document-overlay" data-interactive={entry.overlayInteractive === true ? 'true' : 'false'}>
      <DocumentSlot adapter={adapter} entry={entry} />
    </section>, document.body);
  if (compact) return <section className="bb-plugin-document-compact"><DocumentSlot adapter={adapter} entry={entry} /></section>;
  if (entry.surface === 'chat.modal') return <Modal open={entry.modalOpen === true}
    title={entry.modal?.title || entry.name} size={entry.modal?.size ?? 'md'} onClose={close}>
    <DocumentSlot adapter={adapter} entry={entry} />
  </Modal>;
  return <section className="bb-plugin-document-panel">
    <Button size="sm" variant="b2" aria-expanded={open} onClick={() => open ? close() : setLocalOpen(true)}>
      {open ? 'Close' : 'Open'} {entry.name} {entry.surface}
    </Button>
    {open && <DocumentSlot adapter={adapter} entry={entry} />}
  </section>;
}

/** UI receives only locations and a DOM slot port; never the executable host. */
export function PluginDocumentSurfaces({ surfaces }) {
  const adapter = useContext(PluginDocumentSurfaceContext);
  const snapshot = useSyncExternalStore(adapter?.subscribe ?? noopSubscribe, adapter?.getSnapshot ?? emptySnapshot, emptySnapshot);
  const entries = JSON.parse(snapshot).filter((entry) => surfaces.includes(entry.surface));
  if (!entries.length) return null;
  return <aside className="bb-plugin-document-surfaces" aria-label="Plugin document surfaces">
    {entries.map((entry) => <DocumentSurface key={`${entry.pluginId}:${entry.surface}:${entry.digest}`}
      adapter={adapter} entry={entry} />)}
  </aside>;
}