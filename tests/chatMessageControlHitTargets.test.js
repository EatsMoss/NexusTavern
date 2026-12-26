import { it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const styles = fs.readFileSync(
  new URL('../src/ui/organisms/ChatMessageCard/ChatMessageCard.css', import.meta.url),
  'utf8',
);
const classicStyles = fs.readFileSync(
  new URL('../src/ui/organisms/ChatMessageCard/ChatMessageCardClassic.css', import.meta.url),
  'utf8',
);
const controlsStyles = fs.readFileSync(
  new URL('../src/ui/organisms/ChatMessageCard/ChatMessageCardControls.css', import.meta.url),
  'utf8',
);

it('keeps message control hit targets stationary throughout a press in all layouts', () => {
  const controlRules = [...`${styles}\n${classicStyles}\n${controlsStyles}`.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, selector]) => selector.includes('.bb-chat-msg-card__ctrl-btn'));

  assert.ok(controlRules.length > 0, 'Message control styles must be covered');
  for (const [, selector, declarations] of controlRules) {
    assert.doesNotMatch(
      declarations,
      /(?:^|;)\s*(?:transform|scale|translate|rotate)\s*:/,
      `The button hit target must not move or shrink: ${selector.trim()}`,
    );
    assert.doesNotMatch(declarations, /transition\s*:[^;]*(?:transform|scale|translate|rotate|all)\b/);
  }
});

it('preserves token-based M3 pressed feedback without resizing message controls', () => {
  const pressedRule = styles.match(
    /\.bb-chat-msg-card__ctrl-btn\.bb-m3-btn--b2\.bb-m3-btn--icon-only:active:not\(:disabled\)\s*\{([^}]*)\}/,
  );

  assert.ok(pressedRule, 'Message controls must retain pressed feedback');
  assert.match(pressedRule[1], /background:\s*var\(--bb-btn-flat-hover-bg,/);
  assert.match(pressedRule[1], /color:\s*var\(--bb-ink-heading,/);
  assert.doesNotMatch(pressedRule[1], /(?:width|height|padding|margin|inset|border-width)\s*:/);
});

it('keeps standard controls inline and visible for history and latest messages', () => {
  assert.doesNotMatch(`${styles}\n${controlsStyles}`, /data-controls-placement|history-popup|data-controls-size|:not\(:hover\):not\(:focus-within\)/);
  const footer = styles.match(/\.bb-chat-msg-card__footer\s*\{([^}]*)\}/)[1];
  assert.match(footer, /display: flex/);
  assert.match(footer, /flex-wrap: wrap/);
  assert.doesNotMatch(footer, /position: absolute|transform:|opacity:|visibility:/);
});