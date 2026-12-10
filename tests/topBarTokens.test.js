import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildPromptTree, buildAssistantPrefillPrompt, computeTotalPromptTokens, computeTotalEnabledTreeTokens } from '../src/ui/organisms/PromptManager/promptGroupsModel.js';
import { formatCompactTokens } from '../src/ui/molecules/TokenCountChip/tokenCountMath.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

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

it('places rename before the shared icon token chip using the Chats badge geometry', () => {
  const topbar = read('src/ui/organisms/TopBar/TopBar.jsx');
  assert.ok(topbar.indexOf('className="bb-top-rename-btn"') < topbar.indexOf('<TokenCountChip tokens={promptTokens}'));
  assert.match(topbar, /<TokenCountChip tokens=\{promptTokens\} variant="tonal"/);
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