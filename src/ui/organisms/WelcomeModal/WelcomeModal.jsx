import React, { useState, useEffect } from 'react';
import { BrandLogo } from '../../atoms/BrandLogo/BrandLogo.jsx';
import { Button } from '../../atoms/Button/Button.jsx';
import { ModuleNavCard } from '../../molecules/ModuleNavCard/ModuleNavCard.jsx';
import { SettingsGroup } from '../../molecules/SettingsCard/SettingsCard.jsx';
import { Modal } from '../Modal/Modal.jsx';
import { StImporterManager } from '../StImporterManager/StImporterManager.jsx';
import './WelcomeModal.css';

/**
 * WelcomeModal — Pure M3 Solid Sheet quick-start dialog shown on a clean
 * NexusTavern launch (0 characters & 0 personas).
 */
export function WelcomeModal({
  open = false,
  onClose,
  onStartEmpty,
  onCreatePersona,
  importer = null,
}) {
  const [step, setStep] = useState('cards'); // 'cards' | 'import'

  useEffect(() => {
    if (!open) setStep('cards');
  }, [open]);

  const isImporting = Boolean(importer?.job?.running);
  const importCompleted = Boolean(
    importer?.lastReport &&
      !importer.lastReport.canceled &&
      Number(importer.lastReport.totals?.imported) > 0,
  );

  const handleOpenImportStep = () => {
    importer?.handleSetAllCategories?.(true);
    setStep('import');
  };

  const handleDismiss = () => {
    if (isImporting) return;
    if (onStartEmpty) onStartEmpty();
    else onClose?.();
  };

  return (
    <Modal
      open={open}
      onClose={handleDismiss}
      title={step === 'import' ? 'Import from SillyTavern' : 'Welcome to NexusTavern'}
      subtitle={
        step === 'import'
          ? 'Select your SillyTavern folder to migrate backgrounds, characters, personas, regex & chats'
          : 'Your library is clean — bring your SillyTavern collection or create a new persona'
      }
      icon={step === 'import' ? 'fileImport' : 'sparkles'}
      width={step === 'import' ? 580 : 540}
      scrollWatchValue={step}
      footer={
        step === 'import' ? (
          <div className="bb-welcome-modal__footer-row">
            <Button
              variant="b1"
              emphasis="outlined"
              size="sm"
              pill
              icon="arrowLeft"
              disabled={isImporting}
              onClick={() => setStep('cards')}
            >
              Back
            </Button>
            <Button
              variant="b1"
              emphasis={importCompleted ? 'filled' : 'tonal'}
              size="sm"
              pill
              icon={importCompleted ? 'check' : undefined}
              disabled={isImporting}
              onClick={handleDismiss}
            >
              {importCompleted ? 'Finish Setup' : 'Close'}
            </Button>
          </div>
        ) : (
          <div className="bb-welcome-modal__footer-row bb-welcome-modal__footer-row--end">
            <Button variant="b1" emphasis="outlined" size="sm" pill onClick={handleDismiss}>
              Start Empty
            </Button>
          </div>
        )
      }
    >
      {step === 'cards' ? (
        <div className="bb-welcome-modal">
          <div className="bb-welcome-modal__hero">
            <BrandLogo size={42} badge />
            <div className="bb-welcome-modal__hero-copy">
              <div className="bb-welcome-modal__hero-title">Quick Workspace Setup</div>
              <p className="bb-welcome-modal__hero-sub">
                Choose how to initialize your library. Both tools remain accessible anytime from the
                composer and Plugins tome.
              </p>
            </div>
          </div>

          <SettingsGroup title="Initialize Library">
            <ModuleNavCard
              icon="fileImport"
              title="Full Import from SillyTavern"
              subtitle="Import characters, tags, groups, personas, chat histories, backgrounds & global regex in one pass"
              badge="Recommended"
              badgeTone="active"
              onClick={handleOpenImportStep}
            />
            <ModuleNavCard
              icon="user"
              title="Create Your Persona"
              subtitle="Starting fresh? Set up a player name, portrait, and character description for roleplay sessions"
              badge="New Users"
              onClick={() => onCreatePersona?.()}
            />
          </SettingsGroup>
        </div>
      ) : (
        <div className="bb-welcome-modal__importer-wrap">
          {importer ? (
            <StImporterManager
              collapsible={false}
              defaultOpen
              isLocalHost={importer.isLocalHost}
              canBrowseNative={importer.canBrowseNative}
              rootPath={importer.rootPath}
              onChangeRootPath={importer.handleChangeRootPath}
              onBrowseDirectory={importer.handleBrowseDirectory}
              onScanDirectory={() =>
                importer.handleScanDirectory(importer.rootPath, importer.selectedProfile)
              }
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
              lastReport={importer.lastReport}
              onStartImport={importer.handleStartImport}
              onCancelImport={importer.handleCancelImport}
              onDismissReport={importer.handleDismissReport}
            />
          ) : (
            <div className="bb-caption-text">SillyTavern Importer is initializing...</div>
          )}
        </div>
      )}
    </Modal>
  );
}
