import React from 'react';
import {
  PanelScreenHeader,
  SettingsGroup,
  SettingsExpander,
  SettingsSubRow,
  Slider,
} from '@ui/index.js';
import { JournalRetrievalSettings } from './JournalRetrievalSettings.jsx';
import { JournalLoreInspector } from './JournalLoreInspector.jsx';
import './JournalScanSettingsView.css';

export function JournalScanSettingsView({
  scanSettings,
  availableContextTokens = null,
  apiHub,
  settingsPending = false,
  promptPreview,
  previewDisabled = false,
  onPatchScanSettings,
  onBack,
  onOpenEntry,
  showHeader = true,
  settingsSection = null,
}) {
  const cfg = scanSettings || {};

  return (
    <div className="bb-lore-scan-settings">
      {showHeader && <PanelScreenHeader
        title="Scan & Budget Rules"
        subtitle="Global SillyTavern World Info trigger settings"
        icon="sliders"
        backLabel="Back to Settings"
        onBack={onBack}
      />}

      {(!settingsSection || settingsSection === 'retrieval') && <JournalRetrievalSettings
        scanSettings={cfg}
        apiHub={apiHub}
        settingsPending={settingsPending}
        availableContextTokens={availableContextTokens}
        onPatchScanSettings={onPatchScanSettings}
      />}

      {(!settingsSection || settingsSection === 'scanning') && <>
      <SettingsGroup
        title="Message Scanning"
        description="Recent messages checked for keywords"
      >
        <Slider
          variant="row"
          label="Scan Depth"
          description="Number of most recent chat messages scanned per turn"
          value={Number(cfg.scanDepth ?? 4)}
          min={0}
          max={30}
          step={1}
          defaultValue={4}
          onChange={(val) => onPatchScanSettings?.({ scanDepth: val })}
        />

        <SettingsExpander title="Classic Key Defaults (Advanced)" icon="sliders"
          description="Speaker names, case and whole-word matching; entries can override these defaults.">
        <SettingsSubRow
          icon="user"
          title="Include Speaker Names"
          description="Match keywords against message sender names (e.g. Character: ...)"
          checked={cfg.includeNames !== false}
          onToggle={(val) => onPatchScanSettings?.({ includeNames: val })}
        />

        <SettingsSubRow
          icon="font"
          title="Case-Sensitive Keys by Default"
          description="Require uppercase/lowercase match unless overridden on an entry"
          checked={Boolean(cfg.caseSensitive)}
          onToggle={(val) => onPatchScanSettings?.({ caseSensitive: val })}
        />

        <SettingsSubRow
          icon="check"
          title="Match Whole Words by Default"
          description="Avoid matching substrings inside longer words (Unicode & Cyrillic aware)"
          checked={Boolean(cfg.matchWholeWords)}
          onToggle={(val) => onPatchScanSettings?.({ matchWholeWords: val })}
        />
        <SettingsSubRow
          icon="sliders"
          title="Group Scoring"
          description="Score entries as groups rather than individually"
          checked={Boolean(cfg.useGroupScoring)}
          onToggle={(val) => onPatchScanSettings?.({ useGroupScoring: val })}
        />
        </SettingsExpander>
      </SettingsGroup>

      <SettingsGroup
        title="Recursion"
        description="Chain-triggering between entries"
      >
        <SettingsExpander
          icon="refresh"
          title="Recursive Scanning"
          description="Allow activated lore entries to trigger other entries via their text"
          checked={cfg.recursive !== false}
          onToggle={(val) => onPatchScanSettings?.({ recursive: val })}
          defaultOpen={cfg.recursive !== false}
        >
          <Slider
            variant="row"
            label="Max Recursion Steps"
            description="Maximum chain depth to prevent infinite trigger loops"
            value={Number(cfg.maxRecursionSteps ?? 3)}
            min={1}
            max={10}
            step={1}
            defaultValue={3}
            onChange={(val) => onPatchScanSettings?.({ maxRecursionSteps: val })}
          />
        </SettingsExpander>

      </SettingsGroup>
      </>}
      {(!settingsSection || settingsSection === 'inspector') && <JournalLoreInspector promptPreview={promptPreview} disabled={previewDisabled} onOpenEntry={onOpenEntry} />}
    </div>
  );
}
