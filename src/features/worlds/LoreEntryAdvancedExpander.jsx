import React from 'react';
import {
  Badge,
  Dropdown,
  Input,
  SettingsExpander,
  SettingsCard,
  Slider,
  Switch,
} from '@ui/index.js';
import { summarizeEntryAdvancedRules } from '@core/worlds/worldInfoSerializer.js';

const TRI_BOOL_OPTIONS = [
  { value: 'inherit', label: 'Use Global Default' },
  { value: 'true', label: 'Yes (Override)' },
  { value: 'false', label: 'No (Override)' },
];

const encodeTriBool = (v) => (v === true ? 'true' : v === false ? 'false' : 'inherit');
const decodeTriBool = (s) => (s === 'true' ? true : s === 'false' ? false : null);

export function LoreEntryAdvancedExpander({ draft, onPatchDraft }) {
  const adv = summarizeEntryAdvancedRules(draft);

  return (
    <SettingsExpander
      icon="sliders"
      title="Advanced Trigger & Timed Rules"
      description="Probability, case/word overrides, recursion, sticky/cooldown & groups"
      badge={adv.count > 0 ? <Badge counter size="xs" variant="tonal" mono>{adv.badge}</Badge> : null}
    >
      <div className="bb-lore-adv">
        <SettingsCard
          title="Trigger Probability"
          description="Chance (%) for this entry to activate when triggered"
        >
          <Slider
            min={1}
            max={100}
            step={1}
            suffix="%"
            value={Number(draft.probability ?? 100)}
            onChange={(val) =>
              onPatchDraft({
                probability: val,
                useProbability: val < 100 ? true : draft.useProbability,
              })
            }
          />
        </SettingsCard>

        <div className="bb-lore-adv__grid-2">
          <Dropdown
            label="Match Whole Words"
            searchable={false}
            allowStars={false}
            value={encodeTriBool(draft.matchWholeWords)}
            onChange={(v) => onPatchDraft({ matchWholeWords: decodeTriBool(v) })}
            options={TRI_BOOL_OPTIONS}
          />
          <Dropdown
            label="Case Sensitive"
            searchable={false}
            allowStars={false}
            value={encodeTriBool(draft.caseSensitive)}
            onChange={(v) => onPatchDraft({ caseSensitive: decodeTriBool(v) })}
            options={TRI_BOOL_OPTIONS}
          />
        </div>

        <div className="bb-lore-adv__grid-3">
          <Input
            size="sm"
            type="number"
            min={0}
            mono
            label="Sticky (turns)"
            value={Number(draft.sticky ?? 0)}
            onChange={(e) => onPatchDraft({ sticky: Math.max(0, Number(e.target.value) || 0) })}
          />
          <Input
            size="sm"
            type="number"
            min={0}
            mono
            label="Cooldown (turns)"
            value={Number(draft.cooldown ?? 0)}
            onChange={(e) => onPatchDraft({ cooldown: Math.max(0, Number(e.target.value) || 0) })}
          />
          <Input
            size="sm"
            type="number"
            min={0}
            mono
            label="Delay (msg #)"
            value={Number(draft.delay ?? 0)}
            onChange={(e) => onPatchDraft({ delay: Math.max(0, Number(e.target.value) || 0) })}
          />
        </div>

        <div className="bb-lore-adv__grid-3">
          <Input
            size="sm"
            label="Inclusion Group"
            placeholder="Optional ID"
            value={draft.group || ''}
            onChange={(e) => onPatchDraft({ group: e.target.value })}
          />
          <Input
            size="sm"
            type="number"
            min={1}
            mono
            label="Group Weight"
            value={Number(draft.groupWeight ?? 100)}
            onChange={(e) =>
              onPatchDraft({ groupWeight: Math.max(1, Number(e.target.value) || 100) })
            }
          />
          <Input
            size="sm"
            type="number"
            min={0}
            mono
            label="Scan Depth"
            placeholder="Global"
            value={draft.scanDepth === null || draft.scanDepth === undefined ? '' : draft.scanDepth}
            onChange={(e) =>
              onPatchDraft({
                scanDepth:
                  e.target.value === '' ? null : Math.max(0, Number(e.target.value) || 0),
              })
            }
          />
        </div>

        <div className="bb-lore-adv__switches">
          <Switch
            bare
            size="sm"
            inlineLabel="Prioritize in Group"
            checked={Boolean(draft.groupOverride)}
            onChange={(v) => onPatchDraft({ groupOverride: v })}
          />
          <Switch
            bare
            size="sm"
            inlineLabel="Exclude from Recursion"
            checked={Boolean(draft.excludeRecursion)}
            onChange={(v) => onPatchDraft({ excludeRecursion: v })}
          />
          <Switch
            bare
            size="sm"
            inlineLabel="Prevent Further Recursion"
            checked={Boolean(draft.preventRecursion)}
            onChange={(v) => onPatchDraft({ preventRecursion: v })}
          />
          <Switch
            bare
            size="sm"
            inlineLabel="Delay Until Recursion"
            checked={Boolean(draft.delayUntilRecursion)}
            onChange={(v) => onPatchDraft({ delayUntilRecursion: v })}
          />
          <Switch
            bare
            size="sm"
            inlineLabel="Scan Persona"
            checked={Boolean(draft.matchPersonaDescription)}
            onChange={(v) => onPatchDraft({ matchPersonaDescription: v })}
          />
          <Switch
            bare
            size="sm"
            inlineLabel="Scan Character"
            checked={Boolean(draft.matchCharacterDescription)}
            onChange={(v) => onPatchDraft({ matchCharacterDescription: v })}
          />
          <Switch
            bare
            size="sm"
            inlineLabel="Scan Scenario"
            checked={Boolean(draft.matchScenario)}
            onChange={(v) => onPatchDraft({ matchScenario: v })}
          />
        </div>
      </div>
    </SettingsExpander>
  );
}
