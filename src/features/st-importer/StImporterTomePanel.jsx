import React from 'react';
import { StImporterManager } from '@ui/organisms/StImporterManager/StImporterManager.jsx';

/**
 * StImporterTomePanel — Right Tome `Plugins` card backed by `useStImporter`.
 */
export function StImporterTomePanel({
  importer,
  onBack = null,
  hideBackButton = false,
}) {
  if (!importer) return null;

  return (
    <StImporterManager
      onBack={onBack}
      hideBackButton={hideBackButton}
      isLocalHost={importer.isLocalHost}
      canBrowseNative={importer.canBrowseNative}
      canBrowseDirectory={importer.canBrowseDirectory}
      loadDirectory={importer.loadDirectory}
      rootPath={importer.rootPath}
      onChangeRootPath={importer.handleChangeRootPath}
      onBrowseDirectory={importer.handleBrowseDirectory}
      onScanDirectory={importer.handleScanDirectory}
      onClearSavedState={importer.handleClearSavedState}
      browsing={importer.browsing}
      scanning={importer.scanning}
      scanSummary={importer.scanSummary}
      scanError={importer.scanError}
      selectedProfile={importer.selectedProfile}
      onSelectProfile={importer.handleSelectProfile}
      categories={importer.categories}
      onToggleCategory={importer.handleToggleCategory}
      onSetAllCategories={importer.handleSetAllCategories}
      conflictMode={importer.conflictMode}
      onChangeConflictMode={importer.setConflictMode}
      job={importer.job}
      onStartImport={importer.handleStartImport}
      onCancelImport={importer.handleCancelImport}
      lastReport={importer.lastReport}
      onDismissReport={importer.handleDismissReport}
    />
  );
}

