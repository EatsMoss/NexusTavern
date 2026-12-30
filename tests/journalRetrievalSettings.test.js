import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { mergeLoreRetrievalSettings, normalizeLoreRetrievalSettings } from '../src/core/lore/retrievalSettings.js';
import { resolvePromptTokenBudget } from '../src/core/presets/promptTokenBudget.js';
import { FACET_PRESETS } from '../src/core/lore/facetPresets.js';

let server;
let JournalRetrievalSettings;
let JournalScanSettingsView;
let JournalRetrievalProviders;
let ConnectionModelPicker;
let resolveJournalLoreBudget;
let describeJournalLoreBudget;
let Slider;
let SettingsExpander;
let SettingsSubRow;
let LoreRetrievalPreview;
let ToggleGroup;

before(async () => {
  server = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('../', import.meta.url)),
    resolve: { alias: Object.fromEntries(['core', 'ui'].map((name) =>
      [`@${name}`, fileURLToPath(new URL(`../src/${name}`, import.meta.url))])) },
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] }, appType: 'custom', logLevel: 'error',
  });
  ({ JournalRetrievalSettings } = await server.ssrLoadModule('/src/features/worlds/JournalRetrievalSettings.jsx'));
  ({ JournalScanSettingsView } = await server.ssrLoadModule('/src/features/worlds/JournalScanSettingsView.jsx'));
  ({ JournalRetrievalProviders } = await server.ssrLoadModule('/src/features/worlds/JournalRetrievalProviders.jsx'));
  ({ ConnectionModelPicker } = await server.ssrLoadModule('/src/ui/index.js'));
  ({ resolveJournalLoreBudget, describeJournalLoreBudget } = await server.ssrLoadModule('/src/features/worlds/journalRetrievalSettingsModel.js'));
  ({ Slider, SettingsExpander, SettingsSubRow, ToggleGroup } = await server.ssrLoadModule('/src/ui/index.js'));
  ({ LoreRetrievalPreview } = await server.ssrLoadModule('/src/ui/index.js'));
});
after(async () => { await server?.close(); });

function collect(tree, type) {
  const found = [];
  React.Children.forEach(tree, (node) => {
    if (!React.isValidElement(node)) return;
    if (node.type === type) found.push(node);
    found.push(...collect(node.props.children, type));
    found.push(...collect(node.props.control, type));
  });
  return found;
}
const render = (Component, props) => renderToStaticMarkup(React.createElement(Component, props));

test('provider controls preserve dedicated targets and patch only changed fields', () => {
  const patches = [];
  const cfg = normalizeLoreRetrievalSettings({ router: { enabled: true, useMainModel: false, connectionId: 'missing', modelId: 'router' },
    embeddings: { enabled: true, connectionId: 'vectors', modelId: 'embedding', dimensions: 1024 } });
  const tree = JournalRetrievalProviders({ cfg, patch: (value) => patches.push(value) });
  const pickers = collect(tree, ConnectionModelPicker);
  assert.equal(pickers.length, 2);
  assert.equal(pickers[0].props.activeConnectionId, 'missing');
  assert.equal(pickers[0].props.allowConnectionFallback, false);
  pickers[0].props.onSelectConnection('new', 'new-model');
  assert.deepEqual(patches.pop(), { router: { connectionId: 'new', modelId: 'new-model' } });
  pickers[1].props.onSelectConnection('new-vectors', 'new-embedding');
  assert.deepEqual(patches.pop(), { embeddings: { connectionId: 'new-vectors', modelId: 'new-embedding' } });
  const dimensions = collect(tree, Slider).find((node) => node.props.label === 'Embedding Dimensions');
  assert.equal(dimensions.props.min, 128);
  assert.equal(dimensions.props.max, 3072);
  dimensions.props.onChange(768);
  assert.deepEqual(patches.pop(), { embeddings: { dimensions: 768 } });
});

test('mix weights have canonical bounds and disabled mechanisms retain values', () => {
  const patches = [];
  const tree = JournalRetrievalProviders({ cfg: normalizeLoreRetrievalSettings(), patch: (value) => patches.push(value) });
  const weights = collect(tree, Slider).filter((node) => node.props.label.endsWith('Weight'));
  assert.deepEqual(weights.map((node) => node.props.disabled), [false, true, true]);
  for (const slider of weights) {
    assert.equal(slider.props.min, 0); assert.equal(slider.props.max, 10); assert.equal(slider.props.step, 0.1);
  }
  weights[0].props.onChange(2.5);
  assert.deepEqual(patches.pop(), { bm25Weight: 2.5 });
});

test('embedding privacy, key guidance and zero-weight pause are honest without status I/O in SSR', () => {
  const html = render(JournalRetrievalProviders, { cfg: normalizeLoreRetrievalSettings({ embeddingWeight: 0,
    embeddings: { enabled: true } }), patch() {} });
  assert.match(html, /Embeddings paused by weight/);
  assert.match(html, /Provider charges and data policies apply/);
  assert.match(html, /saving options and status polling do not start indexing/);
  assert.match(html, /free-tier availability and quotas depend on your provider account/);
  assert.doesNotMatch(html, /Embedding index status/);
});

test('lore preview renders genuine counts, mechanisms, passages and budget reasons as escaped text', () => {
  const html = render(LoreRetrievalPreview, { budgetTokens: 100, totalTokens: 24, constantTokens: 8,
    mode: 'retrieval', facetConflict: 'no-trim', retrievalStats: { gated: 3, gatedByReason: { filtered: 3 } },
    activatedEntries: [{ uid: 1, title: '<script>bad</script>', book: 'Book', mechanism: 'keyword+bm25',
      score: 1.23456, tokens: 24, admittedBy: 'narrow', passages: [{ text: 'Real passage', facets: { facts: 0.8 }, tokens: 24 }] }],
    skippedEntries: [{ title: 'Skipped', reason: 'constant-reserve', tokens: 15 }] });
  assert.match(html, /Estimated scanner lore usage: 24/);
  assert.match(html, /Scanner lore budget limit: 100/);
  assert.match(html, /Keyword\+BM25/);
  assert.match(html, /constant-reserve/);
  assert.match(html, /Real passage/);
  assert.match(html, /facts: 0.8/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
});

test('lore preview loading and missing budget do not fabricate a usage chip', () => {
  assert.match(render(LoreRetrievalPreview, { loading: true }), /Preparing lore snapshot/);
  const html = render(LoreRetrievalPreview, {});
  assert.match(html, /Budget diagnostics unavailable/);
  assert.doesNotMatch(html, /Estimated scanner lore usage:/);
});



test('shared prompt token limits preserve compiler defaults, caps and response reservation', () => {
  assert.deepEqual(resolvePromptTokenBudget(), { maxContext: 16384, maxTokens: 1000, tokenBudget: 15384 });
  assert.deepEqual(resolvePromptTokenBudget({ openai_max_context: 5000000, openai_max_tokens: 999999 }),
    { maxContext: 2000000, maxTokens: 256000, tokenBudget: 1744000 });
  assert.deepEqual(resolvePromptTokenBudget({ openai_max_context: -1, openai_max_tokens: -1 }),
    { maxContext: 512, maxTokens: 16, tokenBudget: 496 });
  assert.equal(resolvePromptTokenBudget({ openai_max_context: 512, openai_max_tokens: 1000 }).tokenBudget, 256);
});

test('budget hints use the shared ladder and both hard ceilings without pretending to be usage', () => {
  const context = resolvePromptTokenBudget().tokenBudget;
  const auto = resolveJournalLoreBudget({}, context);
  assert.equal(auto.budgetTokens, 1846);
  assert.match(describeJournalLoreBudget(auto), /Auto → 12% · 1,846 tok of 15,384 available/);
  const manual = resolveJournalLoreBudget({ budgetCapTokens: 700, retrieval: { loreBudgetPercent: 20, loreBudgetCapTokens: 500 } }, context);
  assert.equal(manual.budgetTokens, 500);
  assert.match(describeJournalLoreBudget(manual), /^20%.*Hard cap applied$/);
  for (const missing of [null, undefined, 0, NaN]) assert.equal(resolveJournalLoreBudget({}, missing), null);
  assert.match(describeJournalLoreBudget(null), /Open a prompt preset/);
});

test('optimistic nested patches retain neighboring values, derive presets and repair chunk bounds', () => {
  const current = normalizeLoreRetrievalSettings({ topK: 30, facets: { ...FACET_PRESETS.author, twoPass: true },
    router: { enabled: true, connectionId: 'router' }, embeddings: { connectionId: 'vectors', dimensions: 1024 } });
  const snapshot = structuredClone(current);
  const next = mergeLoreRetrievalSettings(current, { facets: { facts: 55 }, chunkTargetTokens: 1200 });
  assert.equal(next.topK, 30);
  assert.equal(next.facets.voice, 65);
  assert.equal(next.facets.twoPass, true);
  assert.equal(next.facets.preset, 'custom');
  assert.equal(next.chunkMaxTokens, 1200);
  assert.deepEqual(next.router, current.router);
  assert.deepEqual(next.embeddings, current.embeddings);
  assert.deepEqual(current, snapshot);
  assert.equal(mergeLoreRetrievalSettings(next, { facets: FACET_PRESETS.facts }).facets.twoPass, true);
  assert.equal(mergeLoreRetrievalSettings(next, { facets: FACET_PRESETS.facts }).facets.preset, 'facts');
});

test('main retrieval controls use canonical defaults, zero labels, bounds and minimal patches', () => {
  const patches = [];
  const tree = JournalRetrievalSettings({ availableContextTokens: 15384, onPatchScanSettings: (patch) => patches.push(patch) });
  const sliders = collect(tree, Slider);
  for (const [key, label, min, max, inputMax, zeroLabel] of [
    ['loreBudgetPercent', 'Lore Budget', 0, 100, undefined, 'Auto'],
    ['loreBudgetCapTokens', 'Hard Lore Cap (Optional)', 0, 65536, 2000000, 'Off'],
    ['constantReservePercent', 'Constant Reserve', 0, 100, undefined, ''],
    ['topK', 'Top K Passages', 1, 50, 100, ''],
  ]) {
    const control = sliders.find((node) => node.props.label === label);
    assert.equal(control.props.min, min);
    assert.equal(control.props.max, max);
    assert.equal(control.props.inputMax, inputMax);
    assert.equal(control.props.zeroLabel, zeroLabel);
    control.props.onChange(25);
    assert.deepEqual(patches.pop(), { retrieval: { [key]: 25 } });
  }
  const expander = collect(tree, SettingsExpander)[0];
  assert.equal(expander.props.defaultOpen, true);
  expander.props.onToggle(false);
  assert.deepEqual(patches.pop(), { retrieval: { enabled: false } });
  assert.match(render(JournalRetrievalSettings, { availableContextTokens: 15384 }), /Resolved lore budget limit \(not usage\)/);
  assert.doesNotMatch(render(JournalRetrievalSettings, {}), /Resolved lore budget limit/);
});

test('presets and manual facet controls patch only weights; Custom never invents weights', () => {
  const patches = [];
  const tree = JournalRetrievalSettings({ onPatchScanSettings: (patch) => patches.push(patch) });
  const preset = collect(tree, ToggleGroup)[0];
  assert.equal(preset.props.columns, 3);
  assert.equal(preset.props.options.length, 6);
  for (const id of Object.keys(FACET_PRESETS)) {
    preset.props.onChange(id);
    assert.deepEqual(patches.pop(), { retrieval: { facets: FACET_PRESETS[id] } });
  }
  preset.props.onChange('custom');
  assert.equal(patches.length, 0);
  const inline = collect(tree, Slider).filter((node) => node.props.variant === 'inline');
  assert.equal(inline.length, 4);
  for (const [index, key] of ['facts', 'voice', 'psychology', 'detail'].entries()) {
    assert.equal(inline[index].props.step, 5);
    inline[index].props.onChange(70);
    assert.deepEqual(patches.pop(), { retrieval: { facets: { [key]: 70 } } });
  }
});

test('monolith controls retain defaults and expose compression and bounded two-pass settings', () => {
  const patches = [];
  const tree = JournalRetrievalSettings({ onPatchScanSettings: (patch) => patches.push(patch) });
  const structural = collect(tree, SettingsSubRow).find((node) => node.props.title === 'Respect Structural Breaks');
  assert.equal(structural.props.checked, true);
  structural.props.onToggle(false);
  assert.deepEqual(patches.pop(), { retrieval: { facets: { respectStructuralBreaks: false } } });
  const sliders = collect(tree, Slider);
  for (const [label, value, inputMax] of [
    ['Target Chunk Size', 300, 4000], ['Max Chunk Size', 600, 8000], ['Whole Entry Threshold', 50, undefined],
    ['Compression Keep', 50, undefined], ['Narrow Pass Places', 6, undefined],
  ]) {
    const control = sliders.find((node) => node.props.label === label);
    assert.equal(control.props.value, value);
    assert.equal(control.props.inputMax, inputMax);
  }
});

test('classic controls remain intact and disabled retrieval does not show inactive controls or fake mechanisms', () => {
  const markup = render(JournalScanSettingsView, { scanSettings: { retrieval: { enabled: false } } });
  for (const title of ['Scan Depth', 'Include Speaker Names', 'Case-Sensitive Keys by Default', 'Match Whole Words by Default',
    'Recursive Scanning', 'Max Recursion Steps', 'Context Budget (%)', 'Hard Token Cap (Optional)', 'Group Scoring', 'Overflow Alert']) {
    assert.ok(markup.includes(title), title);
  }
  assert.match(markup, /Smart Lore Retrieval/);
  assert.doesNotMatch(markup, /Facet Mix|Hard Lore Cap|LLM Router|Embeddings|Resolved lore budget limit/);
});

test('conflict warning tells the truth about no-trim instead of forcing a preference', () => {
  const tree = JournalRetrievalSettings({ scanSettings: { retrieval: { facets: { facts: 60, detail: 60 } } } });
  const warnings = collect(tree, SettingsSubRow).filter((node) => node.props.icon === 'warning');
  assert.equal(warnings.length, 1);
  assert.match(warnings[0].props.description, /Detail preservation takes priority/);
  assert.equal(collect(JournalRetrievalSettings({}), SettingsSubRow).filter((node) => node.props.icon === 'warning').length, 0);
});