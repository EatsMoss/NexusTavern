import React, { useState } from 'react';
import { CHAT_PORTRAIT_SCALE } from '@core/chats/chatPortraitPresentation.js';
import { maybePlayCompletionChime, maybePlayGenerationErrorChime } from '@core/customization/customizationRuntimeStore.js';
import {
  DEFAULT_STREAMING_TIMEOUT_SETTINGS,
  STREAMING_TIMEOUT_LIMITS,
} from '@core/customization/streamingTimeoutSettings.js';
import {
  DEFAULT_GROUP_LIQUID_TEMPLATES,
  normalizeLiquidTemplateSettings,
  validateLiquidTemplate,
} from '@core/macros/liquidEngine.js';
import {
  Icon,
  Badge,
  BookmarkRibbons,
  Button,
  Dropdown,
  FilterChipStrip,
  Slider,
  Textarea,
  SettingsGroup,
  SettingsCard,
  SettingsExpander,
  SettingsSubRow,
  HelpTooltip,
} from '@ui/index.js';

const LIQUID_GROUP_SLOT_TABS = [
  { id: 'description', label: 'Descriptions' },
  { id: 'personality', label: 'Personalities' },
  { id: 'scenario', label: 'Scenarios' },
  { id: 'examples', label: 'Examples' },
];

const ENTER_SEND_OPTIONS = [
  { value: 'enter', label: 'Enter' },
  { value: 'ctrl-enter', label: 'Ctrl+Enter' },
  { value: 'button-only', label: 'Button' },
];

const EXAMPLE_BEHAVIOR_OPTIONS = [
  { value: 'normal', label: 'Push-Out' },
  { value: 'keep', label: 'Keep' },
  { value: 'strip', label: 'Strip' },
];

const PORTRAIT_ANIM_MODE_OPTIONS = [
  { value: 'full', label: 'Hero Flight' },
  { value: 'fast', label: 'Simple & Fast' },
];

const STREAMING_TIMEOUT_CONTROLS = [
  {
    key: 'chat-stream-initial-wait',
    field: 'streamingInitialWaitSeconds',
    label: 'Initial Wait',
    hint: 'Wait for the first text or reasoning before starting the retry countdown.',
    unit: 's',
  },
  {
    key: 'chat-stream-retry-countdown',
    field: 'streamingRetryCountdownSeconds',
    label: 'Retry Countdown',
    hint: 'Keep waiting before cancelling the stalled request. Arriving text or reasoning cancels the retry. After cancellation, wait 5s for the proxy to release the request on every retry, unless the proxy requests a longer delay.',
    unit: 's',
  },
  {
    key: 'chat-stream-max-retries',
    field: 'streamingMaxRetries',
    label: 'Maximum Retries',
    hint: 'Retries after the initial request: 3 allows up to 4 requests. 0 disables retries, not timeouts.',
    unit: '',
  },
  {
    key: 'chat-stream-inactivity-timeout',
    field: 'streamingInactivityTimeoutSeconds',
    label: 'Stream Inactivity Timeout',
    hint: 'Maximum pause after text or reasoning starts. Keep partial output; never automatically regenerate.',
    unit: 's',
  },
];

export function ChatAndAiSection({
  customization,
  forceOpen = false,
  visibleKeys = null,
}) {
  const { config, updateConfig } = customization;
  const ai = config.chatAndAi;
  const cache = ai.promptCaching;
  const groupChat = ai.groupChat || { subprompts: true, excludeExamples: false, systemPromptEnabled: true };
  const liquid = normalizeLiquidTemplateSettings(ai.liquidTemplates);
  const [activeLiquidSlot, setActiveLiquidSlot] = useState('description');

  const patchAi = (patch) => updateConfig({ chatAndAi: patch });
  const patchCache = (patch) =>
    updateConfig({ chatAndAi: { promptCaching: patch } });
  const patchGroupChat = (patch) =>
    updateConfig({ chatAndAi: { groupChat: { ...groupChat, ...patch } } });
  const patchLiquid = (patch) =>
    updateConfig({
      chatAndAi: {
        liquidTemplates: {
          ...liquid,
          ...patch,
          ...(patch.groupTemplates
            ? { groupTemplates: { ...liquid.groupTemplates, ...patch.groupTemplates } }
            : {}),
        },
      },
    });
  const activeLiquidValue =
    liquid.groupTemplates?.[activeLiquidSlot] ??
    DEFAULT_GROUP_LIQUID_TEMPLATES[activeLiquidSlot] ??
    '';
  const activeLiquidValidation = liquid.enabled
    ? validateLiquidTemplate(activeLiquidValue)
    : { ok: true, error: null };
  const show = (key) => !visibleKeys || visibleKeys.has(key);
  const showAnyInput =
    show('chat-enter-send') ||
    show('chat-empty-continue') ||
    show('chat-restore-draft') ||
    show('chat-confirm-delete') ||
    show('chat-double-click-edit');
  const showAnyStreaming =
    show('chat-auto-scroll') || show('chat-smooth-stream') || show('chat-chime') || show('chat-error-chime');
  const showAnyTimeouts = STREAMING_TIMEOUT_CONTROLS.some(({ key }) => show(key));
  const showAnyCardDisplay =
    show('chat-badges') ||
    show('chat-hide-portraits') ||
    show('chat-portrait-scale') ||
    show('chat-floating-avatar') ||
    show('chat-mobile-swipes') ||
    show('chat-character-enter');

  const badgeChipItems = [
    {
      id: 'showMessageTimer',
      label: 'Timer & Speed',
      icon: 'timer',
      active: Boolean(ai.showMessageTimer),
      title: 'Include generation duration and tokens/sec in message metadata tooltips',
    },
    {
      id: 'showMessageTimestamps',
      label: 'Timestamps',
      icon: 'clock',
      active: Boolean(ai.showMessageTimestamps),
      title: 'Show send time after the author and message counter; hover for full metadata',
    },
    {
      id: 'showModelIcons',
      label: 'Model Icon',
      icon: 'robot',
      active: Boolean(ai.showModelIcons),
      title: 'Show the model emblem after each AI message author',
    },
    {
      id: 'showMessageIds',
      label: '#IDs',
      icon: 'hashtag',
      active: Boolean(ai.showMessageIds),
      title: 'Display sequential #1, #2, #3 index tag',
    },
    {
      id: 'showMessageTokens',
      label: 'Tokens',
      icon: 'code',
      active: Boolean(ai.showMessageTokens),
      title: 'Include estimated token counts in message metadata tooltips',
    },
  ];
  const activeBadgeCount = badgeChipItems.filter((b) => b.active).length;

  const activeHygieneCount = [
    ai.trimSpaces,
    ai.collapseNewlines,
    ai.autoFixMarkdown,
    ai.trimIncompleteSentences,
  ].filter(Boolean).length;

  return (
    <>
      {showAnyInput && (
        <SettingsGroup title="Composer & Input Shortcuts">
          {show('chat-enter-send') && (
            <SettingsCard
              title="Send Shortcut"
              description="Keyboard shortcut to send messages (Shift+Enter inserts a line break)"
              wrapNarrow
              control={
                <Dropdown
                  searchable={false}
                  allowStars={false}
                  value={ai.enterToSend}
                  onChange={(enterToSend) => patchAi({ enterToSend })}
                  options={ENTER_SEND_OPTIONS}
                />
              }
            />
          )}

          {show('chat-empty-continue') && (
            <SettingsCard
              title="Send Empty Input to Continue"
              description="Submitting an empty composer continues the last AI reply"
              checked={Boolean(ai.sendEmptyToContinue)}
              onToggle={(sendEmptyToContinue) => patchAi({ sendEmptyToContinue })}
            />
          )}

          {show('chat-restore-draft') && (
            <SettingsCard
              title="Restore Unsaved Composer Draft"
              description="Keep typed message text across page reloads"
              checked={Boolean(ai.restoreUnsavedDraft)}
              onToggle={(restoreUnsavedDraft) => patchAi({ restoreUnsavedDraft })}
            />
          )}

          {show('chat-confirm-delete') && (
            <SettingsCard
              title="Confirm Message Deletion"
              description="Ask before deleting messages from the timeline"
              checked={Boolean(ai.confirmMessageDelete)}
              onToggle={(confirmMessageDelete) => patchAi({ confirmMessageDelete })}
            />
          )}

          {show('chat-double-click-edit') && (
            <SettingsCard
              title="Double-Click Message to Edit"
              description="Open Delta Editor by double-clicking message prose"
              checked={ai.clickMessageToEdit === 'double-click'}
              onToggle={(on) => patchAi({ clickMessageToEdit: on ? 'double-click' : 'off' })}
            />
          )}
        </SettingsGroup>
      )}

      {showAnyStreaming && (
        <SettingsGroup title="Live Streaming & Audio Feedback">
          {show('chat-auto-scroll') && (
            <SettingsCard
              title="Auto-Scroll During Streaming"
              description="Follow live tokens while pinned to the bottom of the chat"
              checked={Boolean(ai.autoScrollOnStream)}
              onToggle={(autoScrollOnStream) => patchAi({ autoScrollOnStream })}
            />
          )}

          {show('chat-smooth-stream') && (
            ai.reasoningAutoParse !== false ? (
              <SettingsExpander
                title="Smooth Word-Paced Streaming"
                description="Silky word-boundary reveal during live generation"
                checked={Boolean(ai.smoothStreaming)}
                onToggle={(smoothStreaming) => patchAi({ smoothStreaming })}
                defaultOpen={Boolean(ai.smoothStreaming)}
                forceOpen={forceOpen}
              >
                <SettingsSubRow
                  title="Bypass Smoothing in Thinking Blocks"
                  description="Render Chain-of-Thought deltas immediately without pacing"
                  checked={Boolean(ai.bypassSmoothingInThinking)}
                  onToggle={(bypassSmoothingInThinking) => patchAi({ bypassSmoothingInThinking })}
                />
              </SettingsExpander>
            ) : (
              <SettingsCard
                title="Smooth Word-Paced Streaming"
                description="Silky word-boundary reveal during live generation"
                checked={Boolean(ai.smoothStreaming)}
                onToggle={(smoothStreaming) => patchAi({ smoothStreaming })}
              />
            )
          )}

          {show('chat-chime') && (
            <SettingsExpander
              title="Completion Chime"
              description="Play a chime when a reply finishes"
              checked={Boolean(ai.playCompletionSound)}
              onToggle={(playCompletionSound) => patchAi({ playCompletionSound })}
              defaultOpen={Boolean(ai.playCompletionSound)}
              forceOpen={forceOpen}
              actions={
                ai.playCompletionSound ? (
                  <Button
                    variant="b2"
                    size="sm"
                    icon="volumeUp"
                    onClick={() =>
                      maybePlayCompletionChime({
                        playCompletionSound: true,
                        soundOnlyWhenUnfocused: false,
                      })
                    }
                  >
                    Preview
                  </Button>
                ) : null
              }
            >
              <SettingsSubRow
                title="Background Tab Only"
                description="Play chime only when the browser window is unfocused"
                checked={Boolean(ai.soundOnlyWhenUnfocused)}
                onToggle={(soundOnlyWhenUnfocused) => patchAi({ soundOnlyWhenUnfocused })}
              />
            </SettingsExpander>
          )}
          {show('chat-error-chime') && (
            <SettingsCard
              title="Error Chime"
              description="Error chime; independent of completion and background-only settings"
              checked={Boolean(ai.playErrorSound)}
              onToggle={(playErrorSound) => patchAi({ playErrorSound })}
              control={
                ai.playErrorSound ? (
                  <Button
                    variant="b2"
                    size="sm"
                    icon="volumeUp"
                    onClick={(event) => {
                      event.stopPropagation();
                      maybePlayGenerationErrorChime({ playErrorSound: true });
                    }}
                  >
                    Preview
                  </Button>
                ) : null
              }
            />
          )}
        </SettingsGroup>
      )}

      {showAnyTimeouts && (
        <SettingsGroup
          title="Streaming Timeouts & Retries"
          description="Reasoning counts as progress; heartbeats do not. Tool execution and confirmation do not count toward timeouts."
        >
          {STREAMING_TIMEOUT_CONTROLS.filter(({ key }) => show(key)).map(({ key, field, label, hint, unit }) => (
            <Slider
              key={key}
              variant="row"
              label={label}
              hint={hint}
              value={ai[field]}
              min={STREAMING_TIMEOUT_LIMITS[field].min}
              max={STREAMING_TIMEOUT_LIMITS[field].max}
              step={1}
              unit={unit}
              defaultValue={DEFAULT_STREAMING_TIMEOUT_SETTINGS[field]}
              onChange={(value) => patchAi({ [field]: value })}
            />
          ))}
        </SettingsGroup>
      )}

      {showAnyCardDisplay && (
        <SettingsGroup title="Message Cards, Portraits & Touch">
          {show('chat-badges') && (
            <SettingsCard
              title="Message Metadata & Badges"
              description="Show send time in the header; full metadata appears on hover or touch"
              badge={
                <Badge counter variant="neutral" size="sm" mono>
                  {activeBadgeCount}/5
                </Badge>
              }
              control={
                <Button
                  variant="b2"
                  size="sm"
                  onClick={() => {
                    const enableAll = activeBadgeCount < badgeChipItems.length;
                    patchAi({
                      showMessageTimer: enableAll,
                      showMessageTimestamps: enableAll,
                      showModelIcons: enableAll,
                      showMessageIds: enableAll,
                      showMessageTokens: enableAll,
                    });
                  }}
                >
                  {activeBadgeCount < badgeChipItems.length ? 'Show All' : 'Hide All'}
                </Button>
              }
            >
              <FilterChipStrip
                role="group"
                ariaLabel="Message metadata and speaker badges"
                fullWidth={false}
                wrap
                items={badgeChipItems}
                onChange={(fieldKey) => patchAi({ [fieldKey]: !ai[fieldKey] })}
              />
            </SettingsCard>
          )}
          {show('chat-hide-portraits') && (
            <SettingsCard
              title="Hide Chat Portraits"
              description="Hide portraits in chat"
              checked={Boolean(ai.hideChatAvatars)}
              onToggle={(hideChatAvatars) => patchAi({ hideChatAvatars })}
            />
          )}
          {show('chat-portrait-scale') && (
            <Slider
              variant="row"
              label="Chat Portrait Size"
              description="Chat portrait size; keeps the 2:3 aspect ratio"
              value={config.chatPortraitScale}
              {...CHAT_PORTRAIT_SCALE}
              unit="%"
              onChange={(chatPortraitScale) => updateConfig({ chatPortraitScale })}
            />
          )}
          {show('chat-floating-avatar') && (
            <SettingsCard
              title="Floating Avatar Animation"
              description="Gentle idle floating motion on the latest side portrait"
              checked={ai.floatingChatAvatar !== false}
              onToggle={(floatingChatAvatar) => patchAi({ floatingChatAvatar })}
            />
          )}
          {show('chat-mobile-swipes') && (
            <SettingsCard
              title="Mobile Horizontal Swipe Gestures"
              description="Swipe left/right on touchscreens to switch or generate replies"
              checked={Boolean(ai.mobileSwipeGestures)}
              onToggle={(mobileSwipeGestures) => patchAi({ mobileSwipeGestures })}
            />
          )}
          {show('chat-character-enter') && (
            <SettingsExpander
              title="Character Entry Animation"
              description="Portrait reveal animation when opening a character"
              checked={ai.characterEnterAnimationsEnabled !== false}
              onToggle={(characterEnterAnimationsEnabled) =>
                patchAi({ characterEnterAnimationsEnabled })
              }
              defaultOpen={false}
              forceOpen={forceOpen}
            >
              <SettingsSubRow
                title="Portrait Reveal Animation"
                description="Choose Hero FLIP flight into the chat or a quick, minimal fade reveal"
                wrapNarrow
                control={
                  <Dropdown
                    searchable={false}
                    allowStars={false}
                    value={ai.characterEnterPortraitMode === 'fast' ? 'fast' : 'full'}
                    onChange={(characterEnterPortraitMode) =>
                      patchAi({ characterEnterPortraitMode })
                    }
                    options={PORTRAIT_ANIM_MODE_OPTIONS}
                  />
                }
              />
            </SettingsExpander>
          )}
        </SettingsGroup>
      )}

      {show('chat-text-hygiene') && (
        <SettingsGroup title="Text Formatting & Hygiene">
          <SettingsExpander
            title="Automatic Text Hygiene (ST Formatting)"
            description="Auto-clean stray spaces, excess blank lines, and unclosed Markdown"
            defaultOpen={false}
            forceOpen={forceOpen}
            badge={
              <Badge counter variant={activeHygieneCount > 0 ? 'tonal' : 'neutral'} size="sm" mono>
                {activeHygieneCount}/4 active
              </Badge>
            }
          >
            <SettingsSubRow
              title="Trim Trailing & Edge Spaces"
              description="Strip stray whitespace from prompt history and AI replies"
              checked={Boolean(ai.trimSpaces)}
              onToggle={(trimSpaces) => patchAi({ trimSpaces })}
            />
            <SettingsSubRow
              title="Collapse Consecutive Newlines"
              description="Normalize 3+ blank lines into clean paragraph breaks"
              checked={Boolean(ai.collapseNewlines)}
              onToggle={(collapseNewlines) => patchAi({ collapseNewlines })}
            />
            <SettingsSubRow
              title="Auto-Fix Unclosed Markdown & Quotes"
              description="Automatically close missing *, **, `, quotes & RP apostrophes"
              checked={Boolean(ai.autoFixMarkdown)}
              onToggle={(autoFixMarkdown) => patchAi({ autoFixMarkdown })}
            />
            <SettingsSubRow
              title="Trim Incomplete Trailing Sentences"
              description="Cut unfinished final clauses when generation hits max_tokens"
              checked={Boolean(ai.trimIncompleteSentences)}
              onToggle={(trimIncompleteSentences) => patchAi({ trimIncompleteSentences })}
            />
          </SettingsExpander>
        </SettingsGroup>
      )}

      {show('ai-reasoning') && (
        <SettingsGroup title="Chain-of-Thought Reasoning">
          <SettingsExpander
            title="Chain-of-Thought (<think>)"
            description="Extract inline <think> / <reasoning> tags into a collapsible pill"
            checked={Boolean(ai.reasoningAutoParse)}
            onToggle={(reasoningAutoParse) => patchAi({ reasoningAutoParse })}
            defaultOpen={Boolean(ai.reasoningAutoParse)}
            forceOpen={forceOpen}
          >
            <SettingsSubRow
              title="Auto-Expand Reasoning Pill"
              description="Open Chain-of-Thought traces by default"
              checked={Boolean(ai.reasoningAutoExpand)}
              onToggle={(reasoningAutoExpand) => patchAi({ reasoningAutoExpand })}
            />
            <SettingsSubRow
              title="Include Previous Reasoning in Prompts"
              description="Re-send recent <think> blocks into the model context"
              checked={Boolean(ai.reasoningIncludeInPrompts)}
              onToggle={(reasoningIncludeInPrompts) => patchAi({ reasoningIncludeInPrompts })}
            >
              {ai.reasoningIncludeInPrompts && (
                <Slider
                  variant="flat"
                  label="Max Reasoning Blocks Sent"
                  hint="Counted from the end of the chat"
                  value={ai.reasoningMaxAdditions}
                  min={1}
                  max={16}
                  step={1}
                  defaultValue={2}
                  onChange={(reasoningMaxAdditions) => patchAi({ reasoningMaxAdditions })}
                />
              )}
            </SettingsSubRow>
          </SettingsExpander>
        </SettingsGroup>
      )}

      {show('ai-card-context') && (
        <SettingsGroup title="Character Card Context Overrides">
          <SettingsCard
            title="Example Dialogues"
            description="Gradual push-out, always keep in context, or strip completely"
            wrapNarrow
            control={
              <Dropdown
                searchable={false}
                allowStars={false}
                value={ai.exampleMessagesBehavior}
                onChange={(exampleMessagesBehavior) => patchAi({ exampleMessagesBehavior })}
                options={EXAMPLE_BEHAVIOR_OPTIONS}
              />
            }
          />

          <SettingsCard
            title="Prefer Card System Prompt"
            description="Allow character card System Prompt override when present"
            checked={Boolean(ai.preferCharacterPrompt)}
            onToggle={(preferCharacterPrompt) => patchAi({ preferCharacterPrompt })}
          />

          <SettingsCard
            title="Prefer Card Post-History Instructions"
            description="Allow character card Post-History override when present"
            checked={Boolean(ai.preferCharacterJailbreak)}
            onToggle={(preferCharacterJailbreak) => patchAi({ preferCharacterJailbreak })}
          />
        </SettingsGroup>
      )}

      {show('ai-prompt-caching') && (
        <SettingsGroup title="LLM Prompt Caching">
          <SettingsExpander
            title="Ephemeral Prompt Caching"
              description="Saves up to 90% input cost on Anthropic & Claude via OpenRouter"
              checked={Boolean(cache.enabled)}
              onToggle={(enabled) => patchCache({ enabled })}
              defaultOpen={Boolean(cache.enabled)}
              forceOpen={forceOpen}
              tooltip={
                <HelpTooltip
                  placement="top"
                  ariaLabel="When does Prompt Caching work?"
                  content={
                    <div className="bb-m3-tooltip-detail">
                      <div className="bb-m3-tooltip-detail__head">
                        <Icon name="bolt" size={13} />
                        <span>When Prompt Caching Works</span>
                      </div>
                      <div className="bb-m3-tooltip-detail__row">
                        <span className="bb-m3-tooltip-detail__label">Works</span>
                        <span className="bb-m3-tooltip-detail__value">
                          Personal API keys (Anthropic, OpenRouter, Google AI, OpenAI, DeepSeek, xAI)
                          or sticky-key proxies when the prompt exceeds ~1,024–2,048 tok and is reused
                          within TTL (5m / 1h).
                        </span>
                      </div>
                      <div className="bb-m3-tooltip-detail__row">
                        <span className="bb-m3-tooltip-detail__label">0 Cached</span>
                        <span className="bb-m3-tooltip-detail__value">
                          Multi-key RP proxies rotating pooled keys per request (cache is isolated per
                          upstream API key/project), stealth/experimental models without implicit
                          cache, expired TTL, or macros changing the prompt start.
                        </span>
                      </div>
                      <div className="bb-m3-tooltip-detail__row">
                        <span className="bb-m3-tooltip-detail__label">Badge</span>
                        <span className="bb-m3-tooltip-detail__value">
                          Shown contextually in Prompt Manager only when cache read/write is active.
                        </span>
                      </div>
                    </div>
                  }
                />
              }
            >
              <SettingsSubRow
                title="Cache System & Character Prefix"
                description="Place cache breakpoint on the assembled system prompt"
                disabled={!cache.enabled}
                checked={Boolean(cache.cacheSystemPrompt)}
                onToggle={(cacheSystemPrompt) => patchCache({ cacheSystemPrompt })}
              />
              <SettingsSubRow
                title="Cache Conversation History"
                description="Place rolling cache breakpoint near the tail of chat history"
                disabled={!cache.enabled}
                checked={Boolean(cache.cacheHistoryAtDepth)}
                onToggle={(cacheHistoryAtDepth) => patchCache({ cacheHistoryAtDepth })}
              >
                {cache.enabled && cache.cacheHistoryAtDepth && (
                  <Slider
                    variant="flat"
                    label="History Breakpoint Depth"
                    hint="Messages from the end of the conversation"
                    value={cache.historyDepth}
                    min={1}
                    max={10}
                    step={1}
                    defaultValue={6}
                    onChange={(historyDepth) => patchCache({ historyDepth })}
                  />
                )}
              </SettingsSubRow>
              <SettingsSubRow
                title="Cache Time-to-Live (TTL)"
                description="Standard 5m window or extended 1h TTL for Claude"
                disabled={!cache.enabled}
                control={
                  <Dropdown
                    searchable={false}
                    allowStars={false}
                    disabled={!cache.enabled}
                    value={cache.ttl}
                    onChange={(ttl) => patchCache({ ttl })}
                    options={[
                      { value: '5m', label: '5m TTL' },
                      { value: '1h', label: '1h TTL' },
                    ]}
                  />
                }
              />
              <SettingsSubRow
                title="Enable on Custom Claude Proxies"
                description="Forward cache_control blocks to custom/RP proxies running Claude"
                disabled={!cache.enabled}
                checked={Boolean(cache.enableOnProxies)}
                onToggle={(enableOnProxies) => patchCache({ enableOnProxies })}
              />
          </SettingsExpander>
        </SettingsGroup>
      )}

      {show('ai-group-prompt') && (
        <SettingsGroup
          title="Group Prompt Assembly"
          description="Controls how active member cards and dynamic portrait tags are packaged into group chat prompts."
        >
          <SettingsCard
            icon="sparkles"
            title="Section instructions (SubPrompts)"
            description="Add concise AI guidance headers to character description, personality, scenario, and example blocks."
            checked={Boolean(groupChat.subprompts)}
            onToggle={(subprompts) => patchGroupChat({ subprompts })}
          />
          <SettingsCard
            icon="scissors"
            title="Exclude dialogue examples"
            description="Strip character dialogue example blocks from group prompts to save context tokens."
            checked={Boolean(groupChat.excludeExamples)}
            onToggle={(excludeExamples) => patchGroupChat({ excludeExamples })}
          />
          <SettingsCard
            icon="users"
            title="Character portrait tags (<replied_chars>)"
            description="Ask the model to append <replied_chars>Name1, Name2</replied_chars> at the end of each reply (never sent in chat history) to drive dynamic portraits and speaker stacks."
            checked={Boolean(groupChat.systemPromptEnabled)}
            onToggle={(systemPromptEnabled) => patchGroupChat({ systemPromptEnabled })}
          />
        </SettingsGroup>
      )}

      {show('ai-liquid-templates') && (
        <SettingsGroup title="Prompt Templates (LiquidJS)">
          <SettingsExpander
            title="LiquidJS Template Engine"
            description="Enable {% if %}, {% for %}, and custom LiquidJS card wrappers for group chats and prompts"
            checked={Boolean(liquid.enabled)}
            onToggle={(enabled) => patchLiquid({ enabled })}
            defaultOpen={Boolean(liquid.enabled)}
            forceOpen={forceOpen}
            tooltip={
              <HelpTooltip
                placement="top"
                ariaLabel="How LiquidJS Prompt Templates work"
                content={
                  <div className="bb-m3-tooltip-detail">
                    <div className="bb-m3-tooltip-detail__head">
                      <Icon name="code" size={13} />
                      <span>LiquidJS Prompt Templates</span>
                    </div>
                    <div className="bb-m3-tooltip-detail__row">
                      <span className="bb-m3-tooltip-detail__label">Compatibility</span>
                      <span className="bb-m3-tooltip-detail__value">
                        Legacy SillyTavern macros (&#123;&#123;char&#125;&#125;, &#123;&#123;user&#125;&#125;,
                        &#123;&#123;random:...&#125;&#125;, &#123;&#123;setvar::...&#125;&#125;) remain 100% compatible.
                      </span>
                    </div>
                    <div className="bb-m3-tooltip-detail__row">
                      <span className="bb-m3-tooltip-detail__label">Variables</span>
                      <span className="bb-m3-tooltip-detail__value bb-m3-tooltip-detail__value--mono">
                        characters, members, group, user, char, persona, scenario_override, messages, settings
                      </span>
                    </div>
                    <div className="bb-m3-tooltip-detail__row">
                      <span className="bb-m3-tooltip-detail__label">Fallback</span>
                      <span className="bb-m3-tooltip-detail__value">
                        Syntax errors never break generation — the compiler falls back cleanly to the default output.
                      </span>
                    </div>
                  </div>
                }
              />
            }
          >
            <SettingsSubRow
              title="Evaluate Liquid in All Prompts"
              description="Allow LiquidJS tags and filters inside Prompt Manager entries across both solo and group chats"
              disabled={!liquid.enabled}
              checked={Boolean(liquid.evaluateGlobalPrompts)}
              onToggle={(evaluateGlobalPrompts) => patchLiquid({ evaluateGlobalPrompts })}
            />
            <SettingsSubRow
              title="Group Chat Card Templates"
              description="Customize the LiquidJS wrappers used to assemble active member descriptions, personalities, scenarios, and dialogue examples"
              disabled={!liquid.enabled}
              control={
                <Button
                  variant="b2"
                  size="sm"
                  disabled={!liquid.enabled}
                  onClick={() =>
                    patchLiquid({
                      groupTemplates: { ...DEFAULT_GROUP_LIQUID_TEMPLATES },
                    })
                  }
                >
                  Reset Defaults
                </Button>
              }
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '6px' }}>
                <BookmarkRibbons
                  variant="secondary"
                  ariaLabel="Group card LiquidJS template slot"
                  tabs={LIQUID_GROUP_SLOT_TABS}
                  activeId={activeLiquidSlot}
                  onChange={setActiveLiquidSlot}
                />
                <Textarea
                  monospace
                  rows={10}
                  disabled={!liquid.enabled}
                  value={activeLiquidValue}
                  onChange={(e) =>
                    patchLiquid({
                      groupTemplates: { [activeLiquidSlot]: e.target.value },
                    })
                  }
                />
                {!activeLiquidValidation.ok && (
                  <Badge variant="danger" size="sm">
                    Syntax error: {activeLiquidValidation.error}
                  </Badge>
                )}
              </div>
            </SettingsSubRow>
          </SettingsExpander>
        </SettingsGroup>
      )}
    </>
  );
}


