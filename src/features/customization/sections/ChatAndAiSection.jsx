import React from 'react';
import { maybePlayCompletionChime } from '@core/customization/customizationRuntimeStore.js';
import {
  Icon,
  Badge,
  Button,
  ToggleGroup,
  Slider,
  Dropdown,
  SettingsGroup,
  SettingsCard,
  SettingsExpander,
  SettingsSubRow,
  HelpTooltip,
} from '@ui/index.js';

const ENTER_SEND_OPTIONS = [
  { value: 'enter', label: 'Enter to Send (Shift+Enter = New Line)' },
  { value: 'ctrl-enter', label: 'Ctrl+Enter to Send (Enter = New Line)' },
  { value: 'button-only', label: 'Send Button Only' },
];

const TAIL_WINDOW_OPTIONS = [
  { value: 15, label: '15 Messages (Fastest)' },
  { value: 20, label: '20 Messages (Default)' },
  { value: 30, label: '30 Messages' },
  { value: 50, label: '50 Messages' },
];

const EXAMPLE_BEHAVIOR_OPTIONS = [
  { value: 'normal', label: 'Gradual Push-Out (Default)' },
  { value: 'keep', label: 'Always Keep in Context' },
  { value: 'strip', label: 'Never Include (Strip)' },
];

export function ChatAndAiSection({
  customization,
  forceOpen = false,
  visibleKeys = null,
}) {
  const { config, updateConfig } = customization;
  const ai = config.chatAndAi;
  const cache = ai.promptCaching;

  const patchAi = (patch) => updateConfig({ chatAndAi: patch });
  const patchCache = (patch) =>
    updateConfig({ chatAndAi: { promptCaching: patch } });
  const show = (key) => !visibleKeys || visibleKeys.has(key);

  return (
    <>
      {show('chatai-input') && (
        <>
          <SettingsGroup title="Composer & Input Shortcuts" icon="keyboard">
            <SettingsCard
              icon="keyboard"
              title="Enter Key Behavior"
              description="Choose how keyboard shortcuts submit or insert line breaks"
            >
              <Dropdown
                searchable={false}
                allowStars={false}
                options={ENTER_SEND_OPTIONS}
                value={ai.enterToSend}
                onChange={(enterToSend) => patchAi({ enterToSend })}
              />
            </SettingsCard>

            <SettingsCard
              icon="send"
              title="Send Empty Input to Continue"
              description="Submitting an empty composer continues the last AI reply"
              checked={Boolean(ai.sendEmptyToContinue)}
              onToggle={(sendEmptyToContinue) => patchAi({ sendEmptyToContinue })}
            />

            <SettingsCard
              icon="editNote"
              title="Restore Unsaved Composer Draft"
              description="Keep typed message text across page reloads"
              checked={Boolean(ai.restoreUnsavedDraft)}
              onToggle={(restoreUnsavedDraft) => patchAi({ restoreUnsavedDraft })}
            />

            <SettingsCard
              icon="trash"
              title="Confirm Message Deletion"
              description="Ask before deleting messages from the timeline"
              checked={Boolean(ai.confirmMessageDelete)}
              onToggle={(confirmMessageDelete) => patchAi({ confirmMessageDelete })}
            />

            <SettingsCard
              icon="edit"
              title="Double-Click Message to Edit"
              description="Open Delta Editor by double-clicking message prose"
              checked={ai.clickMessageToEdit === 'double-click'}
              onToggle={(on) => patchAi({ clickMessageToEdit: on ? 'double-click' : 'off' })}
            />
          </SettingsGroup>

          <SettingsGroup title="History Window & Live Streaming" icon="bolt">
            <SettingsCard
              icon="layers"
              title="Initial Messages Window (Tail-First)"
              description="Latest messages fetched upfront; AI compiler always reads full .jsonl on disk"
            >
              <Dropdown
                searchable={false}
                allowStars={false}
                options={TAIL_WINDOW_OPTIONS}
                value={ai.tailLoadCount}
                onChange={(tailLoadCount) => patchAi({ tailLoadCount: Number(tailLoadCount) })}
              />
            </SettingsCard>

            <SettingsCard
              icon="refresh"
              title="Auto-Load Last Chat on Startup"
              description="Automatically reopen your most recent scenario and branch"
              checked={Boolean(ai.autoLoadLastChat)}
              onToggle={(autoLoadLastChat) => patchAi({ autoLoadLastChat })}
            />

            <SettingsCard
              icon="chevronDown"
              title="Auto-Scroll During Streaming"
              description="Follow live tokens while pinned to the bottom of the chat"
              checked={Boolean(ai.autoScrollOnStream)}
              onToggle={(autoScrollOnStream) => patchAi({ autoScrollOnStream })}
            />

            <SettingsExpander
              icon="sparkles"
              title="Smooth Word-Paced Streaming"
              description="Silky word-boundary reveal during live generation"
              checked={Boolean(ai.smoothStreaming)}
              onToggle={(smoothStreaming) => patchAi({ smoothStreaming })}
              defaultOpen={Boolean(ai.smoothStreaming)}
              forceOpen={forceOpen}
            >
              <SettingsSubRow
                icon="brain"
                title="Bypass Smoothing in Thinking Blocks"
                description="Render Chain-of-Thought deltas immediately without pacing"
                disabled={!ai.smoothStreaming}
                checked={Boolean(ai.bypassSmoothingInThinking)}
                onToggle={(bypassSmoothingInThinking) => patchAi({ bypassSmoothingInThinking })}
              />
            </SettingsExpander>
          </SettingsGroup>
        </>
      )}

      {show('chatai-badges') && (
        <>
          <SettingsGroup title="Message Telemetry Badges" icon="timer">
            <SettingsCard
              icon="timer"
              title="Generation Timer & Speed"
              description="Show duration and tokens/sec badge in message header"
              checked={Boolean(ai.showMessageTimer)}
              onToggle={(showMessageTimer) => patchAi({ showMessageTimer })}
            />
            <SettingsCard
              icon="clock"
              title="Message Timestamps"
              description="Show send date and time on each card"
              checked={Boolean(ai.showMessageTimestamps)}
              onToggle={(showMessageTimestamps) => patchAi({ showMessageTimestamps })}
            />
            <SettingsCard
              icon="robot"
              title="Provider & Model Icons"
              description="Show model family emblem next to speaker name"
              checked={Boolean(ai.showModelIcons)}
              onToggle={(showModelIcons) => patchAi({ showModelIcons })}
            />
            <SettingsCard
              icon="hashtag"
              title="Sequential Message #IDs"
              description="Display #1, #2, #3 index tag on message portraits"
              checked={Boolean(ai.showMessageIds)}
              onToggle={(showMessageIds) => patchAi({ showMessageIds })}
            />
            <SettingsCard
              icon="code"
              title="Message Token Count"
              description="Display estimated token badge on every card"
              checked={Boolean(ai.showMessageTokens)}
              onToggle={(showMessageTokens) => patchAi({ showMessageTokens })}
            />
          </SettingsGroup>

          <SettingsGroup title="Portraits, Touch & Media Safety" icon="eye">
            <SettingsCard
              icon="eyeOff"
              title="Hide Chat Portraits"
              description="Pure prose novel mode without side portraits in chat"
              checked={Boolean(ai.hideChatAvatars)}
              onToggle={(hideChatAvatars) => patchAi({ hideChatAvatars })}
            />
            <SettingsCard
              icon="swipe"
              title="Mobile Horizontal Swipe Gestures"
              description="Swipe left/right on touchscreens to switch or generate replies"
              checked={Boolean(ai.mobileSwipeGestures)}
              onToggle={(mobileSwipeGestures) => patchAi({ mobileSwipeGestures })}
            />
            <SettingsCard
              icon="shieldAlert"
              title="Block External Remote Media"
              description="Prevent cards from loading external https:// images or CSS URLs"
              checked={Boolean(ai.forbidExternalMedia)}
              onToggle={(forbidExternalMedia) => patchAi({ forbidExternalMedia })}
            />
          </SettingsGroup>
        </>
      )}

      {show('chatai-formatting') && (
        <>
          <SettingsGroup title="Automatic Text Hygiene (ST Formatting)" icon="autoFix">
            <SettingsCard
              icon="scissors"
              title="Trim Trailing & Edge Spaces"
              description="Strip stray whitespace from prompt history and AI replies"
              checked={Boolean(ai.trimSpaces)}
              onToggle={(trimSpaces) => patchAi({ trimSpaces })}
            />
            <SettingsCard
              icon="splitRows"
              title="Collapse Consecutive Newlines"
              description="Normalize 3+ blank lines into clean paragraph breaks"
              checked={Boolean(ai.collapseNewlines)}
              onToggle={(collapseNewlines) => patchAi({ collapseNewlines })}
            />
            <SettingsCard
              icon="autoFix"
              title="Auto-Fix Unclosed Markdown & Quotes"
              description="Automatically close missing *, **, `, quotes & RP apostrophes"
              checked={Boolean(ai.autoFixMarkdown)}
              onToggle={(autoFixMarkdown) => patchAi({ autoFixMarkdown })}
            />
            <SettingsCard
              icon="editNote"
              title="Trim Incomplete Trailing Sentences"
              description="Cut unfinished final clauses when generation hits max_tokens"
              checked={Boolean(ai.trimIncompleteSentences)}
              onToggle={(trimIncompleteSentences) => patchAi({ trimIncompleteSentences })}
            />
          </SettingsGroup>

          <SettingsGroup title="Reasoning & Audio Feedback" icon="brain">
            <SettingsExpander
              icon="brain"
              title="Chain-of-Thought (<think>)"
              description="Extract inline <think> / <reasoning> tags into a collapsible pill"
              checked={Boolean(ai.reasoningAutoParse)}
              onToggle={(reasoningAutoParse) => patchAi({ reasoningAutoParse })}
              defaultOpen={Boolean(ai.reasoningAutoParse)}
              forceOpen={forceOpen}
              badge={
                <Badge variant={ai.reasoningAutoParse ? 'tonal' : 'neutral'} size="sm" mono>
                  {ai.reasoningAutoParse ? 'Active' : 'Off'}
                </Badge>
              }
            >
              <SettingsSubRow
                icon="expand"
                title="Auto-Expand Reasoning Pill"
                description="Open Chain-of-Thought traces by default"
                checked={Boolean(ai.reasoningAutoExpand)}
                onToggle={(reasoningAutoExpand) => patchAi({ reasoningAutoExpand })}
              />
              <SettingsSubRow
                icon="layers"
                title="Include Previous Reasoning in Prompts"
                description="Re-send recent <think> blocks into the model context"
                checked={Boolean(ai.reasoningIncludeInPrompts)}
                onToggle={(reasoningIncludeInPrompts) => patchAi({ reasoningIncludeInPrompts })}
              >
                {ai.reasoningIncludeInPrompts && (
                  <Slider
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

            <SettingsExpander
              icon="volumeUp"
              title="Completion Chime"
              description="Soft two-note Web Audio chime when generation finishes"
              checked={Boolean(ai.playCompletionSound)}
              onToggle={(playCompletionSound) => patchAi({ playCompletionSound })}
              defaultOpen={Boolean(ai.playCompletionSound)}
              forceOpen={forceOpen}
              actions={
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
              }
            >
              <SettingsSubRow
                icon="moon"
                title="Background Tab Only"
                description="Play chime only when the browser window is unfocused"
                disabled={!ai.playCompletionSound}
                checked={Boolean(ai.soundOnlyWhenUnfocused)}
                onToggle={(soundOnlyWhenUnfocused) => patchAi({ soundOnlyWhenUnfocused })}
              />
            </SettingsExpander>
          </SettingsGroup>
        </>
      )}

      {show('chatai-caching') && (
        <>
          <SettingsGroup title="Character Card Context Overrides" icon="book">
            <SettingsCard
              icon="comments"
              title="Example Dialogues Behavior"
              description="Synced with settings.json -> example_messages_behavior"
            >
              <Dropdown
                searchable={false}
                allowStars={false}
                options={EXAMPLE_BEHAVIOR_OPTIONS}
                value={ai.exampleMessagesBehavior}
                onChange={(exampleMessagesBehavior) => patchAi({ exampleMessagesBehavior })}
              />
            </SettingsCard>

            <SettingsCard
              icon="terminal"
              title="Prefer Card System Prompt"
              description="Allow character card System Prompt override when present"
              checked={Boolean(ai.preferCharacterPrompt)}
              onToggle={(preferCharacterPrompt) => patchAi({ preferCharacterPrompt })}
            />

            <SettingsCard
              icon="lock"
              title="Prefer Card Post-History Instructions"
              description="Allow character card Post-History override when present"
              checked={Boolean(ai.preferCharacterJailbreak)}
              onToggle={(preferCharacterJailbreak) => patchAi({ preferCharacterJailbreak })}
            />
          </SettingsGroup>

          <SettingsGroup title="LLM Prompt Caching (Token Saver)" icon="bolt">
            <SettingsExpander
              icon="bolt"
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
                    <div className="bb-m3-tooltip-detail" style={{ maxWidth: 340 }}>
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
                icon="sparkles"
                title="Cache System & Character Prefix"
                description="Place cache breakpoint on the assembled system prompt"
                disabled={!cache.enabled}
                checked={Boolean(cache.cacheSystemPrompt)}
                onToggle={(cacheSystemPrompt) => patchCache({ cacheSystemPrompt })}
              />
              <SettingsSubRow
                icon="layers"
                title="Cache Conversation History"
                description="Place rolling cache breakpoint near the tail of chat history"
                disabled={!cache.enabled}
                checked={Boolean(cache.cacheHistoryAtDepth)}
                onToggle={(cacheHistoryAtDepth) => patchCache({ cacheHistoryAtDepth })}
              >
                {cache.enabled && cache.cacheHistoryAtDepth && (
                  <Slider
                    label="History Breakpoint Depth"
                    hint="Messages from the end of the conversation"
                    value={cache.historyDepth}
                    min={1}
                    max={10}
                    step={1}
                    defaultValue={2}
                    onChange={(historyDepth) => patchCache({ historyDepth })}
                  />
                )}
              </SettingsSubRow>
              <SettingsSubRow
                icon="timer"
                title="Cache Time-to-Live (TTL)"
                description="Standard 5m window or extended 1h TTL for Claude"
                disabled={!cache.enabled}
                control={
                  <ToggleGroup
                    size="sm"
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
                icon="globe"
                title="Enable on Custom Claude Proxies"
                description="Forward cache_control blocks to custom/RP proxies running Claude"
                disabled={!cache.enabled}
                checked={Boolean(cache.enableOnProxies)}
                onToggle={(enableOnProxies) => patchCache({ enableOnProxies })}
              />
            </SettingsExpander>
          </SettingsGroup>
        </>
      )}
    </>
  );
}


