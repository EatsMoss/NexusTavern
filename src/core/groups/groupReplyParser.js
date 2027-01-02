/**
 * Parses end-of-message `<replied_chars>Name1, Name2</replied_chars>` tags (and legacy inline `<char>` tags)
 * from single-message group chat responses to drive dynamic message portraits and bottom speaker stacks.
 */

const REPLIED_CHARS_TAG_RE = /<replied_chars\b[^>]*>([\s\S]*?)<\/replied_chars>/gi;
const PARTIAL_TRAILING_REPLIED_CHARS_RE = /(?:\r?\n)*<replied_chars\b[\s\S]*$/i;

const LEGACY_CHAR_TAG_RE =
  /<char(?:\s+name\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s/>]+))\s*\/?>(?:<\/char>)?|\s*>([^<]*?)<\/char>)/gi;
const PARTIAL_TRAILING_CHAR_TAG_RE = /<char\b[^>]*$|<char>[^<]*$/i;

function normalizeMatchKey(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

/**
 * Matches a tagged character name against the group's members list.
 * Supports exact case-insensitive match, nickname match, first-name/prefix match,
 * and unambiguous substring match.
 */
export function matchGroupSpeakerMember(rawSpeakerName, members = []) {
  const target = normalizeMatchKey(rawSpeakerName);
  if (!target || !Array.isArray(members) || members.length === 0) {
    return null;
  }

  for (const member of members) {
    if (!member) continue;
    if (normalizeMatchKey(member.name) === target) return member;
    if (member.nickname && normalizeMatchKey(member.nickname) === target) return member;
  }

  for (const member of members) {
    if (!member) continue;
    const memberKey = normalizeMatchKey(member.name);
    if (!memberKey) continue;
    if (memberKey.startsWith(`${target} `) || target.startsWith(`${memberKey} `)) {
      return member;
    }
  }

  const partialMatches = members.filter((member) => {
    const memberKey = normalizeMatchKey(member?.name);
    return memberKey && (memberKey.includes(target) || target.includes(memberKey));
  });
  if (partialMatches.length === 1) {
    return partialMatches[0];
  }

  return null;
}

function pushMatchedMember(rawName, members, seen, out) {
  const cleanName = String(rawName || '').trim();
  if (!cleanName) return;
  const matched = matchGroupSpeakerMember(cleanName, members);
  if (!matched) return;
  const key = String(matched.avatar || matched.id || normalizeMatchKey(matched.name));
  if (seen.has(key)) return;
  seen.add(key);
  out.push({
    id: matched.id || matched.avatar || key,
    avatar: matched.avatar || matched.id || '',
    name: matched.name || cleanName,
    avatarUrl: matched.thumbnailUrl || matched.avatarUrl || null,
    initials: String(matched.name || cleanName).trim().slice(0, 2).toUpperCase() || 'CH',
  });
}

/**
 * Extracts unique participating group characters in order of first appearance.
 * Reads `<replied_chars>Name1, Name2</replied_chars>` first (including partial tags during streaming),
 * with fallback to legacy inline `<char>Name</char>` tags.
 */
export function extractGroupCharacterMentions(rawText = '', members = []) {
  const source = String(rawText || '');
  if (!source || !source.includes('<')) {
    return { firstMention: null, additionalMentions: [], allMentions: [] };
  }

  const seen = new Set();
  const allMentions = [];

  if (/<replied_chars\b/i.test(source)) {
    REPLIED_CHARS_TAG_RE.lastIndex = 0;
    let match;
    while ((match = REPLIED_CHARS_TAG_RE.exec(source)) !== null) {
      const inner = String(match[1] || '');
      for (const token of inner.split(/[,;\r\n]+/)) {
        pushMatchedMember(token, members, seen, allMentions);
      }
    }
    return {
      firstMention: allMentions[0] || null,
      additionalMentions: allMentions.slice(1),
      allMentions,
    };
  }

  if (/<char\b/i.test(source)) {
    LEGACY_CHAR_TAG_RE.lastIndex = 0;
    let match;
    while ((match = LEGACY_CHAR_TAG_RE.exec(source)) !== null) {
      const rawName = String(match[1] || match[2] || match[3] || match[4] || '').trim();
      pushMatchedMember(rawName, members, seen, allMentions);
    }
  }

  return {
    firstMention: allMentions[0] || null,
    additionalMentions: allMentions.slice(1),
    allMentions,
  };
}

/**
 * Strips `<replied_chars>...</replied_chars>` (and legacy `<char>` tags) for clean reader display
 * and for stripping from LLM chat history so portrait metadata is never sent back to the model.
 */
export function stripGroupCharacterTags(rawText = '', { isStreaming = false } = {}) {
  const source = String(rawText || '');
  if (!source || !source.includes('<')) return source;

  let cleaned = source
    .replace(/(?:\r?\n)*<replied_chars\b[^>]*>[\s\S]*?<\/replied_chars>/gi, '')
    .replace(LEGACY_CHAR_TAG_RE, '');

  if (isStreaming) {
    cleaned = cleaned
      .replace(PARTIAL_TRAILING_REPLIED_CHARS_RE, '')
      .replace(PARTIAL_TRAILING_CHAR_TAG_RE, '');
  }

  return cleaned.trimEnd();
}
