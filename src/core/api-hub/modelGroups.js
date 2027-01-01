/**
 * Model Groups — explicit, user-defined lists of interchangeable model variants
 * (e.g. `deepseek-v4-flash-rumble`, `deepseek-v4-flash-kermis`, `deepseek-v4-flash-blurred`
 * on one proxy). Nothing here guesses which models are "the same": the user marks the
 * members by hand, and this module only normalizes and validates that declaration.
 *
 * The module is isomorphic on purpose — the server persists groups in `api-hub.json`
 * and the client renders the same normalized shape, so both sides agree on one contract.
 */

export const MODEL_GROUP_LIMITS = Object.freeze({
  maxGroupsPerConnection: 100,
  maxMembersPerGroup: 50,
  maxLabelLength: 80,
});

/**
 * A folder is created from a single model and grows later: the user clicks `layers` on another
 * model and sends it into the same folder. One member is therefore a valid folder — it simply has
 * nothing to fail over to yet, which the engine handles by sending the request to that member.
 */
export const MIN_MODEL_GROUP_MEMBERS = 1;

export const DEFAULT_MODEL_FAILOVER = Object.freeze({ enabled: false });

function toCleanString(value) {
  return String(value ?? '').trim();
}

/**
 * Normalizes a user-supplied group id. Stored ids are generated server-side; this guard
 * only keeps legacy or hand-edited values from breaking the store.
 */
export function normalizeModelGroupId(raw = '') {
  return toCleanString(raw)
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
}

/** Deduplicates member ids while preserving the user's ordering (it is the fallback order). */
export function normalizeGroupMembers(rawMembers = []) {
  if (!Array.isArray(rawMembers)) return [];
  const seen = new Set();
  const members = [];
  for (const raw of rawMembers) {
    const id = toCleanString(raw);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    members.push(id);
    if (members.length >= MODEL_GROUP_LIMITS.maxMembersPerGroup) break;
  }
  return members;
}

/**
 * Normalizes one group record.
 *
 * `knownModelIds` is optional: when provided, members that no longer exist in the
 * connection catalog are dropped, which keeps groups honest after a proxy refresh.
 * Returns `null` for records that cannot be repaired into a usable group.
 */
export function normalizeModelGroup(raw, { knownModelIds = null, fallbackId = '' } = {}) {
  if (!raw || typeof raw !== 'object') return null;

  const known = Array.isArray(knownModelIds)
    ? new Set(knownModelIds.map((id) => toCleanString(id)).filter(Boolean))
    : null;

  let members = normalizeGroupMembers(raw.members);
  if (known) members = members.filter((id) => known.has(id));
  if (members.length < MIN_MODEL_GROUP_MEMBERS) return null;

  const id = normalizeModelGroupId(raw.id) || normalizeModelGroupId(fallbackId);
  if (!id) return null;

  const label =
    toCleanString(raw.label).slice(0, MODEL_GROUP_LIMITS.maxLabelLength) || members[0];
  const preferredRaw = toCleanString(raw.preferredMemberId);

  // A folder has no on/off state: it is used by clicking it, so a legacy `enabled: false` from an
  // earlier build is dropped instead of surviving as a folder nobody can switch back on.
  return {
    id,
    label,
    members,
    preferredMemberId: members.includes(preferredRaw) ? preferredRaw : '',
  };
}

/**
 * Normalizes a whole list of groups for one connection.
 * Duplicate ids are dropped and a model may belong to only one group, because two groups
 * claiming the same member would make the retry order ambiguous.
 */
export function normalizeModelGroups(rawGroups = [], { knownModelIds = null } = {}) {
  if (!Array.isArray(rawGroups)) return [];
  const seenIds = new Set();
  const claimedMembers = new Set();
  const groups = [];

  for (const raw of rawGroups) {
    if (groups.length >= MODEL_GROUP_LIMITS.maxGroupsPerConnection) break;
    const group = normalizeModelGroup(raw, { knownModelIds });
    if (!group || seenIds.has(group.id)) continue;
    if (group.members.some((id) => claimedMembers.has(id))) continue;
    seenIds.add(group.id);
    for (const id of group.members) claimedMembers.add(id);
    groups.push(group);
  }

  return groups;
}

/** Returns the group that owns `modelId`, or `null` when the model is ungrouped. */
export function findModelGroupForMember(groups = [], modelId = '') {
  const target = toCleanString(modelId);
  if (!target || !Array.isArray(groups)) return null;
  return (
    groups.find(
      (group) => Array.isArray(group?.members) && group.members.includes(target),
    ) || null
  );
}

/** Every member id claimed by any group — used to lock already-grouped models in the picker. */
export function collectGroupedMemberIds(groups = []) {
  const ids = new Set();
  for (const group of Array.isArray(groups) ? groups : []) {
    for (const id of Array.isArray(group?.members) ? group.members : []) {
      const clean = toCleanString(id);
      if (clean) ids.add(clean);
    }
  }
  return ids;
}

/**
 * Resolves which group a connection currently has selected as its active target.
 *
 * The selection is a stored pointer, so it can outlive the group it names. A deleted group must
 * never keep generation aimed at members nobody can see any more, therefore a stale pointer
 * degrades to `''`, which means "one model is selected instead".
 */
export function resolveActiveModelGroupId(groups = [], rawGroupId = '') {
  const target = normalizeModelGroupId(rawGroupId);
  if (!target) return '';
  const list = Array.isArray(groups) ? groups : [];
  return list.some((group) => group?.id === target) ? target : '';
}

/**
 * Retry order for a group: the member that answered last goes first, everything else
 * follows in the user's declared order. A stale preference is ignored rather than trusted.
 */
export function buildModelGroupAttemptOrder(group) {
  const members = normalizeGroupMembers(group?.members);
  if (members.length === 0) return [];
  const preferred = toCleanString(group?.preferredMemberId);
  if (!preferred || !members.includes(preferred)) return members;
  return [preferred, ...members.filter((id) => id !== preferred)];
}

/**
 * Validates a user request to create or edit a group.
 * Returns `{ ok: true, members }` or `{ ok: false, error }` with a message meant for the UI.
 */
export function validateModelGroupMembers(rawMembers = [], { knownModelIds = null } = {}) {
  const members = normalizeGroupMembers(rawMembers);
  if (members.length < MIN_MODEL_GROUP_MEMBERS) {
    return { ok: false, error: 'Pick at least one model to put in the group.' };
  }
  if (Array.isArray(knownModelIds)) {
    const known = new Set(knownModelIds.map((id) => toCleanString(id)).filter(Boolean));
    const unknown = members.filter((id) => !known.has(id));
    if (unknown.length > 0) {
      return { ok: false, error: `Unknown model(s) in this connection: ${unknown.join(', ')}` };
    }
  }
  return { ok: true, members };
}

/** Normalizes the global Model Failover switch stored next to `autoSwitchKeys`. */
export function normalizeModelFailover(raw) {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_MODEL_FAILOVER };
  return { enabled: raw.enabled === true };
}
