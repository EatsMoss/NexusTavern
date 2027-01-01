import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const jsx = readFileSync(new URL('../src/ui/organisms/RegexManager/RegexManager.jsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/ui/organisms/RegexManager/RegexManager.css', import.meta.url), 'utf8');

describe('Regex compact layout', () => {
  it('places search, icon import and primary creation above the rule section', () => {
    const search = jsx.indexOf('<div className="bb-rx-search-row">');
    const section = jsx.indexOf('<SettingsGroup title="Regex Rules"');
    const toolbar = jsx.slice(search, section);
    assert.ok(search > 0 && section > search);
    assert.match(toolbar, /<SearchInput size="sm"/);
    assert.match(toolbar, /variant="tonal" size=\{actionSize\} icon="fileImport"/);
    assert.match(toolbar, /emphasis="filled" size=\{actionSize\} icon="plus"/);
    assert.doesNotMatch(jsx, /title="Rule Actions"|headerMenuItems/);
    assert.match(css, /\.bb-rx-rules\s*\{[^}]*border-top: 1px solid/);
  });

  it('keeps metadata alongside the name and the expression on its own line', () => {
    const title = jsx.slice(jsx.indexOf('<div className="bb-rx-item__top">'), jsx.indexOf('<div className="bb-rx-item__sub">'));
    assert.match(title, /bb-rx-item__name/);
    assert.match(title, /\{summaryText\}/);
    assert.match(css, /\.bb-rx-item\s*\{[^}]*min-height: 44px;[^}]*padding: 5px 8px;/);
    assert.match(jsx, /label="Export all" tooltip="Export all rules/);
    assert.match(jsx, /icon="folderPlus" active=\{false\}/);
  });
});