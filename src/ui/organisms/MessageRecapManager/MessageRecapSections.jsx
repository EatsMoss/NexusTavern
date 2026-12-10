import React from 'react';
import { TokenCountChip } from '../../molecules/TokenCountChip/TokenCountChip.jsx';
import { Button } from '../../atoms/Button/Button.jsx';
import { MacroTextarea } from '../../molecules/MacroAutocomplete/MacroTextField.jsx';
import { ToggleGroup } from '../../molecules/ToggleGroup/ToggleGroup.jsx';
import { Slider } from '../../molecules/Slider/Slider.jsx';
import { RegexPatternInput } from '../../molecules/RegexPatternInput/RegexPatternInput.jsx';
import {
  SettingsGroup,
  SettingsCard,
  SettingsExpander,
  SettingsSubRow,
} from '../../molecules/SettingsCard/SettingsCard.jsx';
import {
  DEFAULT_OPENING_PROMPT,
  DEFAULT_CLOSING_PROMPT,
  DEFAULT_STRIP_FIND_REGEX,
  DEFAULT_KEEP_FULL_DEPTH,
} from '@core/recap/recapEngine.js';

const ROLE_OPTIONS = [
  { value: 'system', label: 'System' },
  { value: 'user', label: 'User' },
];

const OPENING_POS_OPTIONS = [
  { value: 'before_history', label: 'Start of Chat' },
  { value: 'depth', label: '@Depth' },
];

const CLOSING_POS_OPTIONS = [
  { value: 'after_all', label: 'Last Prompt' },
  { value: 'depth', label: '@Depth' },
];

export function RecapCompressionCard({ resolved, onPatchConfig }) {
  const isRegexCustom = resolved.stripFindRegex !== DEFAULT_STRIP_FIND_REGEX;

  return (
      <SettingsGroup title="History Compression" icon="comments">
      <SettingsCard
        title="Strip Full Story Blocks"
        description="Prompt-only AI output compression — chat messages stay untouched on screen"
        checked={resolved.stripEnabled}
        onToggle={(val) => onPatchConfig?.({ stripEnabled: val }, { immediate: true })}
      />

      {resolved.stripEnabled && (
        <>
          <Slider
            variant="row"
            label="Keep Full Messages"
            description="Recent turns kept verbatim before stripping older <story> blocks"
            value={resolved.keepFullDepth}
            min={0}
            max={30}
            inputMax={200}
            step={1}
            defaultValue={DEFAULT_KEEP_FULL_DEPTH}
            unit="msgs"
            onChange={(val) => onPatchConfig?.({ keepFullDepth: val })}
          />

          <SettingsCard
            title="Full-Text Block Pattern"
            description="Regex matching verbose AI <story> blocks to strip beyond recent depth"
            control={
              isRegexCustom ? (
                <Button
                  variant="b2"
                  size="sm"
                  icon="refresh"
                  title="Restore default <story> strip regex"
                  onClick={() =>
                    onPatchConfig?.(
                      { stripFindRegex: DEFAULT_STRIP_FIND_REGEX },
                      { immediate: true },
                    )
                  }
                >
                  Reset
                </Button>
              ) : null
            }
          >
            <RegexPatternInput
              allowExpertToggle
              value={resolved.stripFindRegex}
              onChange={(val) => onPatchConfig?.({ stripFindRegex: val })}
              placeholder="(`{3})?\\s*<story>[\\s\\S]*?<\\/story>\\s?(`{3})?\\s*"
            />
          </SettingsCard>
        </>
      )}
    </SettingsGroup>
  );
}

export function RecapPromptCard({
  variant = 'opening',
  resolved,
  tokens = 0,
  onPatchConfig,
}) {
  const isOpening = variant === 'opening';
  const enabled = isOpening ? resolved.openingEnabled : resolved.closingEnabled;
  const role = isOpening ? resolved.openingRole : resolved.closingRole;
  const position = isOpening ? resolved.openingPosition : resolved.closingPosition;
  const depth = isOpening ? resolved.openingDepth : resolved.closingDepth;
  const promptText = isOpening ? resolved.openingPrompt : resolved.closingPrompt;
  const defaultPrompt = isOpening ? DEFAULT_OPENING_PROMPT : DEFAULT_CLOSING_PROMPT;
  const isCustom = promptText !== defaultPrompt;

  return (
    <SettingsExpander
      title={isOpening ? 'Opening Rules Prompt' : 'Closing Reminder Nudge'}
      description={
        isOpening
          ? 'Instructs the model to write <story> + English <recap>'
          : 'Final low-token nudge appended at the end of context'
      }
      checked={enabled}
      onToggle={(val) =>
        onPatchConfig?.(
          isOpening ? { openingEnabled: val } : { closingEnabled: val },
          { immediate: true },
        )
      }
      defaultOpen={isOpening}
      badge={
        <TokenCountChip tokens={tokens} prefix="~" label="Estimated recap prompt tokens" />
      }
      actions={
        isCustom ? (
          <Button
            variant="b2"
            size="sm"
            icon="refresh"
            title="Restore default prompt text"
            onClick={() =>
              onPatchConfig?.(
                isOpening
                  ? { openingPrompt: DEFAULT_OPENING_PROMPT }
                  : { closingPrompt: DEFAULT_CLOSING_PROMPT },
                { immediate: true },
              )
            }
          >
            Reset
          </Button>
        ) : null
      }
    >
      <SettingsSubRow
        title="Message Role"
        disabled={!enabled}
        control={
          <ToggleGroup
            size="sm"
            options={ROLE_OPTIONS}
            value={role}
            onChange={(val) =>
              onPatchConfig?.(
                isOpening ? { openingRole: val } : { closingRole: val },
                { immediate: true },
              )
            }
          />
        }
      />

      <SettingsSubRow
        title="Injection Placement"
        disabled={!enabled}
        control={
          <ToggleGroup
            size="sm"
            options={isOpening ? OPENING_POS_OPTIONS : CLOSING_POS_OPTIONS}
            value={position}
            onChange={(val) =>
              onPatchConfig?.(
                isOpening ? { openingPosition: val } : { closingPosition: val },
                { immediate: true },
              )
            }
          />
        }
      >
        {position === 'depth' && (
          <Slider
            variant="flat"
            label={isOpening ? 'Opening Injection @Depth' : 'Closing Injection @Depth'}
            value={depth}
            min={0}
            max={30}
            inputMax={200}
            step={1}
            defaultValue={isOpening ? 4 : 0}
            unit="msgs"
            disabled={!enabled}
            onChange={(val) =>
              onPatchConfig?.(isOpening ? { openingDepth: val } : { closingDepth: val })
            }
          />
        )}
      </SettingsSubRow>

      <SettingsSubRow disabled={!enabled}>
        <MacroTextarea
          rows={isOpening ? 9 : 5}
          label={isOpening ? 'Prompt Content' : 'Reminder Content'}
          hint="Supports {{user}} and {{char}} macros."
          value={promptText}
          onValueChange={(value) =>
            onPatchConfig?.(
              isOpening
                ? { openingPrompt: value }
                : { closingPrompt: value },
            )
          }
          placeholder={isOpening ? 'Enter opening recap rules...' : 'Enter closing reminder...'}
        />
      </SettingsSubRow>
    </SettingsExpander>
  );
}

