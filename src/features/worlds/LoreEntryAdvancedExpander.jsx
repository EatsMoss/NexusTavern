import React from 'react';
import {
  Button,
  Dropdown,
  HelpTooltip,
  Input,
  KeywordChipInput,
  SettingsGroup,
  SettingsCard,
  Switch,
} from '@ui/index.js';

const TRI_BOOL_OPTIONS = [
  { value: 'inherit', label: 'Use Global Default' },
  { value: 'true', label: 'Yes (Override)' },
  { value: 'false', label: 'No (Override)' },
];

const encodeTriBool = (v) => (v === true ? 'true' : v === false ? 'false' : 'inherit');
const decodeTriBool = (s) => (s === 'true' ? true : s === 'false' ? false : null);

export function LoreEntryAdvancedExpander({ draft, onPatchDraft }) {
  return (
    <>
      <SettingsGroup title="Budget & Packing" icon="sliders" spacing="compact">
        <SettingsCard
          icon={false}
          spacing="compact"
          title="Keep Whole Entry"
          tooltip={
            <HelpTooltip
              size={14}
              ariaLabel="About Keep Whole Entry"
              content="Never fragment or sentence-compress this entry when selected."
            />
          }
          checked={Boolean(draft.keepWhole)}
          onToggle={(keepWhole) => onPatchDraft({ keepWhole })}
        />
        <SettingsCard
          icon={false}
          spacing="compact"
          title="Ignore Lore Budget"
          tooltip={
            <HelpTooltip
              size={14}
              ariaLabel="About Ignore Lore Budget"
              content="Pack this entry before ordinary budgeted lore. Its actual tokens still count toward prompt usage."
            />
          }
          checked={Boolean(draft.ignoreBudget)}
          onToggle={(ignoreBudget) => onPatchDraft({ ignoreBudget })}
        />
      </SettingsGroup>

      <SettingsGroup title="Matching & Scan" icon="search" spacing="compact">
        <SettingsCard icon={false} spacing="compact" title="Match Whole Words">
          <Dropdown
            searchable={false}
            allowStars={false}
            value={encodeTriBool(draft.matchWholeWords)}
            onChange={(v) => onPatchDraft({ matchWholeWords: decodeTriBool(v) })}
            options={TRI_BOOL_OPTIONS}
          />
        </SettingsCard>
        <SettingsCard icon={false} spacing="compact" title="Case Sensitive">
          <Dropdown
            searchable={false}
            allowStars={false}
            value={encodeTriBool(draft.caseSensitive)}
            onChange={(v) => onPatchDraft({ caseSensitive: decodeTriBool(v) })}
            options={TRI_BOOL_OPTIONS}
          />
        </SettingsCard>
        <SettingsCard
          icon={false}
          spacing="compact"
          title="Scan Depth"
          tooltip={
            <HelpTooltip
              size={14}
              ariaLabel="About Scan Depth"
              content="Override how many recent messages are scanned for this entry. Leave empty to use the global scan depth."
            />
          }
        >
          <Input
            size="sm"
            type="number"
            min={0}
            mono
            aria-label="Scan Depth"
            placeholder="Global"
            value={draft.scanDepth === null || draft.scanDepth === undefined ? '' : draft.scanDepth}
            onChange={(e) =>
              onPatchDraft({
                scanDepth:
                  e.target.value === '' ? null : Math.max(0, Number(e.target.value) || 0),
              })
            }
          />
        </SettingsCard>
        <SettingsCard
          icon={false}
          spacing="compact"
          title="Scan Character"
          checked={Boolean(draft.matchCharacterDescription)}
          onToggle={(matchCharacterDescription) => onPatchDraft({ matchCharacterDescription })}
        />
        <SettingsCard
          icon={false}
          spacing="compact"
          title="Scan Personality"
          checked={Boolean(draft.matchCharacterPersonality)}
          onToggle={(matchCharacterPersonality) => onPatchDraft({ matchCharacterPersonality })}
        />
        <SettingsCard
          icon={false}
          spacing="compact"
          title="Scan Scenario"
          checked={Boolean(draft.matchScenario)}
          onToggle={(matchScenario) => onPatchDraft({ matchScenario })}
        />
        <SettingsCard
          icon={false}
          spacing="compact"
          title="Scan Persona"
          checked={Boolean(draft.matchPersonaDescription)}
          onToggle={(matchPersonaDescription) => onPatchDraft({ matchPersonaDescription })}
        />
      </SettingsGroup>

      <SettingsGroup title="Timing & Groups" icon="clock" spacing="compact">
        <SettingsCard
          icon={false}
          spacing="compact"
          title="Timed Effects"
          tooltip={
            <HelpTooltip
              size={14}
              ariaLabel="About Timed Effects"
              content="Sticky keeps the entry active for N turns after triggering. Cooldown blocks reactivation for N turns. Delay waits until message #N."
            />
          }
        >
          <div className="bb-lore-adv__grid-3">
            <Input
              size="sm"
              type="number"
              min={0}
              mono
              label="Sticky"
              value={Number(draft.sticky ?? 0)}
              onChange={(e) => onPatchDraft({ sticky: Math.max(0, Number(e.target.value) || 0) })}
            />
            <Input
              size="sm"
              type="number"
              min={0}
              mono
              label="Cooldown"
              value={Number(draft.cooldown ?? 0)}
              onChange={(e) => onPatchDraft({ cooldown: Math.max(0, Number(e.target.value) || 0) })}
            />
            <Input
              size="sm"
              type="number"
              min={0}
              mono
              label="Delay"
              value={Number(draft.delay ?? 0)}
              onChange={(e) => onPatchDraft({ delay: Math.max(0, Number(e.target.value) || 0) })}
            />
          </div>
        </SettingsCard>
        <SettingsCard
          icon={false}
          spacing="compact"
          title="Inclusion Group"
          tooltip={
            <HelpTooltip
              size={14}
              ariaLabel="About Inclusion Group"
              content="Entries sharing the same group ID compete so only one activates, weighted by Group Weight unless Prioritize is enabled."
            />
          }
        >
          <div className="bb-lore-adv__grid-2">
            <Input
              size="sm"
              label="Group ID"
              placeholder="Optional"
              value={draft.group || ''}
              onChange={(e) => onPatchDraft({ group: e.target.value })}
            />
            <Input
              size="sm"
              type="number"
              min={1}
              mono
              label="Weight"
              value={Number(draft.groupWeight ?? 100)}
              onChange={(e) =>
                onPatchDraft({ groupWeight: Math.max(1, Number(e.target.value) || 100) })
              }
            />
          </div>
        </SettingsCard>
        <SettingsCard
          icon={false}
          spacing="compact"
          title="Prioritize in Group"
          checked={Boolean(draft.groupOverride)}
          onToggle={(groupOverride) => onPatchDraft({ groupOverride })}
        />
      </SettingsGroup>

      <SettingsGroup title="Recursion" icon="refresh" spacing="compact">
        <SettingsCard
          icon={false}
          spacing="compact"
          title="Exclude from Recursion"
          tooltip={
            <HelpTooltip
              size={14}
              ariaLabel="About Exclude from Recursion"
              content="Prevent other activated entries from triggering this entry recursively."
            />
          }
          checked={Boolean(draft.excludeRecursion)}
          onToggle={(excludeRecursion) => onPatchDraft({ excludeRecursion })}
        />
        <SettingsCard
          icon={false}
          spacing="compact"
          title="Prevent Further Recursion"
          tooltip={
            <HelpTooltip
              size={14}
              ariaLabel="About Prevent Further Recursion"
              content="Prevent this entry's text from triggering any additional entries."
            />
          }
          checked={Boolean(draft.preventRecursion)}
          onToggle={(preventRecursion) => onPatchDraft({ preventRecursion })}
        />
        <SettingsCard
          icon={false}
          spacing="compact"
          title="Delay Until Recursion"
          tooltip={
            <HelpTooltip
              size={14}
              ariaLabel="About Delay Until Recursion"
              content="Only allow this entry to activate during a recursion pass, not on the initial chat scan."
            />
          }
          checked={Boolean(draft.delayUntilRecursion)}
          onToggle={(delayUntilRecursion) => onPatchDraft({ delayUntilRecursion })}
        />
      </SettingsGroup>

      <SettingsGroup title="Character / Tag Filter" icon="filter" spacing="compact">
        <SettingsCard
          icon={false}
          spacing="compact"
          title="Filter Rules"
          tooltip={
            <HelpTooltip
              size={14}
              ariaLabel="About Character and Tag Filter"
              content="One Of requires any match; Required requires every match; Excluded vetoes a match."
            />
          }
        >
          {Array.isArray(draft.characterFilter) ? (
            <div className="bb-lore-adv__filter-list">
              {draft.characterFilter.map((filter, index) => (
                <div className="bb-lore-adv__filter-row" key={index}>
                  <Dropdown
                    label={`Filter ${index + 1} Type`}
                    searchable={false}
                    allowStars={false}
                    value={filter.type}
                    options={[
                      { value: 'character', label: 'Character' },
                      { value: 'tag', label: 'Tag' },
                    ]}
                    onChange={(type) =>
                      onPatchDraft({
                        characterFilter: draft.characterFilter.map((row, i) =>
                          i === index ? { ...row, type } : row,
                        ),
                      })
                    }
                  />
                  <Input
                    label={`Filter ${index + 1} Name`}
                    aria-label={`Filter ${index + 1} Name`}
                    size="sm"
                    value={filter.name || ''}
                    onChange={(event) =>
                      onPatchDraft({
                        characterFilter: draft.characterFilter.map((row, i) =>
                          i === index ? { ...row, name: event.target.value } : row,
                        ),
                      })
                    }
                  />
                  <div className="bb-lore-adv__filter-rule-row">
                    <Dropdown
                      label={`Filter ${index + 1} Rule`}
                      searchable={false}
                      allowStars={false}
                      value={filter.state || (filter.exclude ? 'excluded' : 'oneOf')}
                      options={[
                        { value: 'oneOf', label: 'One Of' },
                        { value: 'required', label: 'Required' },
                        { value: 'excluded', label: 'Excluded' },
                      ]}
                      onChange={(state) =>
                        onPatchDraft({
                          characterFilter: draft.characterFilter.map((row, i) =>
                            i === index ? { ...row, state } : row,
                          ),
                        })
                      }
                    />
                    <Button
                      size="sm"
                      variant="b2"
                      icon="trash"
                      aria-label={`Remove filter ${index + 1}`}
                      onClick={() =>
                        onPatchDraft({
                          characterFilter: draft.characterFilter.filter((_, i) => i !== index),
                        })
                      }
                    />
                  </div>
                </div>
              ))}
              <Button
                size="sm"
                variant="b2"
                icon="plus"
                onClick={() =>
                  onPatchDraft({
                    characterFilter: [
                      ...draft.characterFilter,
                      { type: 'character', name: '', state: 'oneOf' },
                    ],
                  })
                }
              >
                Add Filter
              </Button>
            </div>
          ) : (
            <div className="bb-lore-adv__filter-list">
              <KeywordChipInput
                label="Character Names"
                values={draft.characterFilter?.names || []}
                onChange={(names) =>
                  onPatchDraft({ characterFilter: { ...draft.characterFilter, names } })
                }
              />
              <KeywordChipInput
                label="Character Tags"
                values={draft.characterFilter?.tags || []}
                onChange={(tags) =>
                  onPatchDraft({ characterFilter: { ...draft.characterFilter, tags } })
                }
              />
              <Switch
                bare
                size="sm"
                inlineLabel="Exclude Matching Characters"
                checked={Boolean(draft.characterFilter?.isExclude)}
                onChange={(isExclude) =>
                  onPatchDraft({ characterFilter: { ...draft.characterFilter, isExclude } })
                }
              />
            </div>
          )}
        </SettingsCard>
      </SettingsGroup>
    </>
  );
}
