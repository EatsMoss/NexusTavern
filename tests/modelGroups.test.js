import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_MODEL_FAILOVER,
  MIN_MODEL_GROUP_MEMBERS,
  MODEL_GROUP_LIMITS,
  buildModelGroupAttemptOrder,
  collectGroupedMemberIds,
  findModelGroupForMember,
  normalizeModelFailover,
  normalizeModelGroup,
  normalizeModelGroups,
  normalizeGroupMembers,
  resolveActiveModelGroupId,
  validateModelGroupMembers,
} from '../src/core/api-hub/modelGroups.js';
import { normalizeStoredConnection } from '../server/services/apiHubStore.js';

const PESTCORE_VARIANTS = [
  'deepseek-v4-flash-rumble',
  'deepseek-v4-flash-kermis',
  'deepseek-v4-flash-blurred',
];

test('group members keep user order and drop duplicates', () => {
  assert.deepEqual(normalizeGroupMembers([...PESTCORE_VARIANTS, 'deepseek-v4-flash-rumble']), [
    ...PESTCORE_VARIANTS,
  ]);
  assert.deepEqual(normalizeGroupMembers(['  a  ', '', null, 'b']), ['a', 'b']);
  assert.deepEqual(normalizeGroupMembers('not-an-array'), []);
  const many = Array.from({ length: MODEL_GROUP_LIMITS.maxMembersPerGroup + 10 }, (_, i) => `m${i}`);
  assert.equal(normalizeGroupMembers(many).length, MODEL_GROUP_LIMITS.maxMembersPerGroup);
});

test('a folder needs at least one known model and grows later', () => {
  const knownModelIds = [...PESTCORE_VARIANTS];

  assert.equal(normalizeModelGroup({ id: 'g1', members: [] }), null);
  assert.equal(normalizeModelGroup(null), null);

  // Members missing from the live catalog are dropped, which can leave a folder with no members.
  assert.equal(
    normalizeModelGroup({ id: 'g1', members: ['gone-model'] }, { knownModelIds }),
    null,
  );

  // A single member is a valid folder: it is created from one model and grows by adding another.
  assert.deepEqual(
    normalizeModelGroup({ id: 'g1', members: ['deepseek-v4-flash-rumble'] }, { knownModelIds }),
    {
      id: 'g1',
      label: 'deepseek-v4-flash-rumble',
      members: ['deepseek-v4-flash-rumble'],
      preferredMemberId: '',
    },
  );

  const group = normalizeModelGroup(
    { id: 'grp_1', label: ' DeepSeek V4 Flash ', members: PESTCORE_VARIANTS },
    { knownModelIds },
  );
  assert.deepEqual(group, {
    id: 'grp_1',
    label: 'DeepSeek V4 Flash',
    members: PESTCORE_VARIANTS,
    preferredMemberId: '',
  });
});

test('labels fall back to the first member and preferred members must stay inside the group', () => {
  const group = normalizeModelGroup({
    id: 'grp_x',
    members: PESTCORE_VARIANTS,
    preferredMemberId: 'some-other-model',
  });
  assert.equal(group.label, PESTCORE_VARIANTS[0]);
  assert.equal(group.preferredMemberId, '');

  const withPreferred = normalizeModelGroup({
    id: 'grp_y',
    members: PESTCORE_VARIANTS,
    preferredMemberId: 'deepseek-v4-flash-kermis',
  });
  assert.equal(withPreferred.preferredMemberId, 'deepseek-v4-flash-kermis');

  // Folders have no on/off state any more, so a legacy flag from an older build is dropped
  // instead of keeping the folder switched off with no UI to switch it back on.
  assert.equal('enabled' in withPreferred, false);
  assert.equal(
    'enabled' in normalizeModelGroup({ id: 'grp_z', members: PESTCORE_VARIANTS, enabled: false }),
    false,
  );
});

test('one model may belong to only one group so the retry order stays unambiguous', () => {
  const groups = normalizeModelGroups([
    { id: 'g1', label: 'First', members: PESTCORE_VARIANTS },
    { id: 'g2', label: 'Overlapping', members: ['deepseek-v4-flash-rumble', 'claude-opus-5'] },
    { id: 'g3', label: 'Independent', members: ['claude-opus-5', 'claude-sonnet-5'] },
    { id: 'g1', label: 'Duplicate id', members: ['a-model', 'b-model'] },
  ]);

  assert.deepEqual(groups.map((g) => g.id), ['g1', 'g3']);
  assert.deepEqual(collectGroupedMemberIds(groups), new Set([
    ...PESTCORE_VARIANTS,
    'claude-opus-5',
    'claude-sonnet-5',
  ]));
});

test('attempt order puts the member that answered last first and ignores stale preferences', () => {
  assert.deepEqual(buildModelGroupAttemptOrder({ members: PESTCORE_VARIANTS }), PESTCORE_VARIANTS);

  assert.deepEqual(
    buildModelGroupAttemptOrder({
      members: PESTCORE_VARIANTS,
      preferredMemberId: 'deepseek-v4-flash-blurred',
    }),
    ['deepseek-v4-flash-blurred', 'deepseek-v4-flash-rumble', 'deepseek-v4-flash-kermis'],
  );

  assert.deepEqual(
    buildModelGroupAttemptOrder({
      members: PESTCORE_VARIANTS,
      preferredMemberId: 'retired-model',
    }),
    PESTCORE_VARIANTS,
  );

  assert.deepEqual(buildModelGroupAttemptOrder(null), []);
});

test('validation rejects empty folders and unknown models with readable errors', () => {
  const knownModelIds = [...PESTCORE_VARIANTS];

  assert.equal(MIN_MODEL_GROUP_MEMBERS, 1);
  const empty = validateModelGroupMembers([], { knownModelIds });
  assert.equal(empty.ok, false);
  assert.match(empty.error, /at least one model/);

  const unknown = validateModelGroupMembers(
    ['deepseek-v4-flash-rumble', 'not-in-catalog'],
    { knownModelIds },
  );
  assert.equal(unknown.ok, false);
  assert.match(unknown.error, /not-in-catalog/);

  // One model is enough to create a folder; more are added by sending them in later.
  assert.deepEqual(validateModelGroupMembers(['deepseek-v4-flash-rumble'], { knownModelIds }), {
    ok: true,
    members: ['deepseek-v4-flash-rumble'],
  });

  const ok = validateModelGroupMembers(PESTCORE_VARIANTS, { knownModelIds });
  assert.deepEqual(ok, { ok: true, members: PESTCORE_VARIANTS });
});

test('findModelGroupForMember resolves the owning group', () => {
  const groups = normalizeModelGroups([
    { id: 'g1', label: 'Flash', members: PESTCORE_VARIANTS },
  ]);
  assert.equal(findModelGroupForMember(groups, 'deepseek-v4-flash-kermis')?.id, 'g1');
  assert.equal(findModelGroupForMember(groups, 'claude-opus-5'), null);
  assert.equal(findModelGroupForMember(groups, ''), null);
  assert.equal(findModelGroupForMember(null, 'deepseek-v4-flash-kermis'), null);
});

test('model failover defaults to off and only an explicit true enables it', () => {
  assert.deepEqual(normalizeModelFailover(null), DEFAULT_MODEL_FAILOVER);
  assert.deepEqual(normalizeModelFailover({}), { enabled: false });
  assert.deepEqual(normalizeModelFailover({ enabled: 'yes' }), { enabled: false });
  assert.deepEqual(normalizeModelFailover({ enabled: true }), { enabled: true });
});

test('the selected folder pointer survives only while its group exists', () => {
  const groups = normalizeModelGroups([
    { id: 'grp_a', label: 'Flash', members: PESTCORE_VARIANTS },
  ]);

  assert.equal(resolveActiveModelGroupId(groups, 'grp_a'), 'grp_a');
  assert.equal(resolveActiveModelGroupId(groups, ' grp_a '), 'grp_a');

  // A deleted group must not keep generation aimed at members nobody can see any more.
  assert.equal(resolveActiveModelGroupId(groups, 'grp_deleted'), '');
  assert.equal(resolveActiveModelGroupId(groups, ''), '');
  assert.equal(resolveActiveModelGroupId([], 'grp_a'), '');
  assert.equal(resolveActiveModelGroupId(null, 'grp_a'), '');
});

test('stored connections drop a folder pointer that no longer resolves', () => {
  const withGroup = normalizeStoredConnection({
    id: 'conn_1',
    name: 'pestcore.org',
    baseUrl: 'https://pestcore.org',
    modelGroups: [{ id: 'grp_a', label: 'Flash', members: PESTCORE_VARIANTS }],
    activeModelGroupId: 'grp_a',
  });
  assert.equal(withGroup.activeModelGroupId, 'grp_a');

  const dangling = normalizeStoredConnection({
    id: 'conn_1',
    name: 'pestcore.org',
    baseUrl: 'https://pestcore.org',
    modelGroups: [{ id: 'grp_a', label: 'Flash', members: PESTCORE_VARIANTS }],
    activeModelGroupId: 'grp_gone',
  });
  assert.equal(dangling.activeModelGroupId, '');

  // Files written before folders existed simply have no selection.
  const legacy = normalizeStoredConnection({
    id: 'conn_1',
    name: 'pestcore.org',
    baseUrl: 'https://pestcore.org',
  });
  assert.equal(legacy.activeModelGroupId, '');
});
