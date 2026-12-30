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

export function JournalScanSettingsView({
  scanSettings,
  availableContextTokens = null,
  apiHub,
  settingsPending = false,
  promptPreview,
  previewDisabled = false,
  onPatchScanSettings,
  onBack,
}) {
  const cfg = scanSettings || {};

  return (
    <div className="bb-journal-subscreen">
      <PanelScreenHeader
        title="Scan & Budget Rules"
        subtitle="Global SillyTavern World Info trigger settings"
        icon="sliders"
        backLabel="Back to Journal"
        onBack={onBack}
      />

      <SettingsGroup
        title="Message Scanning"
        description="Controls how many recent messages are checked for trigger keywords"
        icon="comments"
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
      </SettingsGroup>

      <SettingsGroup
        title="Recursion & Context Budget"
        description="Chain-triggering between entries and maximum prompt token allocation"
        icon="sliders"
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

        <Slider
          variant="row"
          label="Context Budget (%)"
          description="Share of max context tokens reserved for keyword-triggered lore"
          value={Number(cfg.contextBudgetPercent ?? 25)}
          min={5}
          max={80}
          step={5}
          defaultValue={25}
          unit="%"
          onChange={(val) => onPatchScanSettings?.({ contextBudgetPercent: val })}
        />

        <Slider
          variant="row"
          label="Hard Token Cap (Optional)"
          description="0 = use percentage budget only"
          value={Number(cfg.budgetCapTokens ?? 0)}
          min={0}
          max={2000000}
          step={64}
          defaultValue={0}
          unit="tok"
          onChange={(val) => onPatchScanSettings?.({ budgetCapTokens: Math.max(0, val) })}
        />

        <SettingsSubRow
          icon="sliders"
          title="Group Scoring"
          description="Score entries as groups rather than individually"
          checked={Boolean(cfg.useGroupScoring)}
          onToggle={(val) => onPatchScanSettings?.({ useGroupScoring: val })}
        />

        <SettingsSubRow
          icon="alert"
          title="Overflow Alert"
          description="Warn when lore budget exceeds available context"
          checked={Boolean(cfg.overflowAlert)}
          onToggle={(val) => onPatchScanSettings?.({ overflowAlert: val })}
        />
      </SettingsGroup>
      <JournalRetrievalSettings
        scanSettings={cfg}
        apiHub={apiHub}
        settingsPending={settingsPending}
        availableContextTokens={availableContextTokens}
        onPatchScanSettings={onPatchScanSettings}
      />
      <JournalLoreInspector promptPreview={promptPreview} disabled={previewDisabled} />
    </div>
  );
}
