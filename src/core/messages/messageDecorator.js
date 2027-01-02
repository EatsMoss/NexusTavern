/**
 * NexusTavern — pure message decoration engine.
 *
 * Works on an HTML string so the very same rules can be reused both in the
 * React render path and inside the generated sandbox document. Decoration is
 * applied strictly to TEXT NODES, so markup coming from a character card
 * (tables, <details>, inputs, custom structures) is never rewritten.
 */

import {
  startsWithDialogueOpenQuote,
  hasUnclosedDialogueQuote,
  parseInlineTree,
  flattenInlineTreeToSegments,
} from './inlineTokenizer.js';
import { displayTemplate } from '../templates/engine.js';

export { startsWithDialogueOpenQuote, hasUnclosedDialogueQuote };

const THINKING_REGEX = /<(?:think|thinking|reasoning|thinking_block)>([\s\S]*?)<\/(?:think|thinking|reasoning|thinking_block)>/gi;
const OPEN_STREAM_THINKING_REGEX = /<(?:think|thinking|reasoning|thinking_block)\b[^>]*>([\s\S]*)$/i;

export function stripThinkingBlocks(rawText = '') {
  return String(rawText || '').replace(THINKING_REGEX, '');
}

export function prepareMessageBodyEdit(rawText = '', explicitReasoning = '', nextBody = '') {
  return {
    text: stripThinkingBlocks(nextBody),
    reasoning: extractThinkingAndCleanBody(rawText, explicitReasoning).reasoningText,
  };
}

const HTML_ESCAPE_MAP = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch]);
}

/**
 * Extracts supported inline reasoning blocks (plus an unclosed trailing block
 * when `isStreaming` is active) and merges them with explicit reasoning
 * metadata. Returns the reasoning text plus the remaining body.
 */
export function extractThinkingAndCleanBody(
  rawText = '',
  explicitReasoning = '',
  { isStreaming = false } = {},
) {
  let body = String(rawText || '');
  const collected = [];

  if (explicitReasoning && String(explicitReasoning).trim()) {
    collected.push(String(explicitReasoning).trim());
  }

  body = body.replace(THINKING_REGEX, (_, inner) => {
    const clean = String(inner || '').trim();
    if (clean && !collected.includes(clean)) {
      collected.push(clean);
    }
    return '';
  });

  if (isStreaming) {
    const openMatch = body.match(OPEN_STREAM_THINKING_REGEX);
    if (openMatch) {
      const partialReasoning = String(openMatch[1] || '').trim();
      if (partialReasoning && !collected.includes(partialReasoning)) {
        collected.push(partialReasoning);
      }
      body = body.slice(0, openMatch.index);
    }
  }

  return {
    reasoningText: collected.join('\n\n').trim(),
    cleanBody: body.trim(),
  };
}

const RECAP_BLOCK_REGEX = /<recap\b[^>]*>([\s\S]*?)<\/recap>/gi;
const OPEN_STREAM_RECAP_REGEX = /<recap\b[^>]*>([\s\S]*)$/i;

function unwrapLegacyRecapDetails(rawInner = '') {
  let cleaned = String(rawInner || '').trim();
  const detailsMatch = cleaned.match(
    /^<details\b[^>]*>\s*(?:<summary\b[^>]*>[\s\S]*?<\/summary>\s*)?([\s\S]*?)<\/details>$/i,
  );
  if (detailsMatch) {
    cleaned = String(detailsMatch[1] || '').trim();
  }
  return cleaned;
}

/**
 * Extracts `<recap>...</recap>` blocks (and an unclosed trailing `<recap>...`
 * shard while `isStreaming` is active) from an AI message body so the recap
 * can be rendered in the dedicated M3 `MessageRecapBox` molecule.
 */
export function extractRecapAndCleanBody(rawBody = '', { isStreaming = false } = {}) {
  let body = String(rawBody || '');
  const collected = [];
  let isRecapStreaming = false;

  if (!body || !/<recap\b/i.test(body)) {
    return { recapText: '', cleanBody: body, isRecapStreaming: false };
  }

  body = body.replace(RECAP_BLOCK_REGEX, (_, inner) => {
    const clean = unwrapLegacyRecapDetails(inner);
    if (clean) collected.push(clean);
    return '';
  });

  if (isStreaming) {
    const openMatch = body.match(OPEN_STREAM_RECAP_REGEX);
    if (openMatch) {
      isRecapStreaming = true;
      const partial = unwrapLegacyRecapDetails(openMatch[1]);
      if (partial) collected.push(partial);
      body = body.slice(0, openMatch.index);
    }
  }

  return {
    recapText: collected.join('\n\n').trim(),
    cleanBody: body.trim(),
    isRecapStreaming,
  };
}

/**
 * Surgically updates (or removes if empty) the `<recap>...</recap>` block inside
 * a raw AI message string while leaving `<story>...</story>` and `<think>` intact.
 */
export function replaceRecapBlockInRawText(rawText = '', nextRecapText = '') {
  const source = String(rawText || '');
  const trimmedRecap = String(nextRecapText || '').trim();
  const replacementBlock = trimmedRecap ? `<recap>\n${trimmedRecap}\n</recap>` : '';

  if (/<recap\b[^>]*>[\s\S]*?<\/recap>/i.test(source)) {
    let replacedFirst = false;
    const updated = source.replace(RECAP_BLOCK_REGEX, () => {
      if (!replacedFirst) {
        replacedFirst = true;
        return replacementBlock;
      }
      return '';
    });
    return updated.replace(/\n{3,}/g, '\n\n').trim();
  }

  if (!trimmedRecap) return source;
  return `${source.trimEnd()}\n\n${replacementBlock}`.trim();
}

/**
 * Extracts the latest completed section heading from a streaming or finished
 * Chain-of-Thought / reasoning trace (e.g. `**Interpreting the Scene**`,
 * `### Analyzing Character Voice`, `1. **Drafting Reply**: ...`).
 *
 * Incomplete trailing headings (unclosed `**` or an unfinished `# Heading` line
 * without a newline yet) are ignored so the UI label updates cleanly per step
 * instead of flickering character-by-character.
 */
export function extractLatestReasoningHeading(reasoningText = '') {
  if (!reasoningText) return null;
  const normalized = String(reasoningText).replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  let latest = null;

  const cleanHeadingCandidate = (raw) => {
    const stripped = String(raw || '')
      .replace(/[*_`~]+/g, '')
      .replace(/\s+/g, ' ')
      .replace(/[\s:.;—–-]+$/g, '')
      .replace(/\.{2,}$/g, '')
      .replace(/…+$/g, '')
      .trim();
    if (stripped.length < 2 || stripped.length > 110) return null;
    return /[?!]$/.test(stripped) ? stripped : `${stripped}…`;
  };

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i].trim();
    if (!rawLine) continue;

    const withoutListPrefix = rawLine.replace(
      /^(?:[-*•]\s+|\d+[.)]\s+|step\s+\d+\s*[:.-]\s*)/i,
      '',
    );

    // 1. Standalone bold heading line: `**Analyzing the Scene**` or `__Drafting__:`
    const standaloneBold = withoutListPrefix.match(
      /^(?:\*\*([^*\n]{2,110}?)\*\*|__([^_\n]{2,110}?)__)\s*[:—–.-]?\s*$/,
    );
    if (standaloneBold) {
      const cleaned = cleanHeadingCandidate(standaloneBold[1] || standaloneBold[2]);
      if (cleaned) latest = cleaned;
      continue;
    }

    // 2. Bold step lead followed by a colon/dash: `**Analyzing the Scene:** The user...`
    const leadBoldInsideColon = withoutListPrefix.match(
      /^(?:\*\*([^*\n]{2,80}?):\*\*|__([^_\n]{2,80}?):__)\s+\S/,
    );
    if (leadBoldInsideColon) {
      const cleaned = cleanHeadingCandidate(leadBoldInsideColon[1] || leadBoldInsideColon[2]);
      if (cleaned) latest = cleaned;
      continue;
    }

    const leadBoldOutsideColon = withoutListPrefix.match(
      /^(?:\*\*([^*\n]{2,80}?)\*\*|__([^_\n]{2,80}?)__)\s*(?::|—|–|-)\s+\S/,
    );
    if (leadBoldOutsideColon) {
      const cleaned = cleanHeadingCandidate(leadBoldOutsideColon[1] || leadBoldOutsideColon[2]);
      if (cleaned) latest = cleaned;
      continue;
    }

    // 3. Markdown ATX heading (`#`..`######`) — wait for newline so it doesn't flicker mid-word
    if (i < lines.length - 1) {
      const atxMatch = rawLine.match(/^#{1,6}\s+(.{2,110}?)\s*#*$/);
      if (atxMatch) {
        const cleaned = cleanHeadingCandidate(atxMatch[1]);
        if (cleaned) latest = cleaned;
      }
    }
  }

  return latest;
}

/** Resolves supported macros for display without changing persisted variable state. */
export function replaceDisplayMacros(text, userName, charName, context = {}) {
  return displayTemplate(text, {
    ...context,
    userName: userName ?? context.userName,
    charName: charName ?? context.charName,
  });
}

const BLOCK_ELEMENT_TAGS = new Set([
  'ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'DETAILS', 'DIALOG',
  'DD', 'DIV', 'DL', 'DT', 'FIELDSET', 'FIGCAPTION', 'FIGURE',
  'FOOTER', 'FORM', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
  'HEADER', 'HGROUP', 'HR', 'LI', 'MAIN', 'NAV', 'OL',
  'P', 'PRE', 'SECTION', 'SUMMARY', 'TABLE', 'THEAD', 'TBODY',
  'TFOOT', 'TR', 'TD', 'TH', 'UL', 'STYLE', 'CUSTOM-STYLE',
]);

const STRUCTURAL_CONTAINER_TAGS = new Set([
  'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'COLGROUP',
  'UL', 'OL', 'DL', 'SELECT', 'OPTGROUP', 'MENU', 'FIGURE',
]);

const HR_BLOCK_SPLIT_REGEX =
  /(?:^|\n+)[ \t]*(?:-\s*-\s*-+|\*\s*\*\s*\*+|_\s*_\s*_+)[ \t]*(?=\n+|$)\n*/g;

function renderInlineTreeToHtml(nodes) {
  let html = '';
  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i];
    if (node.type === 'text') {
      html += escapeHtml(node.raw);
    } else if (node.type === 'code') {
      html += `<code class="bb-decorator-inline-code">${escapeHtml(node.innerRaw)}</code>`;
    } else if (node.type === 'quote') {
      html += `<span class="bb-decorator-quote">${escapeHtml(node.openRaw)}${renderInlineTreeToHtml(node.children)}${escapeHtml(node.closeRaw)}</span>`;
    } else if (node.type === 'apostrophe') {
      html += `<span class="bb-decorator-apostrophe">${escapeHtml(node.openRaw)}${renderInlineTreeToHtml(node.children)}${escapeHtml(node.closeRaw)}</span>`;
    } else if (node.type === 'bold') {
      html += `<strong class="bb-decorator-bold">${renderInlineTreeToHtml(node.children)}</strong>`;
    } else if (node.type === 'thought') {
      html += `<em class="bb-decorator-thought">${renderInlineTreeToHtml(node.children)}</em>`;
    } else if (node.type === 'bold-thought') {
      html += `<strong class="bb-decorator-bold"><em class="bb-decorator-thought">${renderInlineTreeToHtml(node.children)}</em></strong>`;
    }
  }
  return html;
}

/**
 * Decorates a single plain-text chunk into markup (inline code, bold,
 * thoughts, direct speech quotes, and nested combinations). Tokenization runs
 * before HTML escaping so straight double quotes ("...") match before becoming `&quot;`.
 */
export function decorateInlineText(text = '', { allowTrailingOpenQuote = false } = {}) {
  const source = String(text);
  if (!source) return '';
  const nodes = parseInlineTree(source, {
    allowOpenTail: false,
    allowTrailingOpenQuote: Boolean(allowTrailingOpenQuote),
  });
  return renderInlineTreeToHtml(nodes);
}

function parseMdTableRowCells(rowLine = '') {
  let trimmed = String(rowLine || '').trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
  return trimmed.split('|').map((c) => c.trim());
}

function renderMdTableIfValid(paragraphText = '') {
  const lines = String(paragraphText || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return null;
  if (!lines[0].includes('|') || !lines[1].includes('|')) return null;

  const sepCells = parseMdTableRowCells(lines[1]);
  if (sepCells.length === 0 || !sepCells.every((cell) => /^:?-{2,}:?$/.test(cell))) {
    return null;
  }

  const headers = parseMdTableRowCells(lines[0]);
  if (headers.length === 0) return null;
  const rows = lines.slice(2).map((line) => parseMdTableRowCells(line));
  const thHtml = headers.map((h) => `<th>${decorateInlineText(h)}</th>`).join('');
  const tbodyHtml =
    rows.length > 0
      ? `<tbody>${rows
          .map((r) => `<tr>${r.map((c) => `<td>${decorateInlineText(c)}</td>`).join('')}</tr>`)
          .join('')}</tbody>`
      : '';
  return `<table><thead><tr>${thHtml}</tr></thead>${tbodyHtml}</table>`;
}

/**
 * Splits a plain prose segment into paragraph chunks on blank lines (`\n\n+`),
 * converting single line breaks inside a paragraph into `<br />` and paragraph
 * breaks into a compact `.bb-decorator-para-gap` spacer matching ST + BookboundUI.
 */
function formatProseSegmentLines(segment = '') {
  const normalized = String(segment).replace(/\r\n?/g, '\n');
  if (!normalized) return '';

  const parts = normalized.split(/\n{2,}/);
  return parts
    .map((part, idx) => {
      const mdTableHtml = renderMdTableIfValid(part);
      if (mdTableHtml) return mdTableHtml;
      const nextPart = idx + 1 < parts.length ? parts[idx + 1] : '';
      const continuesSpeech =
        Boolean(nextPart) &&
        startsWithDialogueOpenQuote(nextPart) &&
        hasUnclosedDialogueQuote(part);
      return decorateInlineText(part, { allowTrailingOpenQuote: continuesSpeech }).replace(
        /\n/g,
        '<br />',
      );
    })
    .join('<span class="bb-decorator-para-gap" aria-hidden="true"></span>');
}

/**
 * Decorates a prose text segment and converts newlines (`\n`, `\n\n`)
 * and standalone Markdown horizontal rules (`---`, `- - -`) into HTML.
 */
function formatProseTextNode(rawText = '') {
  if (!rawText) return '';

  const chunks = [];
  let lastIdx = 0;
  let match;
  HR_BLOCK_SPLIT_REGEX.lastIndex = 0;

  while ((match = HR_BLOCK_SPLIT_REGEX.exec(rawText)) !== null) {
    if (match.index > lastIdx) {
      const before = rawText.slice(lastIdx, match.index);
      chunks.push(formatProseSegmentLines(before));
    }
    chunks.push('<hr class="bb-decorator-hr" />');
    lastIdx = match.index + match[0].length;
  }

  if (lastIdx < rawText.length) {
    const tail = rawText.slice(lastIdx);
    chunks.push(formatProseSegmentLines(tail));
  }

  return chunks.join('');
}

function splitSegmentIntoWordTokens(rawSlice, baseOffset) {
  const out = [];
  const wordRegex = /(\s+|\S+)/g;
  let m;
  while ((m = wordRegex.exec(rawSlice)) !== null) {
    const value = m[0];
    out.push({
      offset: baseOffset + m.index,
      text: value,
      isSpace: /^\s+$/.test(value),
    });
  }
  return out;
}

/**
 * Tokenizes an active streaming paragraph into inline styled segments
 * (`plain` | `code` | `bold` | `thought` | `bold-thought` | `apostrophe` | `quote`
 * plus nested flags) — including an unclosed trailing marker while the LLM is
 * mid-sentence — and splits each segment into word tokens keyed by exact
 * character offset from the start of the paragraph.
 */
export function tokenizeStreamingInline(
  text = '',
  { allowOpenTail = true, allowTrailingOpenQuote = false } = {},
) {
  const source = String(text || '');
  if (!source) return [];

  const nodes = parseInlineTree(source, {
    allowOpenTail: Boolean(allowOpenTail),
    allowTrailingOpenQuote: Boolean(allowTrailingOpenQuote),
  });
  const flat = flattenInlineTreeToSegments(nodes, 0);

  return flat.map((seg) => ({
    kind: seg.kind,
    isCode: seg.isCode,
    quoteKind: seg.quoteKind,
    isBold: seg.isBold,
    isThought: seg.isThought,
    offset: seg.offset,
    tokens: splitSegmentIntoWordTokens(seg.raw, seg.tokenOffset),
  }));
}

/** Marks only disclosures at the message edges, including those inside HTML wrappers. */
export function markMessageDetailsEdges(root) {
  const findEdgeDetails = (container, fromEnd) => {
    const nodes = Array.from(container.childNodes || []);
    if (fromEnd) nodes.reverse();
    for (const node of nodes) {
      if (node.nodeType === 3) {
        if ((node.data || '').trim()) return null;
        continue;
      }
      if (node.nodeType !== 1 || node.tagName === 'STYLE') continue;
      if (node.tagName === 'DETAILS') return node;
      return findEdgeDetails(node, fromEnd);
    }
    return null;
  };
  findEdgeDetails(root, false)?.classList.add('bb-decorator-details--first');
  findEdgeDetails(root, true)?.classList.add('bb-decorator-details--last');
}

/**
 * Decorates the TEXT NODES of an arbitrary HTML string, leaving every tag
 * untouched. Walks the DOM so nested card structures survive intact while
 * preserving prose line breaks (`\n`) and blank lines (`\n\n`).
 */
export function decorateTextNodesInHtml(html = '') {
  if (typeof document === 'undefined') return html;
  if (!html || !html.includes('<')) {
    return formatProseTextNode(String(html || '').replace(/\r\n?/g, '\n'));
  }

  const root = document.createElement('div');
  root.innerHTML = html;

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const targets = [];
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (!node.data) continue;
    const parent = node.parentElement;
    // Never touch code / pre / style / script / textarea content.
    if (parent && parent.closest('code, pre, script, style, custom-style, textarea, svg')) {
      continue;
    }
    // Skip whitespace-only text nodes directly inside table/list containers.
    if (parent && STRUCTURAL_CONTAINER_TAGS.has(parent.tagName) && !node.data.trim()) {
      continue;
    }
    targets.push(node);
  }

  for (const node of targets) {
    const parent = node.parentElement;
    const isBlockParent = !parent || parent === root || BLOCK_ELEMENT_TAGS.has(parent.tagName);
    const prev = node.previousSibling;
    const next = node.nextSibling;

    const stripLeadingNewlines =
      (prev === null && isBlockParent) ||
      (prev?.nodeType === 1 && BLOCK_ELEMENT_TAGS.has(prev.tagName));
    const stripTrailingNewlines =
      (next === null && isBlockParent) ||
      (next?.nodeType === 1 && BLOCK_ELEMENT_TAGS.has(next.tagName));

    let text = node.data.replace(/\r\n?/g, '\n');
    if (stripLeadingNewlines) {
      text = text.replace(/^[ \t]*\n+/, '');
    }
    if (stripTrailingNewlines) {
      text = text.replace(/\n+[ \t]*$/, '');
    }

    if (!text) {
      node.data = '';
      continue;
    }

    const formattedHtml = formatProseTextNode(text);
    const wrapper = document.createElement('span');
    wrapper.innerHTML = formattedHtml;
    node.replaceWith(...wrapper.childNodes);
  }

  markMessageDetailsEdges(root);
  return root.innerHTML;
}

const KNOWN_HTML_TAGS = new Set([
  'a', 'abbr', 'address', 'article', 'aside', 'audio',
  'b', 'bdi', 'bdo', 'blockquote', 'br', 'button',
  'caption', 'center', 'cite', 'code', 'col', 'colgroup', 'custom-style',
  'dd', 'del', 'details', 'dfn', 'dialog', 'div', 'dl', 'dt',
  'em', 'fieldset', 'figcaption', 'figure', 'font', 'footer',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hgroup', 'hr',
  'i', 'img', 'input', 'ins', 'kbd', 'label', 'legend', 'li',
  'main', 'mark', 'marquee', 'meter', 'nav', 'ol', 'optgroup', 'option',
  'p', 'picture', 'pre', 'progress', 'q', 'rp', 'rt', 'ruby',
  's', 'samp', 'section', 'select', 'small', 'source', 'span', 'strike',
  'strong', 'style', 'sub', 'summary', 'sup', 'svg',
  'table', 'tbody', 'td', 'textarea', 'tfoot', 'th', 'thead', 'tr', 'track',
  'ul', 'video', 'wbr',
  // Preserve SVG vocabulary here; DOMPurify remains the security boundary.
  'altglyph', 'altglyphdef', 'altglyphitem', 'animate', 'animatecolor',
  'animatemotion', 'animatetransform', 'circle', 'clippath', 'defs', 'desc',
  'ellipse', 'feblend', 'fecolormatrix', 'fecomponenttransfer', 'fecomposite',
  'feconvolvematrix', 'fediffuselighting', 'fedisplacementmap', 'fedistantlight',
  'fedropshadow', 'feflood', 'fefunca', 'fefuncb', 'fefuncg', 'fefuncr',
  'fegaussianblur', 'feimage', 'femerge', 'femergenode', 'femorphology',
  'feoffset', 'fepointlight', 'fespecularlighting', 'fespotlight', 'fetile',
  'feturbulence', 'filter', 'g', 'glyph', 'glyphref', 'image', 'line',
  'lineargradient', 'marker', 'mask', 'metadata', 'mpath', 'path', 'pattern',
  'polygon', 'polyline', 'radialgradient', 'rect', 'set', 'stop', 'switch',
  'symbol', 'text', 'textpath', 'title', 'tref', 'tspan', 'use', 'view',
]);

/**
 * Strips transparent non-HTML XML wrapper tags emitted by roleplay presets
 * (such as `<ru>...</ru>`, `<en>...</en>`, `<response>...</response>`) outside
 * code spans/fences, and optionally hides an incomplete trailing `<tag` shard
 * while a message is actively streaming.
 */
export function stripNonHtmlXmlTags(text = '', { stripTrailingPartial = false } = {}) {
  if (!text) return '';
  const source = String(text);
  if (!source.includes('<')) return source;

  const CODE_SPAN_OR_FENCE = /(```[\s\S]*?```|`[^`\n]+`)/g;
  const XML_TAG_RE = /<\/?([a-zA-Z][\w:-]*)(?:\s[^<>]*)?\/?>/g;

  const cleanPlainSegment = (segment) =>
    segment.replace(XML_TAG_RE, (fullMatch, rawName) => {
      const lower = String(rawName || '').toLowerCase();
      return KNOWN_HTML_TAGS.has(lower) ? fullMatch : '';
    });

  let result = '';
  let lastIdx = 0;
  let match;
  while ((match = CODE_SPAN_OR_FENCE.exec(source)) !== null) {
    if (match.index > lastIdx) {
      result += cleanPlainSegment(source.slice(lastIdx, match.index));
    }
    result += match[0];
    lastIdx = match.index + match[0].length;
  }
  if (lastIdx < source.length) {
    result += cleanPlainSegment(source.slice(lastIdx));
  }

  if (stripTrailingPartial) {
    result = result.replace(/<\/?[a-zA-Z][\w:-]*(?:\s[^<>]{0,80})?$/, '');
  }

  return result;
}

/**
 * Detects whether a message body carries real HTML markup worth rendering
 * (as opposed to plain prose or transparent preset XML wrappers like `<ru>`).
 */
export function hasHtmlMarkup(text = '') {
  const value = String(text).replace(/(```[\s\S]*?```|`[^`\n]+`)/g, '');
  if (!value.includes('<')) return false;
  const tagRe = /<\/?([a-zA-Z][\w:-]*)(?:\s[^<>]*)?\/?>/g;
  let match;
  while ((match = tagRe.exec(value)) !== null) {
    if (KNOWN_HTML_TAGS.has(String(match[1] || '').toLowerCase())) {
      return true;
    }
  }
  return false;
}

/**
 * Stylesheet for the decorator classes. Emitted as a plain CSS string so it
 * can be injected into the app build AND into the generated sandbox document.
 */
export function decoratorStyles() {
  return `
.bb-decorator-bold { font-weight: 650; color: var(--bb-chat-bold-color, inherit); }
.bb-decorator-body u { text-decoration: none; }
.bb-decorator-quote { color: var(--bb-chat-quote-color, var(--bb-quote-color, inherit)); font-weight: 450; font-style: normal; opacity: 1; text-decoration: none; }
.bb-decorator-apostrophe { color: var(--bb-chat-apostrophe-color, inherit); font-style: normal; text-decoration: none; }
.bb-decorator-thought { font-style: italic; color: var(--bb-chat-italic-color, var(--bb-thought-color, inherit)); opacity: 0.94; }
.bb-decorator-quote .bb-decorator-thought, .bb-decorator-quote em, .bb-decorator-quote .bb-decorator-bold, .bb-decorator-quote strong { color: inherit; }
.bb-decorator-apostrophe .bb-decorator-thought, .bb-decorator-apostrophe em, .bb-decorator-apostrophe .bb-decorator-bold, .bb-decorator-apostrophe strong { color: inherit; }
.bb-decorator-para-gap { display: block; height: 9px; }
.bb-decorator-inline-code {
  padding: 1px 5px;
  border-radius: var(--bb-shape-radius-6);
  border: 1px solid var(--bb-page-border-mid, var(--md-sys-color-outline-variant));
  background: var(--bb-chat-code-bg, var(--bb-page-input-bg, var(--md-sys-color-surface-container-lowest)));
  color: var(--bb-chat-code-text, inherit);
  font-family: var(--bb-font-mono, monospace);
  font-size: 0.9em;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  word-break: break-word;
}
.bb-decorator-codeblock__pre,
.bb-decorator-body pre {
  max-width: 100%;
  min-width: 0;
  box-sizing: border-box;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  word-break: break-word;
}
.bb-decorator-codeblock__pre code,
.bb-decorator-body pre code {
  white-space: inherit;
  overflow-wrap: inherit;
  word-break: inherit;
}
.bb-decorator-blockquote {
  margin: 2px 0;
  padding: 6px 12px;
  border-left: 3px solid var(--md-sys-color-tertiary, var(--bb-ink-accent));
  border-radius: 0 var(--md-sys-shape-corner-xs) var(--md-sys-shape-corner-xs) 0;
  background: color-mix(in srgb, var(--md-sys-color-primary) 7%, transparent);
  font-style: italic;
}
.bb-decorator-hr,
.bb-decorator-body hr {
  border: none;
  height: 1px;
  width: 100%;
  margin: 6px 0;
  background: var(--bb-page-border-mid, var(--md-sys-color-outline-variant));
}
`.trim();
}

function closingMarkForOpenRaw(openRaw) {
  if (openRaw === '***') return '***';
  if (openRaw === '**') return '**';
  if (openRaw === '*') return '*';
  if (openRaw === '`') return '`';
  if (openRaw === '"') return '"';
  if (openRaw === '“') return '”';
  if (openRaw === '„') return '“';
  if (openRaw === '«') return '»';
  if (openRaw === "'") return "'";
  if (openRaw === '‘') return '’';
  return '';
}

function collectUnclosedTailMarks(nodes, isRootLevel = true, continuesInNextPara = false) {
  if (!Array.isArray(nodes) || nodes.length === 0) return '';
  const last = nodes[nodes.length - 1];
  if (!last || last.type === 'text') return '';

  let suffix = '';
  if (Array.isArray(last.children) && last.children.length > 0) {
    suffix += collectUnclosedTailMarks(last.children, false, false);
  }

  if (last.closeRaw === '') {
    if (isRootLevel && last.type === 'quote' && continuesInNextPara) {
      return suffix;
    }
    if (String(last.innerRaw || '').trim().length > 0) {
      suffix += closingMarkForOpenRaw(last.openRaw);
    }
  }

  return suffix;
}

function repairParagraphUnclosedTokens(paragraph, continuesInNextPara = false) {
  const trimmed = paragraph.trim();
  if (
    !trimmed ||
    trimmed.startsWith('>') ||
    /^#{1,6}\s/.test(trimmed) ||
    /[<>]/.test(trimmed)
  ) {
    return paragraph;
  }
  if (/^(?:-\s*-\s*-+|\*\s*\*\s*\*+|_\s*_\s*_+)$/.test(trimmed)) {
    return paragraph;
  }

  const fixed = paragraph
    .replace(/(^|[\s"“«'(])\*\*[ \t]+([^*\n]+?)[ \t]+\*\*(?=[\s"”»'.,!?;:)]|$)/gm, '$1**$2**')
    .replace(
      /(^|[\s"“«'(])(?<!\*)\*[ \t]+([^*\n]+?)[ \t]+\*(?!\*)(?=[\s"”»'.,!?;:)]|$)/gm,
      '$1*$2*',
    );

  const tree = parseInlineTree(fixed, { allowOpenTail: true });
  const missingClosing = collectUnclosedTailMarks(tree, true, continuesInNextPara);
  if (!missingClosing) return fixed;

  return `${fixed.trimEnd()}${missingClosing}`;
}

/**
 * Pure RP prose & prompt hygiene rules ported from SillyTavern's Advanced Formatting
 * (enabled by default: trimSpaces, collapseNewlines, autoFixMarkdown).
 */
export function applyTextFormattingRules(
  rawText = '',
  {
    trimSpaces = true,
    collapseNewlines = true,
    autoFixMarkdown = true,
    trimIncompleteSentences = false,
  } = {},
) {
  let out = String(rawText || '').replace(/\r\n?/g, '\n');
  if (!out) return '';

  if (trimSpaces) {
    out = out
      .split('\n')
      .map((line) => line.replace(/[ \t]+$/g, ''))
      .join('\n')
      .trim();
  }

  if (collapseNewlines) {
    out = out.replace(/\n{3,}/g, '\n\n');
  }

  if (autoFixMarkdown) {
    const fenceMatches = out.match(/```/g);
    if (fenceMatches && fenceMatches.length % 2 === 1) {
      out = `${out.trimEnd()}\n\`\`\``;
    }

    const protectedSplit = out.split(
      /(```[\s\S]*?```|`[^`\n]+`|<(?:think|thinking|reasoning|thinking_block|recap|style|script)\b[\s\S]*?<\/(?:think|thinking|reasoning|thinking_block|recap|style|script)>)/gi,
    );
    out = protectedSplit
      .map((chunk, idx) => {
        if (idx % 2 === 1) return chunk;
        const paraSplit = chunk.split(/(\n{2,})/);
        return paraSplit
          .map((part, pIdx) => {
            if (pIdx % 2 === 1) return part;
            const nextPara = pIdx + 2 < paraSplit.length ? paraSplit[pIdx + 2] : '';
            const continuesSpeech = Boolean(nextPara) && startsWithDialogueOpenQuote(nextPara);
            return repairParagraphUnclosedTokens(part, continuesSpeech);
          })
          .join('');
      })
      .join('');
  }

  if (trimIncompleteSentences && out.length > 40) {
    const lastEnd = Math.max(
      out.lastIndexOf('.'),
      out.lastIndexOf('!'),
      out.lastIndexOf('?'),
      out.lastIndexOf('…'),
      out.lastIndexOf('"'),
      out.lastIndexOf('”'),
      out.lastIndexOf('»'),
      out.lastIndexOf('*'),
      out.lastIndexOf('>'),
    );
    if (lastEnd > Math.floor(out.length * 0.45)) {
      out = out.slice(0, lastEnd + 1).trimEnd();
    }
  }

  return out;
}
