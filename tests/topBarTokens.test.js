import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildPromptTree, buildAssistantPrefillPrompt, computeTotalPromptTokens, computeTotalEnabledTreeTokens } from '../src/core/presets/promptGroupsModel.js';
import { formatCompactTokens } from '../src/ui/molecules/TokenCountChip/tokenCountMath.js';
import { latestLorebookTokens, buildPromptTokenBreakdown, formatPromptTokenBreakdown } from '../src/core/presets/promptTokenBreakdown.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

it('counts only the latest generation lore snapshot, including streaming and loaded metadata', () => {
  const messages = [
    { isUser: false, worldInfoInfo: { tokens: 500 } },
    { isUser: false, worldInfoInfo: { tokens: 250 } },
    { isUser: true, worldInfoInfo: { tokens: 999 } },
  ];
  assert.equal(latestLorebookTokens(messages), 250);
  assert.equal(latestLorebookTokens([...messages, { isStreaming: true, worldInfoInfo: { tokens: 100 } }]), 100);
  assert.equal(latestLorebookTokens([...messages, { extra: { world_info_activated: { tokens: 75 } } }]), 75);
  assert.equal(latestLorebookTokens([...messages, { isUser: false }]), 0);
  assert.equal(latestLorebookTokens([{ worldInfoInfo: { tokens: -10 } }]), 0);
  assert.equal(latestLorebookTokens([{ worldInfoInfo: { tokens: Infinity } }]), 0);
  assert.equal(latestLorebookTokens(null), 0);
});

it('adds lore once to prompt totals and labels chat, other prompts and lore separately', () => {
  const breakdown = buildPromptTokenBreakdown(1500, 1200, 250);
  assert.deepEqual(breakdown, { totalTokens: 1750, chatTokens: 1200, otherPromptTokens: 300, lorebookTokens: 250 });
  assert.equal(formatPromptTokenBreakdown(breakdown), 'Total prompt tokens (estimated): 1,750\nChat history tokens: 1,200\nOther prompt tokens: 300\nLorebook tokens (latest generation): 250');
  assert.equal(buildPromptTokenBreakdown(1500, 1200, 0).totalTokens, 1500);
  assert.deepEqual(buildPromptTokenBreakdown(0, 1200, -1), { totalTokens: 0, chatTokens: 0, otherPromptTokens: 0, lorebookTokens: 0 });
  const telemetry = read('src/app/AppShell/usePromptTokenTelemetry.js');
  assert.match(telemetry, /hasActiveCharacter && committedChatCardId === selectedCardId\s*\? latestLorebookTokens\(messages\) : 0/);
  assert.match(read('src/app/AppShell/AppShell.jsx'), /buildPromptTokenBreakdown\(promptTokens, chatHistoryTokenBreakdown.activeTokens, lorebookTokens\)/);
  assert.match(read('src/ui/organisms/TopBar/TopBar.jsx'), /formatPromptTokenBreakdown\(promptTokenBreakdown\)/);
});

it('preserves Prompt Manager totals including history, extensions and enabled prefill', () => {
  const context = { chatHistoryTokens: 1250, pluginExtraPromptTokens: 24 };
  const tree = buildPromptTree([
    { identifier: 'main', content: 'System instructions', enabled: true },
    { identifier: 'disabled', content: 'Do not count this', enabled: false },
    { identifier: 'chatHistory', marker: true, enabled: true },
  ], context);
  const prefill = buildAssistantPrefillPrompt({ assistant_prefill: 'Continue here' }, context);
  const expectedPrefill = prefill?.prompt.enabled && !prefill.isModelFilteredOut ? prefill.tokens : 0;
  assert.equal(computeTotalPromptTokens(tree, context, prefill), computeTotalEnabledTreeTokens(tree, context) + expectedPrefill);
  assert.equal(computeTotalPromptTokens([], null), 0);
  assert.equal(computeTotalPromptTokens(tree, context, { prompt: { enabled: false }, tokens: 100 }), computeTotalEnabledTreeTokens(tree, context));
  assert.equal(computeTotalPromptTokens(tree, context, { prompt: { enabled: true }, isModelFilteredOut: true, tokens: 100 }), computeTotalEnabledTreeTokens(tree, context));
});

it('embeds the shared icon token chip inside the centered chat title pill without a topbar rename button', () => {
  const topbar = read('src/ui/organisms/TopBar/TopBar.jsx');
  const topbarCss = read('src/ui/organisms/TopBar/TopBar.css');
  assert.doesNotMatch(topbar, /bb-top-rename-btn|Rename current chat/);
  assert.match(topbar, /<TokenCountChip[\s\S]*tokens=\{promptTokens\}[\s\S]*variant="tonal"/);
  assert.match(topbar, /data-topbar-chat-trigger="true"[\s\S]*\{pillContent\}/);
  assert.match(topbarCss, /\.bb-topbar__back-slot\s*\{[\s\S]*position: absolute;[\s\S]*left: 50%;[\s\S]*transform: translate\(-50%, -50%\);/);
  const css = read('src/ui/atoms/Badge/Badge.css');
  assert.match(read('src/ui/molecules/TokenCountChip/TokenCountChip.jsx'), /<Badge size="sm" mono counter icon=\{icon\}/);
  assert.match(css, /height: 22px;/);
  assert.match(css, /background: var\(--bb-btn-flat-bg, var\(--bb-sheet-well-bg\)\)/);
  assert.match(css, /color: var\(--md-sys-color-on-surface-variant, var\(--bb-ink-muted\)\)/);
  assert.match(css, /border-radius: var\(--md-sys-shape-corner-full/);
});

it('uses the same compact formatting as the original Prompt Manager header', () => {
  assert.equal(formatCompactTokens(0), '0');
  assert.equal(formatCompactTokens(999), '999');
  assert.equal(formatCompactTokens(1000), '1k');
  assert.equal(formatCompactTokens(12480), '12.5k');
});

it('shortens the title to 29 characters and reuses the shared token chip and total', () => {
  const topbar = read('src/ui/organisms/TopBar/TopBar.jsx');
  assert.match(topbar, /TOPBAR_CHAT_TITLE_MAX_CHARS = 29;/);
  assert.match(topbar, /<TokenCountChip tokens=\{promptTokens\}/);
  assert.match(read('src/ui/organisms/PromptManager/PromptManager.jsx'), /<TokenCountChip tokens=\{totalEnabledTokens\}/);
  assert.match(read('src/app/AppShell/AppShell.jsx'), /promptTokens=\{totalPromptTokens\}/);
  assert.match(read('src/ui/tokens/AtomsMoleculesShowcase.jsx'), /<TokenCountChip/);
});