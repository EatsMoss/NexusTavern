import { WI_SELECTIVE_LOGIC } from './worldInfoModel.js';

function escapeRegexLiteral(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Matches a single SillyTavern keyword or `/regex/flags` against a target text buffer.
 * Supports Unicode / Cyrillic whole-word boundaries (`\p{L}\p{N}_`) rather than ASCII-only `\b`.
 */
export function matchWorldInfoKey(
  haystack,
  rawKey,
  { caseSensitive = false, matchWholeWords = false } = {},
) {
  const key = String(rawKey ?? '').trim();
  if (!key || !haystack) return false;

  const rxMatch = key.match(/^\/(.+)\/([dgimsuvy]*)$/);
  if (rxMatch && rxMatch[1]) {
    try {
      const rawFlags = rxMatch[2] || '';
      const cleanFlags = rawFlags.replace(/g/g, '');
      const rx = new RegExp(rxMatch[1], cleanFlags || (caseSensitive ? '' : 'i'));
      return rx.test(haystack);
    } catch {
      return false;
    }
  }

  if (matchWholeWords) {
    const startsWord = /^[\p{L}\p{N}_]/u.test(key);
    const endsWord = /[\p{L}\p{N}_]$/u.test(key);
    const lead = startsWord ? '(?:^|[^\\p{L}\\p{N}_])' : '';
    const trail = endsWord ? '(?=$|[^\\p{L}\\p{N}_])' : '';
    const flags = caseSensitive ? 'u' : 'iu';
    try {
      const rx = new RegExp(`${lead}${escapeRegexLiteral(key)}${trail}`, flags);
      return rx.test(haystack);
    } catch {
      // Fallback to substring below
    }
  }

  if (caseSensitive) {
    return haystack.includes(key);
  }
  return haystack.toLowerCase().includes(key.toLowerCase());
}

export function evaluateSecondaryLogic(secondaryKeys, logic, matchFn) {
  if (!Array.isArray(secondaryKeys) || secondaryKeys.length === 0) return true;
  switch (Number(logic)) {
    case WI_SELECTIVE_LOGIC.NOT_ALL:
      return !secondaryKeys.every((sk) => matchFn(sk));
    case WI_SELECTIVE_LOGIC.NOT_ANY:
      return !secondaryKeys.some((sk) => matchFn(sk));
    case WI_SELECTIVE_LOGIC.AND_ALL:
      return secondaryKeys.every((sk) => matchFn(sk));
    case WI_SELECTIVE_LOGIC.AND_ANY:
    default:
      return secondaryKeys.some((sk) => matchFn(sk));
  }
}

export function passesCharacterAndTriggerFilters(
  entry,
  { charName = '', cardAvatar = '', cardTags = [], generationType = 'normal' } = {},
) {
  if (Array.isArray(entry.triggers) && entry.triggers.length > 0 && generationType) {
    const genLower = String(generationType).toLowerCase();
    const allowed = entry.triggers.map((t) => String(t).toLowerCase());
    if (!allowed.includes(genLower)) return false;
  }

  const cf = entry.characterFilter;
  if (cf && (cf.names?.length > 0 || cf.tags?.length > 0)) {
    const avatarStem = String(cardAvatar || '').replace(/\.(png|json)$/i, '').toLowerCase();
    const cNameLower = String(charName || '').trim().toLowerCase();
    const tagSet = new Set((cardTags || []).map((t) => String(t || '').trim().toLowerCase()));

    const matchedName = (cf.names || []).some((n) => {
      const nl = String(n || '').trim().toLowerCase();
      return nl && (nl === cNameLower || nl === avatarStem || nl === String(cardAvatar).toLowerCase());
    });
    const matchedTag = (cf.tags || []).some((t) => tagSet.has(String(t || '').trim().toLowerCase()));
    const hit = matchedName || matchedTag;
    if (cf.isExclude ? hit : !hit) return false;
  }

  return true;
}

/**
 * Evaluates deterministic timed effects (`delay`, `sticky`, `cooldown`) across message history.
 */
export function evaluateTimedEffectStatus(entry, messageTexts = [], matchInMessageFn) {
  const totalMsgs = messageTexts.length;
  if (entry.delay > 0 && totalMsgs < entry.delay) {
    return { blocked: true, stickyHit: false };
  }
  if (entry.sticky <= 0 && entry.cooldown <= 0) {
    return { blocked: false, stickyHit: false };
  }

  let activeStickyUntil = -1;
  let activeCooldownUntil = -1;

  for (let i = 0; i < totalMsgs; i += 1) {
    if (entry.delay > 0 && i + 1 < entry.delay) continue;
    if (i <= activeStickyUntil) continue;
    if (i <= activeCooldownUntil) continue;

    if (matchInMessageFn(messageTexts[i])) {
      if (entry.sticky > 0) {
        activeStickyUntil = i + entry.sticky;
        if (entry.cooldown > 0) activeCooldownUntil = activeStickyUntil + entry.cooldown;
      } else if (entry.cooldown > 0) {
        activeCooldownUntil = i + entry.cooldown;
      }
    }
  }

  const currentTurnIdx = Math.max(0, totalMsgs - 1);
  if (entry.sticky > 0 && currentTurnIdx <= activeStickyUntil) {
    return { blocked: false, stickyHit: true };
  }
  if (entry.cooldown > 0 && currentTurnIdx <= activeCooldownUntil) {
    return { blocked: true, stickyHit: false };
  }
  return { blocked: false, stickyHit: false };
}

export function resolveInclusionGroups(candidates, rng = Math.random) {
  const ungrouped = [];
  const groupsMap = new Map();

  for (const item of candidates) {
    const grpName = String(item.entry.group || '').trim();
    if (!grpName) {
      ungrouped.push(item);
      continue;
    }
    if (!groupsMap.has(grpName)) groupsMap.set(grpName, []);
    groupsMap.get(grpName).push(item);
  }

  const winners = [...ungrouped];
  for (const members of groupsMap.values()) {
    if (members.length === 1) {
      winners.push(members[0]);
      continue;
    }
    const prioritized = members.filter((m) => m.entry.groupOverride);
    if (prioritized.length > 0) {
      prioritized.sort((a, b) => b.entry.order - a.entry.order);
      winners.push(prioritized[0]);
      continue;
    }
    const totalWeight = members.reduce((s, m) => s + Math.max(1, m.entry.groupWeight || 100), 0);
    let roll = rng() * totalWeight;
    let chosen = members[0];
    for (const m of members) {
      roll -= Math.max(1, m.entry.groupWeight || 100);
      if (roll <= 0) {
        chosen = m;
        break;
      }
    }
    winners.push(chosen);
  }

  return winners;
}
