import React from 'react';
import { CategoryWorkspaceModal } from '@ui/index.js';
import { PluginsTomeContent } from './PluginsTomeContent.jsx';

export function PluginsWorkspace({ open, onClose, ...props }) {
  return <CategoryWorkspaceModal open={open} title="Plugins" widthStorageKey="plugins" onClose={onClose}>
    <PluginsTomeContent {...props} workspace onClose={onClose} />
  </CategoryWorkspaceModal>;
}