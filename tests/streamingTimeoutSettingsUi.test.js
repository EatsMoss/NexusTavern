import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { normalizeCustomizationConfig } from '../src/core/customization/customizationDefaults.js';
import {
  DEFAULT_STREAMING_TIMEOUT_SETTINGS,
  STREAMING_TIMEOUT_LIMITS,
} from '../src/core/customization/streamingTimeoutSettings.js';
import { getSettingsKeysForScreen, matchSettingsQuery } from '../src/features/customization/settingsNavigationMeta.js';

let server;
let ChatAndAiSection;
let SettingsHubView;
let Slider;

before(async () => {
  server = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('../', import.meta.url)),
    resolve: { alias: {
      '@core': fileURLToPath(new URL('../src/core', import.meta.url)),
      '@ui': fileURLToPath(new URL('../src/ui', import.meta.url)),
    } },
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    appType: 'custom',
    logLevel: 'error',
  });
  ({ ChatAndAiSection } = await server.ssrLoadModule('/src/features/customization/sections/ChatAndAiSection.jsx'));
  ({ SettingsHubView } = await server.ssrLoadModule('/src/features/customization/SettingsHubView.jsx'));
  ({ Slider } = await server.ssrLoadModule('/src/ui/molecules/Slider/Slider.jsx'));
});

after(async () => { await server?.close(); });

const controls = [
  ['chat-stream-initial-wait', 'streamingInitialWaitSeconds', 'Initial Wait'],
  ['chat-stream-retry-countdown', 'streamingRetryCountdownSeconds', 'Retry Countdown'],
  ['chat-stream-max-retries', 'streamingMaxRetries', 'Maximum Retries'],
  ['chat-stream-inactivity-timeout', 'streamingInactivityTimeoutSeconds', 'Stream Inactivity Timeout'],
];

function collectSliders(tree) {
  const sliders = [];
  React.Children.forEach(tree, (node) => {
    if (!React.isValidElement(node)) return;
    if (node.type === Slider) sliders.push(node);
    sliders.push(...collectSliders(node.props.children));
  });
  return sliders;
}

const propsFor = (visibleKeys, updateConfig = () => {}, config = normalizeCustomizationConfig({})) => ({
  customization: { config, updateConfig }, visibleKeys,
});
const render = (Component, props) => renderToStaticMarkup(React.createElement(Component, props));

test('timeout search renders four existing row sliders with defaults, bounds, numeric entry and reset values', () => {
  const props = propsFor(matchSettingsQuery('timeout settings').keys);
  const sliders = collectSliders(ChatAndAiSection(props));
  assert.equal(sliders.length, 4);
  for (const [index, [, field, label]] of controls.entries()) {
    const slider = sliders[index];
    assert.equal(slider.props.label, label);
    assert.equal(slider.props.variant, 'row');
    assert.equal(slider.props.value, DEFAULT_STREAMING_TIMEOUT_SETTINGS[field]);
    assert.equal(slider.props.defaultValue, DEFAULT_STREAMING_TIMEOUT_SETTINGS[field]);
    assert.equal(slider.props.min, STREAMING_TIMEOUT_LIMITS[field].min);
    assert.equal(slider.props.max, STREAMING_TIMEOUT_LIMITS[field].max);
    assert.equal(slider.props.step, 1);
    assert.equal(slider.props.unit, field === 'streamingMaxRetries' ? '' : 's');
  }
  const markup = render(ChatAndAiSection, props);
  assert.match(markup, /Streaming Timeouts &amp; Retries/);
  assert.equal((markup.match(/type="range"/g) || []).length, 4);
  assert.equal((markup.match(/inputMode="numeric"/g) || []).length, 4);
  assert.match(markup, /3 allows up to 4 requests\. 0 disables retries, not timeouts/);
  assert.match(markup, /Arriving text or reasoning cancels the retry/);
  assert.match(markup, /After cancellation, wait 5s for the proxy to release the request on every retry/);
  assert.match(markup, /Keep partial output; never automatically regenerate/);
  assert.match(markup, /Reasoning counts as progress; heartbeats do not/);
  assert.match(markup, /Tool execution and confirmation do not count toward timeouts/);
  assert.doesNotMatch(markup, /Composer &amp; Input|Smooth Word-Paced Streaming|Message Cards, Portraits/);
});

test('each timeout control patches only its own chatAndAi field, including zero retries', () => {
  for (const [key, field] of controls) {
    const patches = [];
    const props = propsFor(new Set([key]), (patch) => patches.push(patch));
    const sliders = collectSliders(ChatAndAiSection(props));
    assert.equal(sliders.length, 1);
    const value = field === 'streamingMaxRetries' ? 0 : 21;
    sliders[0].props.onChange(value);
    assert.deepEqual(patches, [{ chatAndAi: { [field]: value } }]);
    assert.equal(props.customization.config.chatAndAi[field], DEFAULT_STREAMING_TIMEOUT_SETTINGS[field]);
  }
});

test('granular timeout search shows only the matched control and keeps the group out of AI settings', () => {
  for (const [query, label] of [
    ['initial wait', 'Initial Wait'], ['retry countdown', 'Retry Countdown'],
    ['maximum retries', 'Maximum Retries'], ['inactivity timeout', 'Stream Inactivity Timeout'],
  ]) {
    const props = propsFor(matchSettingsQuery(query).keys);
    assert.equal(collectSliders(ChatAndAiSection(props)).length, 1);
    const markup = render(ChatAndAiSection, props);
    assert.match(markup, /Streaming Timeouts &amp; Retries/);
    assert.ok(markup.includes(`aria-label="${label}"`));
    assert.equal((markup.match(/type="range"/g) || []).length, 1);
  }
  const chat = render(ChatAndAiSection, propsFor(getSettingsKeysForScreen('chat-experience')));
  assert.match(chat, /Streaming Timeouts &amp; Retries/);
  const ai = render(ChatAndAiSection, propsFor(getSettingsKeysForScreen('ai-context-reasoning')));
  assert.doesNotMatch(ai, /Streaming Timeouts &amp; Retries/);
});

test('saved values render without losing retry disablement and the Settings hub advertises timeouts', () => {
  const values = {
    streamingInitialWaitSeconds: 31,
    streamingRetryCountdownSeconds: 9,
    streamingMaxRetries: 0,
    streamingInactivityTimeoutSeconds: 480,
  };
  const config = normalizeCustomizationConfig({ chatAndAi: values });
  const props = propsFor(matchSettingsQuery('timeout settings').keys, () => {}, config);
  const sliders = collectSliders(ChatAndAiSection(props));
  for (const [index, [, field]] of controls.entries()) assert.equal(sliders[index].props.value, values[field]);
  const markup = render(ChatAndAiSection, props);
  assert.match(markup, /aria-label="Maximum Retries"[^>]*value="0"/);
  const hub = render(SettingsHubView, { customization: { config, allPresets: [] }, onSelectScreen() {} });
  assert.match(hub, /Chat Experience/);
  assert.match(hub, /streaming timeouts &amp; retries/);
});