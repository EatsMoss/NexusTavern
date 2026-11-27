import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCardExportKebabItems } from '../src/features/characters/cardKebabActions.js';

test('cardKebabActions — standalone Export PNG & Export JSON kebab items', async (t) => {
  await t.test('returns divider + Export PNG + Export JSON for standard PNG cards', () => {
    const calls = [];
    const items = buildCardExportKebabItems(
      { id: 'Elowen.png', avatar: 'Elowen.png', name: 'Elowen' },
      (id, fmt) => calls.push([id, fmt]),
    );

    assert.equal(items.length, 3);
    assert.equal(items[0].divider, true);
    assert.equal(items[0].hidden, false);

    assert.equal(items[1].id, 'export-png');
    assert.equal(items[1].label, 'Export PNG');
    assert.equal(items[1].disabled, false);
    assert.equal(items[1].hidden, false);

    assert.equal(items[2].id, 'export-json');
    assert.equal(items[2].label, 'Export JSON');
    assert.equal(items[2].hidden, false);

    items[1].onClick();
    items[2].onClick();
    assert.deepEqual(calls, [
      ['Elowen.png', 'png'],
      ['Elowen.png', 'json'],
    ]);
  });

  await t.test('disables Export PNG for JSON-only cards while keeping Export JSON active', () => {
    const items = buildCardExportKebabItems(
      { id: 'TextOnly.json', avatar: 'TextOnly.json', name: 'TextOnly' },
      () => {},
    );
    assert.equal(items[1].disabled, true);
    assert.equal(items[2].disabled, undefined);
  });

  await t.test('hides export items and divider for group chats and demo cards', () => {
    const groupItems = buildCardExportKebabItems(
      { id: 'grp_1.json', isGroup: true, name: 'Party' },
      () => {},
    );
    assert.ok(groupItems.every((item) => item.hidden === true));

    const demoItems = buildCardExportKebabItems(
      { id: 'c_12345', name: 'Demo' },
      () => {},
    );
    assert.ok(demoItems.every((item) => item.hidden === true));
  });
});
