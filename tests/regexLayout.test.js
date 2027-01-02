import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const jsx = readFileSync(new URL('../src/ui/organisms/RegexManager/RegexManager.jsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/ui/organisms/RegexManager/RegexManager.css', import.meta.url), 'utf8');

describe('Regex compact layout', () => {
  it('places import/export in header kebab after master toggle and pins creation actions in a sticky floating footer', () => {
    const header = jsx.slice(jsx.indexOf('<PanelScreenHeader'), jsx.indexOf('<div className="bb-rx-search-row">'));
    assert.match(header, /<Switch[\s\S]*?<KebabMenu[\s\S]*?icon: 'fileImport'[\s\S]*?icon: 'fileExport'/);

    const search = jsx.indexOf('<div className="bb-rx-search-row">');
    const section = jsx.indexOf('<SettingsGroup title="Regex Rules"');
    const toolbar = jsx.slice(search, section);
    assert.ok(search > 0 && section > search);
    assert.match(toolbar, /<SearchInput size="sm"/);
    assert.doesNotMatch(toolbar, /bb-rx-primary-cta|icon="plus"|icon="fileImport"/);
    assert.doesNotMatch(jsx, /title="Rule Actions"|headerMenuItems/);
    assert.match(css, /\.bb-rx-rules\s*\{[^}]*border-top: 1px solid/);

    const footerStart = jsx.indexOf('<div className="bb-rx-footer">');
    const footer = jsx.slice(footerStart, jsx.indexOf('{dragState?.ghost &&', footerStart));
    assert.ok(footerStart > section);
    assert.match(footer, /icon="folderPlus"[\s\S]*?aria-label="Create folder"\s*className="bb-rx-footer-btn"/);
    assert.match(footer, /emphasis="filled"[\s\S]*?icon="plusSquare"[\s\S]*?aria-label="Create a new rule"\s*className="bb-rx-footer-btn bb-rx-footer-btn--accent-circle"/);
    assert.ok(footer.indexOf('icon="folderPlus"') < footer.indexOf('icon="plusSquare"'));

    assert.match(css, /\.bb-rx-footer\s*\{[^}]*position: sticky;[^}]*bottom: 0;[^}]*margin-top: auto;/);
    assert.match(css, /\.bb-rx-footer-btn--accent-circle\.bb-m3-btn--icon-only\s*\{[^}]*border-radius: var\(--md-sys-shape-corner-full, 9999px\);/);
    assert.match(css, /\.bb-rx-sheet\s*\{[^}]*flex: 1 0 auto;[^}]*min-height: 100%;/);
  });

  it('places folder chevron on the left without reserving right chevron space on rule rows', () => {
    const title = jsx.slice(jsx.indexOf('<div className="bb-rx-item__top">'), jsx.indexOf('<div className="bb-rx-item__sub">'));
    assert.match(title, /bb-rx-item__name/);
    assert.match(title, /\{summaryText\}/);
    assert.match(css, /\.bb-rx-item\s*\{[^}]*min-height: 38px;[^}]*padding: 3px 10px 3px 5px;/);
    assert.doesNotMatch(jsx, /bb-rx-chevron-slot/);
    assert.doesNotMatch(css, /bb-rx-chevron-slot/);
    const folderLeft = jsx.slice(jsx.indexOf('className="bb-rx-folder__left"'), jsx.indexOf('className="bb-rx-folder__right"'));
    assert.match(folderLeft, /bb-rx-folder__collapse-btn/);
    assert.doesNotMatch(jsx.slice(jsx.indexOf('<SettingsGroup title="Regex Rules"'), jsx.indexOf('<div className="bb-rx-sheet__body')), /icon="folderPlus"/);
  });
});