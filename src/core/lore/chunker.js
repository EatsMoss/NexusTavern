/**
 * Isomorphic chunker that slices lorebook entries into retrieval passages.
 *
 * Granularity ladder: whole entry -> paragraphs -> sentences -> words -> hard
 * character cut. Paragraph boundaries win, sentence boundaries come next, and
 * `maxTokens` is always a hard ceiling. Each passage keeps the entry comment as a
 * `title` anchor and `entryUid` so the packer can reassemble / trace the source.
 */

import { estimateLoreTokens } from '../worlds/worldInfoModel.js';
import { computePassageFacets } from './facets.js';
import { SENTENCE_BREAK_RE } from './passageText.js';

// Same character-per-token ratio as `estimateLoreTokens`, used for the hard cut.
export const CHARS_PER_TOKEN = 3.8;
export const DEFAULT_CHUNKER_CONFIG = Object.freeze({
  targetTokens: 300, maxTokens: 600, respectStructuralBreaks: true,
});

const PARAGRAPH_BREAK_RE = /\n[ \t]*\n[ \t\n]*/g;
const STRUCTURAL_BREAK_RE = /^\s*(?:<\/?[A-Za-z][A-Za-z0-9_+:-]*>|#{1,6}\s+\S.*|={3,}|-{3,}|\*{3,})\s*$/u;
const OPENING_TAG_RE = /^\s*<[A-Za-z][A-Za-z0-9_+:-]*>\s*$/u;
const CLOSING_TAG_RE = /^\s*<\/[A-Za-z][A-Za-z0-9_+:-]*>\s*$/u;
const RULE_LINE_RE = /^\s*(?:={3,}|-{3,}|\*{3,}|#-(?:#-)+#?|```[^\n]*)\s*$/u;
const HEADING_LINE_RE = /^\s*#{1,6}\s+\S.*\s*$/u;
export { SENTENCE_BREAK_RE };

// Windows-authored lorebooks use CRLF; passages are stored with LF so paragraph
// boundaries, token estimates and prompt text stay identical across platforms.
function normalizeLineEndings(text) {
  return String(text).replace(/\r\n?/g, '\n');
}

function toBoundedInt(value, fallback, min, max) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(parsed)));
}

/**
 * Normalizes chunker parameters; `maxTokens` can never be lower than `targetTokens`.
 */
export function normalizeChunkerConfig(raw = {}) {
  const targetTokens = toBoundedInt(
    raw?.targetTokens,
    DEFAULT_CHUNKER_CONFIG.targetTokens,
    32,
    4000,
  );
  const maxTokens = Math.max(
    targetTokens,
    toBoundedInt(
      raw?.maxTokens,
      Math.max(DEFAULT_CHUNKER_CONFIG.maxTokens, targetTokens),
      32,
      8000,
    ),
  );
  const respectStructuralBreaks = typeof raw?.respectStructuralBreaks === 'boolean'
    ? raw.respectStructuralBreaks : DEFAULT_CHUNKER_CONFIG.respectStructuralBreaks;
  return { targetTokens, maxTokens, respectStructuralBreaks };
}

// Every segment keeps its own trailing separators, so joining segments with an
// empty string reconstructs the original passage without whitespace loss.
function splitKeepingSeparator(text, separatorRe) {
  const parts = [];
  let lastIndex = 0;
  separatorRe.lastIndex = 0;
  let match = separatorRe.exec(text);
  while (match) {
    const end = match.index + match[0].length;
    parts.push(text.slice(lastIndex, end));
    lastIndex = end;
    match = separatorRe.exec(text);
  }
  if (lastIndex < text.length) parts.push(text.slice(lastIndex));
  return parts.filter((part) => part.length > 0);
}

function splitParagraphs(text) {
  return splitKeepingSeparator(text, PARAGRAPH_BREAK_RE);
}

function splitSentences(text) {
  const parts = splitKeepingSeparator(text, SENTENCE_BREAK_RE);
  return parts.length > 1 ? parts : [text];
}

function splitWords(text) {
  const parts = String(text).match(/\S+\s*/gu);
  return parts && parts.length > 1 ? parts : [text];
}

function hardSplit(text, maxTokens) {
  const charBudget = Math.max(1, Math.floor(maxTokens * CHARS_PER_TOKEN));
  const pieces = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(text.length, start + charBudget);
    // Never cut a surrogate pair in half.
    if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end -= 1;
    pieces.push(text.slice(start, end));
    start = end;
  }
  return pieces.length > 0 ? pieces : [text];
}

/**
 * Splits one text node into pieces that each fit the hard token ceiling.
 */
function splitToFit(text, maxTokens) {
  if (!text) return [];
  if (estimateLoreTokens(text) <= maxTokens) return [text];
  for (const splitter of [splitParagraphs, splitSentences, splitWords]) {
    const parts = splitter(text);
    if (parts.length > 1) {
      return parts.flatMap((part) => splitToFit(part, maxTokens));
    }
  }
  return hardSplit(text, maxTokens);
}

function packPassages(text, config) {
  const segments = splitParagraphs(text).flatMap((part) => splitToFit(part, config.maxTokens));
  const passages = [];
  let buffer = '';
  let bufferTokens = 0;

  const flush = () => {
    const clean = buffer.trim();
    if (clean) passages.push(clean);
    buffer = '';
    bufferTokens = 0;
  };

  for (const segment of segments) {
    if (!segment) continue;
    const segmentTokens = estimateLoreTokens(segment);
    if (buffer && bufferTokens + segmentTokens > config.targetTokens) flush();
    buffer += segment;
    bufferTokens += segmentTokens;
  }
  flush();
  return passages;
}

function isStructuralHeaderOnly(text) {
  const lines = String(text ?? '').split('\n').filter((line) => line.trim().length > 0);
  if (lines.length === 0) return true;
  return lines.every((line) => OPENING_TAG_RE.test(line) || HEADING_LINE_RE.test(line) || RULE_LINE_RE.test(line));
}

// Keep every separator in its source section. Closing tags end the current
// section; headings, opening tags and rules begin the next one. Packing each
// section independently prevents an underfilled tail from absorbing its neighbor,
// while keeping consecutive wrapper tags/headings/rules attached to their body
// prevents junk micro-chunks (`---`, `<TAG>`, bare headings).
function splitStructuralSections(text) {
  const sections = [];
  let buffer = '';
  const flush = () => {
    if (buffer) sections.push(buffer);
    buffer = '';
  };
  for (const line of text.match(/[^\n]*\n|[^\n]+$/gu) || []) {
    if (CLOSING_TAG_RE.test(line)) {
      if (isStructuralHeaderOnly(buffer) && sections.length > 0 && !OPENING_TAG_RE.test(buffer.trim().split('\n')[0] || '')) {
        sections[sections.length - 1] += buffer + line;
        buffer = '';
      } else {
        buffer += line;
        flush();
      }
    } else if (STRUCTURAL_BREAK_RE.test(line)) {
      // Only start a new section if the current buffer already has body content.
      // This keeps `<TAG>\n### Heading\nBody` together instead of creating empty
      // 1-line `<TAG>` or `---` chunks.
      if (buffer && !isStructuralHeaderOnly(buffer)) flush();
      buffer += line;
    } else {
      buffer += line;
    }
  }
  if (buffer) {
    if (isStructuralHeaderOnly(buffer) && sections.length > 0 && buffer.trim().split('\n').every((l) => RULE_LINE_RE.test(l))) {
      sections[sections.length - 1] += buffer;
    } else {
      flush();
    }
  }
  return sections;
}

/**
 * Slices a single normalized lore entry into passages.
 * Returns `{ text, tokens, position }` where `position` is the passage order inside the entry.
 */
export function chunkLoreEntry(entry, config = DEFAULT_CHUNKER_CONFIG) {
  const cfg = normalizeChunkerConfig(config);
  const content = normalizeLineEndings(entry?.content ?? '');
  if (!content.trim()) return [];
  const sections = cfg.respectStructuralBreaks ? splitStructuralSections(content) : [content];
  return sections.flatMap((section) => packPassages(section, cfg)).map((text, position) => ({
    text,
    tokens: estimateLoreTokens(text),
    position,
  }));
}

/**
 * Slices one lorebook into cache-ready chunks with stable sequential ids (`c0`, `c1`, ...).
 */
export function chunkWorldBook(book, config = DEFAULT_CHUNKER_CONFIG, { startIndex = 0 } = {}) {
  const cfg = normalizeChunkerConfig(config);
  const bookName = String(book?.name || 'World').trim() || 'World';
  const entries = Array.isArray(book?.entries) ? book.entries : [];
  const chunks = [];

  entries.forEach((entry, entryIndex) => {
    if (!entry || entry.disable) return;
    const passages = chunkLoreEntry(entry, cfg);
    if (passages.length === 0) return;
    const parsedUid = Number(entry.uid);
    const entryUid = Number.isFinite(parsedUid) ? parsedUid : entryIndex;
    const title = String(entry.comment ?? '').trim();
    for (const passage of passages) {
      chunks.push({
        id: `c${startIndex + chunks.length}`,
        entryUid,
        title,
        text: passage.text,
        tokens: passage.tokens,
        position: passage.position,
        isConstant: Boolean(entry.constant),
        facets: computePassageFacets(passage.text),
        bookName,
      });
    }
  });

  return chunks;
}

/**
 * Slices several lorebooks into one flat chunk list with index-unique ids.
 */
export function chunkWorldBooks(books = [], config = DEFAULT_CHUNKER_CONFIG) {
  const out = [];
  for (const book of Array.isArray(books) ? books : []) {
    const bookChunks = chunkWorldBook(book, config, { startIndex: out.length });
    for (const chunk of bookChunks) out.push(chunk);
  }
  return out;
}

/**
 * Builds the BM25 document text for a chunk: the entry title acts as a retrieval anchor.
 */
export function buildChunkIndexText(chunk) {
  const title = String(chunk?.title ?? '').trim();
  const text = String(chunk?.text ?? '');
  return title ? `${title}\n${text}` : text;
}