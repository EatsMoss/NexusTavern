import React, { useSyncExternalStore } from 'react';
import { PluginUiContext } from '@ui/molecules/PluginUiAttachments/PluginUiAttachments.jsx';

export function PluginUiProvider({ owner, children }) {
  const host = useSyncExternalStore(owner.subscribe, owner.getUiAttachments, () => null);
  return <PluginUiContext.Provider value={host}>{children}</PluginUiContext.Provider>;
}