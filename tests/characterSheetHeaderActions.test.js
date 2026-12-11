import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

test('Definitions header places favorite before expand and New Chat in the right toolbar', async () => {
  const [header, css] = await Promise.all([
    fs.readFile(new URL('../src/features/characters/CharacterSheet/CharacterSheetHeader.jsx', import.meta.url), 'utf8'),
    fs.readFile(new URL('../src/features/characters/CharacterSheet/CharacterSheet.css', import.meta.url), 'utf8'),
  ]);
  const trailing = header.slice(header.indexOf('trailing={'), header.indexOf('<InlineEditableTitle', header.indexOf('trailing={')));
  assert.ok(trailing.indexOf('{!editorLayout && favoriteButton}') >= 0);
  assert.ok(trailing.indexOf('{!editorLayout && favoriteButton}') < trailing.indexOf('onClick={onToggleExpand}'));
  assert.equal((header.match(/onClick=\{onTogglePin\}/g) || []).length, 1);
  const toolbar = header.slice(header.indexOf('<div className="bb-cs-toolbar">'));
  assert.match(toolbar, /className="bb-cs-telemetry">\{telemetry\}/);
  assert.ok(toolbar.indexOf('bb-cs-telemetry') < toolbar.indexOf('bb-cs-toolbar__right'));
  assert.doesNotMatch(header.slice(0, header.indexOf('<div className="bb-cs-toolbar">')), /className="bb-cs-telemetry"/);
  const telemetry = header.slice(header.indexOf('const telemetry = ('), header.indexOf('const toolbar = ('));
  assert.match(telemetry, /tokens=\{tokenStats\.total\}[\s\S]*tokens=\{tokenStats\.permanent\}[\s\S]*\{chatsCount\}/);
  assert.equal((header.match(/tokenStats\.total/g) || []).length, 1);
  assert.match(css, /\.bb-cs-toolbar\s*\{[^}]*flex-wrap: wrap;[^}]*align-items: flex-end;/);
  assert.match(toolbar, /className="bb-cs-toolbar__right"[\s\S]*onClick=\{\(\) => onStartNewChat\?\.\(\)\}/);
  assert.doesNotMatch(toolbar, /onTogglePin|bb-cs-toolbar__left/);
  assert.match(css, /\.bb-cs-toolbar__right\s*\{[^}]*margin-left: auto/);
  assert.match(css, /\.bb-cs-toolbar__right \.bb-m3-btn/);
});

test('Definitions and Chats hide New Chat only in the canonical expanded-dual layout', async () => {
  const [header, chats] = await Promise.all([
    fs.readFile(new URL('../src/features/characters/CharacterSheet/CharacterSheetHeader.jsx', import.meta.url), 'utf8'),
    fs.readFile(new URL('../src/ui/organisms/TimelineBranchList/TimelineBranchList.jsx', import.meta.url), 'utf8'),
  ]);
  assert.match(header, /const \{ layoutMode \} = useViewport\(\)/);
  assert.match(header, /layoutMode !== 'expanded-dual' && <Button[\s\S]*?onClick=\{\(\) => onStartNewChat\?\.\(\)\}/);
  assert.match(chats, /const \{ isMobile, layoutMode \} = useViewport\(\)/);
  assert.match(chats, /layoutMode !== 'expanded-dual' && <Button[\s\S]*?onClick=\{onCreateNewChat\}/);
  assert.match(chats, /onCreateNewChat && layoutMode !== 'expanded-dual' \? \(/);
});