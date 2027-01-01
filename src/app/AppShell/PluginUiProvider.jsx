import React, { useMemo, useSyncExternalStore } from 'react';
import { PluginUiContext } from '@ui/molecules/PluginUiAttachments/PluginUiAttachments.jsx';
import { PluginButtonContext } from '@ui/molecules/PluginButtons/PluginButtons.jsx';
import { PluginDocumentSurfaceContext } from '@ui/molecules/PluginDocumentSurfaces/PluginDocumentSurfaces.jsx';
import { PluginRichMessageContext } from '@ui/molecules/PluginRichMessage/PluginRichMessage.jsx';
import { sanitizePluginRichMessage } from '../plugins/richMessageHtml.js';

export function PluginUiProvider({ owner, children }) {
  const host = useSyncExternalStore(owner.subscribe, owner.getUiAttachments, () => null);
  const buttons = useSyncExternalStore(owner.subscribe, owner.getUiButtons, () => null);
  const packageHost = useSyncExternalStore(owner.subscribe, owner.getHost, () => null);
  const renderers = useSyncExternalStore(owner.subscribe, owner.getMessageRenderers, () => null);
  const rich = useMemo(() => renderers ? { host: renderers,
    mountIsland: (token, id, element) => packageHost.mountMessageIsland(token, id, element),
    sanitize: (reply, id, token) => sanitizePluginRichMessage({ html: reply.html, css: reply.css, mode: reply.mode }, id, token) } : null, [renderers, packageHost]);
  const surfaces = useMemo(() => packageHost?.listPackageSurfaces ? {
    subscribe: packageHost.subscribePackageSurfaces,
    getSnapshot: () => JSON.stringify(packageHost.listPackageSurfaces()),
    setSlot: (id, element, surface) => packageHost.setPackageSlot(id, element, surface),
    closeModal: (id) => packageHost.closePackageModal(id),
  } : null, [packageHost]);
  return <PluginButtonContext.Provider value={buttons}><PluginUiContext.Provider value={host}><PluginDocumentSurfaceContext.Provider value={surfaces}>
    <PluginRichMessageContext.Provider value={rich}>{children}</PluginRichMessageContext.Provider>
  </PluginDocumentSurfaceContext.Provider></PluginUiContext.Provider></PluginButtonContext.Provider>;
}