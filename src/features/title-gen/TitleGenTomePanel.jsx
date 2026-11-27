import React from 'react';
import { TitleGeneratorManager } from '@ui/organisms/TitleGeneratorManager/TitleGeneratorManager.jsx';

/**
 * TitleGenTomePanel — Right Tome `Extensions` tab panel backed by `useTitleGenerator`.
 */
export function TitleGenTomePanel({
  titleGen,
  tokenContext = null,
  connections = [],
  customFamilies = [],
  onUpdateConnection,
  onFetchConnectionModels,
  onDeleteConnection,
  onRevealConnectionKey,
  onPingConnections,
  onFetchTelemetry,
  onAddCustomFamily,
  onDeleteCustomFamily,
  onOpenAddConnection,
  onBack = null,
}) {
  if (!titleGen) return null;

  return (
    <TitleGeneratorManager
      onBack={onBack}
      config={titleGen.config}
      tokenContext={tokenContext}
      onPatchConfig={titleGen.handlePatchConfig}
      onToggleEnabled={titleGen.handleToggleEnabled}
      onToggleCustomModel={titleGen.handleToggleCustomModel}
      onSelectCustomTarget={titleGen.handleSelectCustomTarget}
      onResetDefaults={titleGen.handleResetDefaults}
      onImportConfig={titleGen.handleImportConfig}
      connections={connections}
      customFamilies={customFamilies}
      onUpdateConnection={onUpdateConnection}
      onFetchConnectionModels={onFetchConnectionModels}
      onDeleteConnection={onDeleteConnection}
      onRevealConnectionKey={onRevealConnectionKey}
      onPingConnections={onPingConnections}
      onFetchTelemetry={onFetchTelemetry}
      onAddCustomFamily={onAddCustomFamily}
      onDeleteCustomFamily={onDeleteCustomFamily}
      onOpenAddConnection={onOpenAddConnection}
    />
  );
}
