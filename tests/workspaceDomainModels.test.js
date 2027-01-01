import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildConnectionModelSections, formatContextBadge, normalizePickerRouteId,
  formatPickerRouteLabel, getConnDotState } from '../src/core/api-hub/connectionPickerModel.js';
import { buildLastMessageForPreview } from '../src/core/chats/timelinePreviewModel.js';
import { serializeCardEditableSnapshot } from '../src/core/cards/cardEditorModel.js';
import { resolveIntroEditorTargetData, padIntroMetaArray, toServerIntroMetaPayload } from '../src/core/cards/cardIntroModel.js';

const activeConn = { id: 'active', models: [
  { id: 'a', name: 'Alpha', family: 'claude', routeId: 'aws/claude' },
  { id: 'b', name: 'Beta', family: 'gemini', routeId: 'gcp/gemini', starred: true },
  { id: 'c', name: 'Other', family: 'claude', routeId: 'aws/claude' },
], modelGroups: [{ id: 'g', label: 'Team', members: ['b', 'missing', 'a'] }] };
const external = { id: 'external', models: Array.from({ length: 20 }, (_, i) => ({ id: `e${i}`, name: 'Alpha', starred: true })) };
const sections = (patch = {}) => buildConnectionModelSections({ activeConn, connections: [activeConn, external],
  modelQuery: '', familyFilter: 'all', mergedCustomFamilies: [], routeLabelById: new Map(), ...patch });
const ids = (models) => models.map((model) => model.id);

test('model groups retain member order, exclude missing and flat duplicates, and keep stars visible', () => {
  const before = structuredClone(activeConn);
  const result = sections();
  assert.deepEqual(ids(result.groupSections[0].models), ['b', 'a']);
  assert.deepEqual(ids(result.starredActiveModels), ['b']);
  assert.deepEqual(ids(result.regularActiveModels), ['c']);
  assert.deepEqual(result.otherProviderMatches, []);
  assert.deepEqual(activeConn, before);
  const groups = sections({ familyFilter: 'groups' });
  assert.deepEqual(ids(groups.groupSections[0].models), ['b', 'a']);
  for (const field of ['starredActiveModels', 'regularActiveModels', 'otherProviderMatches']) assert.deepEqual(groups[field], []);
});

test('group name search brings all members; member search and nonmatching queries narrow groups', () => {
  assert.deepEqual(ids(sections({ modelQuery: ' TEAM ' }).groupSections[0].models), ['b', 'a']);
  const alpha = sections({ modelQuery: 'Alpha' });
  assert.deepEqual(ids(alpha.groupSections[0].models), ['a']);
  assert.equal(alpha.otherProviderMatches[0].models.length, 15);
  assert.deepEqual(sections({ modelQuery: 'none' }).groupSections, []);
});

test('family, route, custom, starred and route-label filters use the same model rule', () => {
  for (const patch of [{ familyFilter: 'claude' }, { familyFilter: 'route:aws/claude' },
    { familyFilter: 'custom', mergedCustomFamilies: [{ id: 'custom', match: 'aws' }] }]) {
    const result = sections(patch);
    assert.deepEqual(result.groupSections, []);
    assert.deepEqual(ids(result.regularActiveModels), ['c']);
  }
  const starred = sections({ familyFilter: 'starred' });
  assert.deepEqual(ids(starred.starredActiveModels), ['b']);
  assert.equal(starred.otherProviderMatches[0].models.length, 15);
  const label = sections({ modelQuery: 'Bedrock', routeLabelById: new Map([['aws/claude', 'Bedrock']]) });
  assert.deepEqual(ids(label.groupSections[0].models), ['a']);
  assert.deepEqual(ids(label.regularActiveModels), ['c']);
  assert.deepEqual(sections({ activeConn: null, connections: [] }).groupSections, []);
});

test('route normalization, labels, health and context badges are pure formatting rules', () => {
  assert.equal(normalizePickerRouteId('https://example.test/Proxy/AWS/Claude/v1/chat/completions?x=1'), 'aws/claude');
  assert.equal(normalizePickerRouteId('/proxy/v1/models'), '');
  assert.equal(formatPickerRouteLabel('gcp/claude'), 'GCP Claude');
  assert.equal(formatPickerRouteLabel('azure/my_ai'), 'Azure My AI');
  assert.equal(formatContextBadge(200_000, 1_000_000), '200K/1M');
  assert.equal(formatContextBadge(128_000, 128_000), '128K');
  assert.equal(formatContextBadge(-1), null);
  assert.equal(getConnDotState({ isConfigured: true }), 'is-ok');
  assert.equal(getConnDotState({ health: { state: 'online' }, hasKey: true, aliveKeysCount: 0 }), 'is-dead');
  assert.equal(getConnDotState({ health: { state: 'degraded' } }), 'is-warn');
});

test('timeline preview preserves rich native fields and supplies metadata fallbacks without mutation', () => {
  const node = { fileName: 'saved.jsonl', messageCount: 5, personaName: 'Reader', lastSendDate: 'Saved',
    checkpoint: { id: 'node-point' }, lastMessage: { mes: '<think>reason</think>Answer', is_user: true,
      swipe_id: 1, swipe_count: 3, attachments: [{ id: 'attachment' }], extra: { api: 'fixture', time_spent: 42, token_usage: { total: 7 } } } };
  const before = structuredClone(node);
  const result = buildLastMessageForPreview(node, 'Character');
  assert.equal(result.index, 4);
  assert.equal(result.sender, 'Reader');
  assert.equal(result.text, node.lastMessage.mes);
  assert.equal(result.isUser, true);
  assert.equal(result.time, 'Saved');
  assert.equal(result.durationMs, 42);
  assert.equal(result.api, 'fixture');
  assert.deepEqual(result.tokenUsage, { total: 7 });
  assert.deepEqual(result.checkpoint, { id: 'node-point' });
  assert.deepEqual(result.attachments, [{ id: 'attachment' }]);
  assert.equal(result.swipeCount, 3);
  assert.deepEqual(node, before);
  assert.equal(buildLastMessageForPreview({ fileName: 'empty', lastPreview: 'Summary' }, 'Character').text, 'Summary');
  assert.equal(buildLastMessageForPreview(null, '').text, '*(No messages in this chat yet)*');
});

test('editable snapshot excludes runtime metadata but detects all native editing domains', () => {
  const card = { name: 'Fixture', description: 'Saved', extensions: { unknown: { retained: true } } };
  const baseline = serializeCardEditableSnapshot(card);
  assert.equal(serializeCardEditableSnapshot(null), '');
  assert.equal(serializeCardEditableSnapshot({ ...card, characterMeta: { portraits: ['new'] }, chatStats: { messages: 9 }, avatarUrl: 'new' }), baseline);
  for (const patch of [{ description: 'Draft' }, { first_mes: 'Greeting' }, { group_only_greetings: ['Group'] },
    { embeddedTags: ['tag'] }, { extensions: { unknown: { retained: false } } }]) {
    assert.notEqual(serializeCardEditableSnapshot({ ...card, ...patch }), baseline);
  }
});

test('intro targets enforce storage identity, clamp selection and separate native from portrait metadata', () => {
  const card = { avatar: 'Fixture.json', first_mes: 'First', alternate_greetings: ['Second'], group_only_greetings: ['Group'],
    characterMeta: { introsMeta: [{ title: 'Title', portraitUrl: 'shown', rawPortraitUrl: 'raw' }] } };
  assert.equal(resolveIntroEditorTargetData(card, { cardId: 'Other.json' }), null);
  const first = resolveIntroEditorTargetData(card, { index: -1 });
  assert.equal(first.text, 'First');
  assert.equal(first.portraitUrl, 'shown');
  assert.equal(first.rawPortraitUrl, 'raw');
  assert.equal(resolveIntroEditorTargetData(card, { index: 99 }).text, 'Second');
  assert.equal(resolveIntroEditorTargetData(card, { kind: 'group' }).text, 'Group');
  assert.deepEqual(padIntroMetaArray(null, 1), [{ title: '', portraitUrl: null, rawPortraitUrl: null }]);
  assert.deepEqual(toServerIntroMetaPayload([first]), [{ title: 'Title', portraitUrl: 'raw' }]);
});