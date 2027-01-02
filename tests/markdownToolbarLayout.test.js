import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

describe('LiveMD toolbar responsive layout', () => {
  const css = readFileSync(new URL('../src/ui/organisms/MarkdownEditor/MarkdownEditor.css', import.meta.url), 'utf8');
  const rule = (name) => css.match(new RegExp(`\\.${name}\\s*\\{([^}]+)\\}`))?.[1] || '';

  it('wraps the formatting track and tool groups instead of clipping or hiding tools', () => {
    assert.match(rule('bb-md-toolbar'), /flex-wrap: wrap/);
    assert.match(rule('bb-md-toolbar'), /flex-shrink: 0/);
    assert.match(rule('bb-md-toolbar-track'), /flex-wrap: wrap/);
    assert.match(rule('bb-md-toolbar-track'), /flex: 1 1 0/);
    assert.doesNotMatch(rule('bb-md-toolbar-track'), /overflow.*(?:auto|hidden)/);
    assert.match(rule('bb-md-toolbar-group'), /flex-wrap: wrap/);
    assert.match(rule('bb-md-toolbar-group'), /max-width: 100%/);
  });

  it('keeps LiveMD always enabled without a toggle button in the shared editor', () => {
    const jsx = readFileSync(new URL('../src/ui/organisms/MarkdownEditor/MarkdownEditor.jsx', import.meta.url), 'utf8');
    assert.match(rule('bb-md-toolbar-right'), /flex-shrink: 0/);
    assert.match(jsx, /className="bb-md-toolbar-right"/);
    assert.match(jsx, /const liveMd = true;/);
    assert.doesNotMatch(jsx, /<span>LiveMD<\/span>|bb-md-livemd-toggle/);
    assert.match(css, /@container \(max-width: 680px\)/);
  });
});