import React from 'react';
import {
  Badge,
  Button,
  Dropdown,
  Input,
  KeywordChipInput,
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
        <SettingsCard spacing="compact" title="Keep Whole Entry" description="Never fragment or sentence-compress this entry when selected."
          control={<Switch bare size="sm" inlineLabel="Keep Whole Entry" checked={Boolean(draft.keepWhole)}
            onChange={(keepWhole) => onPatchDraft({ keepWhole })} />} />
        <SettingsCard spacing="compact" title="Ignore Lore Budget" description="Pack this entry before ordinary budgeted lore. Its actual tokens still count toward prompt usage."
          control={<Switch bare size="sm" inlineLabel="Ignore Lore Budget" checked={Boolean(draft.ignoreBudget)}
            onChange={(ignoreBudget) => onPatchDraft({ ignoreBudget })} />} />
        <SettingsExpander title="Character / Tag Filter" icon="filter" description="One Of requires any match; Required requires every match; Excluded vetoes a match.">
          {Array.isArray(draft.characterFilter) ? <>
            {draft.characterFilter.map((filter, index) => <div className="bb-lore-adv__filter-row" key={index}>
              <Dropdown label={`Filter ${index + 1} Type`} searchable={false} allowStars={false} value={filter.type}
                options={[{ value: 'character', label: 'Character' }, { value: 'tag', label: 'Tag' }]}
                onChange={(type) => onPatchDraft({ characterFilter: draft.characterFilter.map((row, i) => i === index ? { ...row, type } : row) })} />
              <Input label={`Filter ${index + 1} Name`} aria-label={`Filter ${index + 1} Name`} value={filter.name || ''}
                onChange={(event) => onPatchDraft({ characterFilter: draft.characterFilter.map((row, i) => i === index ? { ...row, name: event.target.value } : row) })} />
              <Dropdown label={`Filter ${index + 1} Rule`} searchable={false} allowStars={false} value={filter.state || (filter.exclude ? 'excluded' : 'oneOf')}
                options={[{ value: 'oneOf', label: 'One Of' }, { value: 'required', label: 'Required' }, { value: 'excluded', label: 'Excluded' }]}
                onChange={(state) => onPatchDraft({ characterFilter: draft.characterFilter.map((row, i) => i === index ? { ...row, state } : row) })} />
              <Button size="sm" variant="b2" icon="trash" aria-label={`Remove filter ${index + 1}`}
                onClick={() => onPatchDraft({ characterFilter: draft.characterFilter.filter((_, i) => i !== index) })} />
            </div>)}
            <Button size="sm" variant="b2" icon="plus" onClick={() => onPatchDraft({ characterFilter: [
              ...draft.characterFilter, { type: 'character', name: '', state: 'oneOf' },
            ] })}>Add Filter</Button>
          </> : <>
            <KeywordChipInput label="Character Names" values={draft.characterFilter?.names || []}
              onChange={(names) => onPatchDraft({ characterFilter: { ...draft.characterFilter, names } })} />
            <KeywordChipInput label="Character Tags" values={draft.characterFilter?.tags || []}
              onChange={(tags) => onPatchDraft({ characterFilter: { ...draft.characterFilter, tags } })} />
            <Switch bare size="sm" inlineLabel="Exclude Matching Characters" checked={Boolean(draft.characterFilter?.isExclude)}
              onChange={(isExclude) => onPatchDraft({ characterFilter: { ...draft.characterFilter, isExclude } })} />
          </>}
        </SettingsExpander>
        <SettingsCard
          spacing="compact"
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
          <Switch bare size="sm" inlineLabel="Scan Character Personality" checked={Boolean(draft.matchCharacterPersonality)}
            onChange={(matchCharacterPersonality) => onPatchDraft({ matchCharacterPersonality })} />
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
