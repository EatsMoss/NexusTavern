import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

let server;
let Slider;

before(async () => {
  server = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('../', import.meta.url)),
    resolve: { alias: { '@ui': fileURLToPath(new URL('../src/ui', import.meta.url)) } },
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    appType: 'custom',
    logLevel: 'error',
  });
  ({ Slider } = await server.ssrLoadModule('/src/ui/molecules/Slider/Slider.jsx'));
});

after(async () => { await server?.close(); });

const render = (props) => renderToStaticMarkup(React.createElement(Slider, {
  label: 'Lore budget', min: 0, max: 100, unit: '%', ...props,
}));

for (const variant of ['card', 'row', 'flat']) {
  test(`${variant} places reset before the numeric textbox`, () => {
    const markup = render({ variant, value: 25, defaultValue: 0 });
    const resetIndex = markup.indexOf('Reset to default');
    const inputIndex = markup.indexOf('type="text"');
    assert.ok(resetIndex >= 0 && resetIndex < inputIndex);
    assert.doesNotMatch(render({ variant, value: 0, defaultValue: 0 }), /Reset to default/);
  });
}

for (const variant of ['card', 'row', 'flat', 'inline']) {
  test(`${variant} displays and announces the zero label without a unit`, () => {
    for (const zeroLabel of ['Auto', 'Off']) {
      const markup = render({ variant, value: 0, zeroLabel });
      assert.match(markup, new RegExp(`aria-valuetext="${zeroLabel}"`));
      assert.doesNotMatch(markup, /Auto%|Off%|aria-valuetext="0%"/);
      if (variant !== 'inline') assert.match(markup, /visibility:hidden[^>]*aria-hidden="true"/);
      if (variant === 'inline') {
        assert.match(markup, new RegExp(`bb-m3-slider__inline-readout">${zeroLabel}</span>`));
      } else {
        assert.match(markup, new RegExp(`bb-m3-slider__num" value="${zeroLabel}"`));
      }
      assert.match(markup, /type="range"[^>]*value="0"/);
    }
  });

  test(`${variant} preserves numeric rendering without a label and for nonzero values`, () => {
    for (const value of [0, 25]) {
      assert.equal(render({ variant, value }), render({ variant, value, zeroLabel: '' }));
    }
    assert.equal(render({ variant, value: 25 }), render({ variant, value: 25, zeroLabel: 'Auto' }));
    assert.match(render({ variant, value: 25, zeroLabel: 'Auto' }), /aria-valuetext="25%"/);
  });
}

test('zero label works without a unit and respects disabled and hidden inline readouts', () => {
  const markup = render({ value: 0, zeroLabel: 'Auto', unit: '', disabled: true });
  assert.match(markup, /aria-valuetext="Auto"/);
  assert.match(markup, /disabled=""/);
  assert.doesNotMatch(render({ variant: 'inline', zeroLabel: 'Auto', showValue: false }), /bb-m3-slider__inline-readout/);
  assert.doesNotMatch(render({ unit: '', value: 0 }), /aria-valuetext/);
});