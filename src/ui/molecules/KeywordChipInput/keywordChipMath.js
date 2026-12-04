/**
 * Pure parsing, splitting, deduplication, and `/regex/flags` validation helpers
 * for `KeywordChipInput` (SillyTavern World Info keys & filter chip lists).
 */

const VALID_REGEX_FLAGS = /^[dgimsuvy]*$/;

/**
 * Inspects a single keyword token and reports whether it uses SillyTavern's
 * `/pattern/flags` regular expression syntax and whether it compiles cleanly.
 */
export function inspectKeywordToken(rawToken = '') {
  const token = String(rawToken ?? '').trim();
  if (!token) {
    return {
      token: '',
      isRegex: false,
      valid: true,
      pattern: '',
      flags: '',
      error: '',
    };
  }

  // SillyTavern treats `/pattern/flags` (with at least 1 char pattern) as a RegExp key
  if (token.startsWith('/') && token.length > 2) {
    const lastSlash = token.lastIndexOf('/');
    if (lastSlash > 0) {
      const pattern = token.slice(1, lastSlash);
      const flags = token.slice(lastSlash + 1);
      if (VALID_REGEX_FLAGS.test(flags)) {
        try {
          // Validate syntax
          new RegExp(pattern, flags);
          return {
            token,
            isRegex: true,
            valid: true,
            pattern,
            flags,
            error: '',
          };
        } catch (err) {
          return {
            token,
            isRegex: true,
            valid: false,
            pattern,
            flags,
            error: err?.message || 'Invalid regular expression',
          };
        }
      }
    }
  }

  return {
    token,
    isRegex: false,
    valid: true,
    pattern: token,
    flags: '',
    error: '',
  };
}

/**
 * Splits a raw string of comma- or newline-separated keywords into clean tokens
 * while preserving commas inside `/regex{1,3}/flags` literals and escaped `\,`.
 */
export function splitKeywordInputTokens(rawText = '') {
  const text = String(rawText ?? '');
  if (!text.trim()) return [];

  const tokens = [];
  let buf = '';
  let inRegex = false;
  let escaped = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];

    if (escaped) {
      if (ch === ',' && !inRegex) {
        buf += ',';
      } else {
        buf += `\\${ch}`;
      }
      escaped = false;
      continue;
    }

    if (ch === '\\') {
      escaped = true;
      continue;
    }

    // Start of a `/regex/flags` literal at the beginning of a token
    if (ch === '/' && !inRegex && buf.trim() === '') {
      inRegex = true;
      buf += ch;
      continue;
    }

    // Potential closing `/` of a regex literal
    if (ch === '/' && inRegex && buf.trim().length > 1) {
      let j = i + 1;
      while (j < text.length && /[a-z]/i.test(text[j])) {
        j += 1;
      }
      const nextAfterFlags = j < text.length ? text[j] : '';
      if (
        nextAfterFlags === '' ||
        nextAfterFlags === ',' ||
        nextAfterFlags === '\n' ||
        nextAfterFlags === '\r' ||
        /\s/.test(nextAfterFlags)
      ) {
        inRegex = false;
      }
      buf += ch;
      continue;
    }

    if ((ch === ',' || ch === '\n' || ch === '\r') && !inRegex) {
      const cleaned = buf.trim();
      if (cleaned) tokens.push(cleaned);
      buf = '';
      continue;
    }

    buf += ch;
  }

  if (escaped) {
    buf += '\\';
  }
  const tail = buf.trim();
  if (tail) tokens.push(tail);

  return tokens;
}

/**
 * Merges incoming raw tokens into an existing string array without case-exact duplicates.
 */
export function mergeUniqueKeywords(existing = [], incoming = []) {
  const base = Array.isArray(existing) ? existing : [];
  const next = [];
  const seen = new Set();

  for (const item of base) {
    const clean = String(item ?? '').trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    next.push(clean);
  }

  const additions = Array.isArray(incoming) ? incoming : splitKeywordInputTokens(incoming);
  let addedCount = 0;
  for (const item of additions) {
    const clean = String(item ?? '').trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    next.push(clean);
    addedCount += 1;
  }

  return { values: next, addedCount };
}

/**
 * Checks whether typing a trailing comma in the live draft should commit the token(s)
 * immediately (true for normal keywords and closed `/regex/flags,`, false inside an unclosed `/regex{1,`).
 */
export function shouldCommitDraftOnComma(draft = '') {
  const str = String(draft ?? '');
  if (!str.endsWith(',') || str.endsWith('\\,')) return false;

  const withoutTrailingComma = str.slice(0, -1).trim();
  if (!withoutTrailingComma) return true;

  if (withoutTrailingComma.startsWith('/')) {
    const lastSlash = withoutTrailingComma.lastIndexOf('/');
    if (lastSlash <= 0) {
      // Unclosed regex literal — keep typing inside `/pattern{1,3}...`
      return false;
    }
    // Make sure the closing slash wasn't escaped (`\/`)
    let backslashes = 0;
    for (let i = lastSlash - 1; i >= 0 && withoutTrailingComma[i] === '\\'; i -= 1) {
      backslashes += 1;
    }
    if (backslashes % 2 === 1) {
      return false;
    }
  }

  return true;
}
