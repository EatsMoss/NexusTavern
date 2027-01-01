import React from 'react';
import { AutoTitleManager } from '@ui/organisms/AutoTitleManager/AutoTitleManager.jsx';

/**
 * AutoTitleTomePanel — Plugins tab panel backed by `useAutoTitle`.
 */
export function AutoTitleTomePanel({
  autoTitle,
  tokenContext = null,
  onBack = null,
  hideBackButton = false,
}) {
  if (!autoTitle) return null;

  return (
    <AutoTitleManager
      onBack={onBack}
      hideBackButton={hideBackButton}
      config={autoTitle.config}
      tokenContext={tokenContext}
      onPatchConfig={autoTitle.handlePatchConfig}
      onResetDefaults={autoTitle.handleResetDefaults}
      onImportConfig={autoTitle.handleImportConfig}
    />
  );
}
