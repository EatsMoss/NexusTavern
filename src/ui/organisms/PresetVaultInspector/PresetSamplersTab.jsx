import React, { useMemo } from 'react';
import { Badge } from '../../atoms/Badge/Badge.jsx';
import { Input } from '../../atoms/Input/Input.jsx';
import { Slider } from '../../molecules/Slider/Slider.jsx';
import { Dropdown } from '../../molecules/Dropdown/Dropdown.jsx';
import { ToggleGroup } from '../../molecules/ToggleGroup/ToggleGroup.jsx';
import {
  SettingsGroup,
  SettingsCard,
  SettingsExpander,
  SettingsSubRow,
} from '../../molecules/SettingsCard/SettingsCard.jsx';
import { YamlCodeField } from '../../molecules/YamlCodeField/YamlCodeField.jsx';
import { resolveModelCapabilities } from '@core/models/modelCapabilities.js';
import { resolveEffectiveUseSysprompt } from '@core/presets/promptCompilationRules.js';
import {
  parseAdditionalBodyInclude,
  parseAdditionalBodyExclude,
  parseAdditionalHeadersInclude,
} from '@core/presets/additionalParameters.js';
import { PresetPromptsUtilities } from './PresetPromptsUtilities.jsx';

const REASONING_EFFORT_OPTIONS = [
  { value: 'auto', label: 'Auto' },
  { value: 'min', label: 'Minimum' },
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'max', label: 'Maximum' },
];

const REASONING_MODE_OPTIONS = [
  { value: 'off', label: 'Off (Disabled)' },
  { value: 'hide', label: 'On (Hide Thoughts)' },
  { value: 'show', label: 'On (Show Thoughts)' },
];

const VERBOSITY_OPTIONS = [
  { value: 'auto', label: 'Auto' },
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
];

const PROMPT_POST_PROCESSING_OPTIONS = [
  { value: '', label: 'None (Default)' },
  { value: 'merge', label: 'Merge consecutive roles (no tools)' },
  { value: 'semi', label: 'Semi-strict (alternating roles; no tools)' },
  { value: 'strict', label: 'Strict (user first, alternating roles; no tools)' },
  { value: 'single', label: 'Single user message (no tools)' },
  { value: 'merge_tools', label: 'Merge consecutive roles (with tools)' },
  { value: 'semi_tools', label: 'Semi-strict (alternating roles; with tools)' },
  { value: 'strict_tools', label: 'Strict (user first, alternating roles; with tools)' },
];

const NAMES_BEHAVIOR_OPTIONS = [
  { value: '-1', label: 'None — Never add character names' },
  { value: '0', label: 'Default — Groups & non-trivial names' },
  { value: '1', label: 'Completion — Message object name field' },
  { value: '2', label: 'Content — Prepend "Name: " to messages' },
];

const CONTINUE_POSTFIX_OPTIONS = [
  { value: '', label: 'None' },
  { value: ' ', label: 'Space' },
  { value: '\n', label: 'Newline' },
  { value: '\n\n', label: 'Double Newline' },
];

const INLINE_IMAGE_QUALITY_OPTIONS = [
  { value: 'auto', label: 'Auto' },
  { value: 'low', label: 'Low' },
  { value: 'high', label: 'High' },
];

const GEMINI_SERVICE_TIER_OPTIONS = [
  { value: 'standard', label: 'Standard — Real-Time Latency (Default)' },
  { value: 'flex', label: 'Flex — 50% Cheaper (Queued, 1–10 min max wait)' },
];

function resolveNamesBehaviorValue(oaiData = {}) {
  if (oaiData.names_behavior !== undefined && oaiData.names_behavior !== null) {
    const num = Number(oaiData.names_behavior);
    if ([-1, 0, 1, 2].includes(num)) return String(num);
  }
  if (oaiData.names_in_completion) return '2';
  return '0';
}

function getReasoningEffortHint(caps) {
  if (caps.profileId === 'claude_45_plus' || caps.profileId === 'claude_legacy') {
    if (caps.isClaudeAdaptive) {
      return 'Adaptive thinking (Opus/Sonnet 4.6+): sets output effort level. Auto does not force thinking.';
    }
    return 'Claude Thinking budget: Min (1024 tok), Low (10%), Med (25%), High (50%), Max (95%). Auto omits forced thinking.';
  }
  if (caps.profileId === 'gemini') {
    return 'Gemini Thinking: sets dynamic thinking level (Gemini 3) or token budget (Gemini 2.5). Auto lets the model decide.';
  }
  return 'Constrains reasoning depth (low / medium / high; min & max map per provider). Auto omits explicit effort.';
}

function formatCompactContextTokens(rawTokens) {
  const num = Math.max(0, Math.round(Number(rawTokens) || 0));
  if (num >= 1000000) {
    const m = num / 1000000;
    return `${Number.isInteger(m) ? m : m.toFixed(1)}M`;
  }
  if (num >= 1024 && num % 1024 === 0) {
    return `${Math.round(num / 1024)}k`;
  }
  if (num >= 1000) {
    const k = num / 1000;
    return `${Number.isInteger(k) ? k : k.toFixed(1)}k`;
  }
  return String(num);
}

export function PresetSamplersCard({
  oaiData = {},
  patchOaiField,
  activeModelMeta = null,
  defaultOpen = false,
}) {
  const caps = useMemo(
    () =>
      resolveModelCapabilities({
        modelId: activeModelMeta?.modelId || '',
        protocol: activeModelMeta?.protocol || 'openai',
        routeId: activeModelMeta?.routeId || '',
        connectionType: activeModelMeta?.connectionType || '',
      }),
    [
      activeModelMeta?.modelId,
      activeModelMeta?.protocol,
      activeModelMeta?.routeId,
      activeModelMeta?.connectionType,
    ],
  );

  const rawEffort = String(
    oaiData.reasoning_effort ?? oaiData.openai_reasoning_effort ?? 'auto',
  )
    .trim()
    .toLowerCase();
  const activeReasoningEffort = REASONING_EFFORT_OPTIONS.some((o) => o.value === rawEffort)
    ? rawEffort
    : 'auto';

  const rawVerbosity = String(oaiData.verbosity ?? 'auto')
    .trim()
    .toLowerCase();
  const activeVerbosity = VERBOSITY_OPTIONS.some((o) => o.value === rawVerbosity)
    ? rawVerbosity
    : 'auto';

  const activeGeminiServiceTier =
    String(oaiData.gemini_service_tier || 'standard').trim().toLowerCase() === 'flex'
      ? 'flex'
      : 'standard';

  const contextTokens = Math.min(2000000, Number(oaiData.openai_max_context ?? 16384));
  const maxReplyTokens = Math.min(256000, Number(oaiData.openai_max_tokens ?? 1000));
  const tempValue = Math.min(caps.maxTemperature, Number(oaiData.temperature ?? 1));
  const formattedTemp = Number.isFinite(tempValue)
    ? tempValue.toFixed(2).replace(/\.?0+$/, '')
    : '1';

  const summaryBadgeText = caps.samplers.temperature
    ? `${formatCompactContextTokens(contextTokens)} ctx · T ${formattedTemp}`
    : `${formatCompactContextTokens(contextTokens)} ctx · ${formatCompactContextTokens(maxReplyTokens)} out`;

  return (
    <SettingsExpander
      title="Samplers & Context"
      description="Context window, response length & model parameters"
      defaultOpen={defaultOpen}
      badge={
        <Badge variant="neutral" size="sm" mono>
          {summaryBadgeText}
        </Badge>
      }
    >
      {oaiData._nexus_has_proxy_password && (
        <SettingsSubRow>
          <div className="bb-samplers-security-note">
            Zero-Trust Protected: preset contains embedded <code>proxy_password</code> (
            <strong>{oaiData._nexus_proxy_password_masked}</strong>).
          </div>
        </SettingsSubRow>
      )}

      <Slider
        variant="row"
        label="Context Size (Tokens)"
        description="Maximum prompt + completion context window"
        value={contextTokens}
        min={512}
        max={2000000}
        inputMax={2000000}
        step={512}
        defaultValue={16384}
        unit="tok"
        onChange={(val) =>
          patchOaiField?.({
            openai_max_context: val,
            max_context_unlocked: true,
          })
        }
      />
      <Slider
        variant="row"
        label="Max Response Length (Tokens)"
        description="Maximum tokens generated per AI reply"
        value={maxReplyTokens}
        min={32}
        max={256000}
        inputMax={256000}
        step={32}
        defaultValue={1024}
        unit="tok"
        onChange={(val) =>
          patchOaiField?.({
            openai_max_tokens: val,
            max_context_unlocked: true,
          })
        }
      />
      {caps.samplers.service_tier && (
        <SettingsSubRow
          title="Gemini Service Tier"
          description="Flex cuts input, thinking & output token costs by 50% using queued capacity (1–10 min max wait)"
        >
          <Dropdown
            options={GEMINI_SERVICE_TIER_OPTIONS}
            value={activeGeminiServiceTier}
            searchable={false}
            allowStars={false}
            onChange={(val) => patchOaiField?.({ gemini_service_tier: val })}
          />
        </SettingsSubRow>
      )}
      {!caps.samplers.temperature &&
        !caps.samplers.top_p &&
        !caps.samplers.top_k &&
        !caps.samplers.frequency_penalty && (
          <SettingsSubRow>
            <div className="bb-samplers-managed-note">
              <strong>{caps.familyLabel}</strong> manages sampling internally and does not accept
              manual temperature or penalty parameters.
            </div>
          </SettingsSubRow>
        )}

        {caps.samplers.temperature && (
          <Slider
            variant="row"
            label="Temperature"
            description="Randomness and creativity of token sampling"
            value={tempValue}
            min={0}
            max={caps.maxTemperature}
            step={0.01}
            defaultValue={1.0}
            onChange={(val) => patchOaiField?.({ temperature: val })}
          />
        )}
        {caps.samplers.top_p && (
          <Slider
            variant="row"
            label="Top P"
            description="Nucleus sampling cumulative probability threshold"
            value={Number(oaiData.top_p ?? 1)}
            min={0}
            max={1}
            step={0.01}
            defaultValue={1.0}
            onChange={(val) => patchOaiField?.({ top_p: val })}
          />
        )}
        {caps.samplers.top_k && (
          <Slider
            variant="row"
            label="Top K"
            description="Limit sampling pool to top K most likely tokens (0 = off)"
            value={Number(oaiData.top_k ?? 0)}
            min={0}
            max={500}
            step={1}
            defaultValue={0}
            onChange={(val) => patchOaiField?.({ top_k: val })}
          />
        )}
        {caps.samplers.min_p && (
          <Slider
            variant="row"
            label="Min P"
            description="Minimum token probability relative to most likely token"
            value={Number(oaiData.min_p ?? 0)}
            min={0}
            max={1}
            step={0.01}
            defaultValue={0}
            onChange={(val) => patchOaiField?.({ min_p: val })}
          />
        )}
        {caps.samplers.top_a && (
          <Slider
            variant="row"
            label="Top A"
            description="Dynamic threshold based on squared top token probability"
            value={Number(oaiData.top_a ?? 0)}
            min={0}
            max={1}
            step={0.01}
            defaultValue={0}
            onChange={(val) => patchOaiField?.({ top_a: val })}
          />
        )}
        {caps.samplers.frequency_penalty && (
          <Slider
            variant="row"
            label="Frequency Penalty"
            description="Penalize tokens proportional to how often they appear"
            value={Number(oaiData.frequency_penalty ?? 0)}
            min={-2}
            max={2}
            step={0.05}
            defaultValue={0}
            onChange={(val) => patchOaiField?.({ frequency_penalty: val })}
          />
        )}
        {caps.samplers.presence_penalty && (
          <Slider
            variant="row"
            label="Presence Penalty"
            description="Penalize tokens that have appeared at least once"
            value={Number(oaiData.presence_penalty ?? 0)}
            min={-2}
            max={2}
            step={0.05}
            defaultValue={0}
            onChange={(val) => patchOaiField?.({ presence_penalty: val })}
          />
        )}
        {caps.samplers.repetition_penalty && (
          <Slider
            variant="row"
            label="Repetition Penalty"
            description="Multiplier penalty applied to repeated tokens (1 = neutral)"
            value={Number(oaiData.repetition_penalty ?? 1)}
            min={1}
            max={2}
            step={0.01}
            defaultValue={1.0}
            onChange={(val) => patchOaiField?.({ repetition_penalty: val })}
          />
        )}
        {caps.samplers.seed && (
          <SettingsSubRow
            title="Generation Seed"
            description="Fixed integer seed for deterministic output (-1 for random)"
            control={
              <Input
                type="number"
                aria-label="Generation Seed (-1 for random)"
                className="bb-samplers-seed-input"
                value={String(oaiData.seed ?? -1)}
                onChange={(e) => patchOaiField?.({ seed: Number(e.target.value) })}
              />
            }
          />
        )}

        {caps.samplers.reasoning_effort && (
          <>
            <SettingsSubRow
              title="Reasoning Mode"
              description="Disable thinking completely, think with hidden thoughts, or show thoughts in chat"
              control={
                <ToggleGroup
                  size="sm"
                  options={REASONING_MODE_OPTIONS}
                  value={
                    oaiData.show_thoughts === false
                      ? 'off'
                      : oaiData.reasoning_hidden
                        ? 'hide'
                        : 'show'
                  }
                  onChange={(modeVal) => {
                    if (modeVal === 'off') {
                      patchOaiField?.({ show_thoughts: false, reasoning_hidden: false });
                    } else if (modeVal === 'hide') {
                      patchOaiField?.({ show_thoughts: true, reasoning_hidden: true });
                    } else {
                      patchOaiField?.({ show_thoughts: true, reasoning_hidden: false });
                    }
                  }}
                />
              }
            />
            <SettingsSubRow
              title="Reasoning Effort"
              description={getReasoningEffortHint(caps)}
            >
              <Dropdown
                options={REASONING_EFFORT_OPTIONS}
                value={activeReasoningEffort}
                searchable={false}
                allowStars={false}
                onChange={(val) =>
                  patchOaiField?.({
                    reasoning_effort: val,
                    ...(oaiData.openai_reasoning_effort !== undefined
                      ? { openai_reasoning_effort: val }
                      : {}),
                  })
                }
              />
            </SettingsSubRow>
          </>
        )}

        {caps.samplers.verbosity && (
          <SettingsSubRow
            title="Verbosity / Output Effort"
            description="Constrains response detail level (GPT-5 verbosity & Claude 4.5+ output effort; Auto omits override)"
          >
            <Dropdown
              options={VERBOSITY_OPTIONS}
              value={activeVerbosity}
              searchable={false}
              allowStars={false}
              onChange={(val) => patchOaiField?.({ verbosity: val })}
            />
          </SettingsSubRow>
        )}
    </SettingsExpander>
  );
}

export function PresetSamplersTab({
  oaiData = {},
  patchOaiField,
  activeModelMeta = null,
}) {
  const additionalDiag = useMemo(() => {
    const inc = parseAdditionalBodyInclude(oaiData.custom_include_body);
    const exc = parseAdditionalBodyExclude(oaiData.custom_exclude_body);
    const hdr = parseAdditionalHeadersInclude(oaiData.custom_include_headers);
    const hasError = !inc.valid || !exc.valid || !hdr.valid;
    const activeFields =
      (inc.valid && inc.count > 0 ? 1 : 0) +
      (exc.valid && exc.count > 0 ? 1 : 0) +
      (hdr.valid && hdr.count > 0 ? 1 : 0);
    return { hasError, activeFields };
  }, [
    oaiData.custom_include_body,
    oaiData.custom_exclude_body,
    oaiData.custom_include_headers,
  ]);

  const mediaInliningEnabled = Boolean(
    oaiData.media_inlining ?? oaiData.image_inlining ?? true,
  );
  const activeImageQuality = INLINE_IMAGE_QUALITY_OPTIONS.some(
    (o) => o.value === String(oaiData.inline_image_quality || '').toLowerCase(),
  )
    ? String(oaiData.inline_image_quality).toLowerCase()
    : 'auto';

  const rawContinuePostfix =
    oaiData.continue_postfix !== undefined && oaiData.continue_postfix !== null
      ? String(oaiData.continue_postfix)
      : ' ';
  const activeContinuePostfix = CONTINUE_POSTFIX_OPTIONS.some(
    (o) => o.value === rawContinuePostfix,
  )
    ? rawContinuePostfix
    : ' ';

  return (
    <>
      <SettingsGroup title="Prompt Processing & Behavior" icon="sparkles">
        <SettingsCard
          title="Use System Prompt"
          description="Send leading system instructions in the native API system / systemInstruction field instead of user messages"
          checked={resolveEffectiveUseSysprompt(oaiData, activeModelMeta)}
          onToggle={(val) =>
            patchOaiField?.({
              use_sysprompt: val,
              claude_use_sysprompt: val,
              use_makersuite_sysprompt: val,
            })
          }
        />

        <SettingsCard
          title="Squash Consecutive System Messages"
          description="Merge adjacent leading system blocks into a single system message before applying post-processing"
          checked={Boolean(oaiData.squash_system_messages ?? true)}
          onToggle={(val) => patchOaiField?.({ squash_system_messages: val })}
        />

        <SettingsCard
          title="Prompt Post-Processing"
          description="Role merging & alternation rules sent to the model API"
        >
          <Dropdown
            options={PROMPT_POST_PROCESSING_OPTIONS}
            value={String(oaiData.custom_prompt_post_processing || '')}
            searchable={false}
            allowStars={false}
            onChange={(val) => patchOaiField?.({ custom_prompt_post_processing: val })}
          />
        </SettingsCard>

        <SettingsCard
          title="Character Names Behavior"
          description="How speaker names are attached to chat messages"
        >
          <Dropdown
            options={NAMES_BEHAVIOR_OPTIONS}
            value={resolveNamesBehaviorValue(oaiData)}
            searchable={false}
            allowStars={false}
            onChange={(val) => {
              const num = Number(val);
              patchOaiField?.({
                names_behavior: num,
                names_in_completion: num === 1 || num === 2,
              });
            }}
          />
        </SettingsCard>

        <SettingsCard
          title="Continue Postfix"
          description="Separator inserted before the next chunk when continuing an assistant message"
        >
          <Dropdown
            options={CONTINUE_POSTFIX_OPTIONS}
            value={activeContinuePostfix}
            searchable={false}
            allowStars={false}
            onChange={(val) => patchOaiField?.({ continue_postfix: val })}
          />
        </SettingsCard>

        <SettingsCard
          title="Continue Prefill"
          description="Send the last message as an assistant turn instead of appending a system continue nudge"
          checked={Boolean(oaiData.continue_prefill ?? false)}
          onToggle={(val) => patchOaiField?.({ continue_prefill: val })}
        />

        <SettingsCard
          title="True Non-Streaming Upstream Requests (No SSE)"
          description="When Streaming is disabled, also send stream: false (and :generateContent on Gemini) directly to the upstream provider instead of buffering an SSE stream on the server"
          checked={Boolean(oaiData.upstream_non_streaming ?? false)}
          onToggle={(val) =>
            patchOaiField?.(
              val
                ? { stream_openai: false, upstream_non_streaming: true }
                : { upstream_non_streaming: false },
            )
          }
        />

        {mediaInliningEnabled && (
          <SettingsCard
            title="Inline Image Quality"
            description="Resolution tier for vision image attachments"
            wrapNarrow
            control={
              <ToggleGroup
                size="sm"
                options={INLINE_IMAGE_QUALITY_OPTIONS}
                value={activeImageQuality}
                onChange={(val) => patchOaiField?.({ inline_image_quality: val })}
              />
            }
          />
        )}
      </SettingsGroup>

      <PresetPromptsUtilities oaiData={oaiData} patchOaiField={patchOaiField} />

      <SettingsGroup title="Additional Parameters" icon="fileCode">
        <SettingsExpander
          title="Request Body & Header Overrides"
          description="Custom YAML / JSON request body parameters & HTTP headers"
          defaultOpen={additionalDiag.hasError || additionalDiag.activeFields > 0}
          badge={
            additionalDiag.hasError ? (
              <Badge variant="danger" size="sm" mono icon="errorCircle">
                YAML Error
              </Badge>
            ) : additionalDiag.activeFields > 0 ? (
              <Badge variant="tonal" size="sm" mono icon="check">
                {additionalDiag.activeFields} active
              </Badge>
            ) : null
          }
        >
          <SettingsSubRow>
            <YamlCodeField
              id="bb-custom-include-body"
              label="Include Body Parameters"
              hint="Merged into request body; auto-maps standard keys & safetySettings across OpenAI, Claude & Gemini."
              mode="object"
              rows={4}
              placeholder={`stop: ["."]\nsafetySettings:\n  HATE_SPEECH: OFF`}
              value={String(oaiData.custom_include_body || '')}
              onChange={(val) => patchOaiField?.({ custom_include_body: val })}
            />
          </SettingsSubRow>

          <SettingsSubRow>
            <YamlCodeField
              id="bb-custom-exclude-body"
              label="Exclude Body Parameters"
              hint="Removed from the outgoing JSON body right before sending."
              mode="exclude-keys"
              rows={3}
              placeholder={`- frequency_penalty\n- presence_penalty`}
              value={String(oaiData.custom_exclude_body || '')}
              onChange={(val) => patchOaiField?.({ custom_exclude_body: val })}
            />
          </SettingsSubRow>

          <SettingsSubRow>
            <YamlCodeField
              id="bb-custom-include-headers"
              label="Include Request Headers"
              hint="Extra HTTP headers attached to generation requests."
              mode="headers"
              rows={3}
              placeholder={`anthropic-beta: output-128k-2025-02-19\nX-Custom-Header: value`}
              value={String(oaiData.custom_include_headers || '')}
              onChange={(val) => patchOaiField?.({ custom_include_headers: val })}
            />
          </SettingsSubRow>
        </SettingsExpander>
      </SettingsGroup>
    </>
  );
}
