/**
 * Pure helper functions for NexusTavern's LiveMD editor:
 * - Escapes & highlights Markdown + RP macros (`{{char}}`, `<tag>`, `<img src="...">`, `"quotes"`, headings, lists, HR, code fences)
 * - Reads/restores character selection offsets inside `.bb-md-rich-editor`
 */

import {
  startsWithDialogueOpenQuote,
  hasUnclosedDialogueQuote,
  parseInlineTree,
} from '@core/messages/inlineTokenizer.js';
import { DEFAULT_IMG_PLACEHOLDER } from './markdownEditTransforms.js';

export {
  DEFAULT_IMG_PLACEHOLDER,
  toggleInlineWrap,
  toggleLinePrefix,
  insertCodeBlock,
  insertHorizontalRule,
  insertImageTag,
  applySmartEnter,
  applyTabIndent,
  detectActiveHeadingLevel,
} from './markdownEditTransforms.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function isSafeImagePreviewSrc(rawSrc) {
  const src = String(rawSrc ?? '').trim();
  if (!src || src === DEFAULT_IMG_PLACEHOLDER) return false;
  if (/^(javascript|vbscript|data:text\/html):/i.test(src)) return false;
  return true;
}

function escapeAttr(str) {
  return escapeHtml(str).replace(/"/g, '&quot;');
}

const LIVE_MD_NODE_CLASS_MAP = {
  quote: 'bb-md-syn-quote',
  apostrophe: 'bb-md-syn-apostrophe',
  bold: 'bb-md-syn-bold',
  thought: 'bb-md-syn-italic',
  'bold-thought': 'bb-md-syn-bold bb-md-syn-italic',
  underline: 'bb-md-syn-underline',
  strike: 'bb-md-syn-strike',
};

const LINE_SPLIT_SENTINEL = '\u0000NL\u0000';

function stashAtomicInlineConstructs(rawBlockText) {
  const tokens = [];
  const stash = (kindChar, html) => {
    const key = `\u0000${kindChar}${tokens.length}\u0000`;
    tokens.push(html);
    return key;
  };

  let out = String(rawBlockText ?? '');

  out = out.replace(/(`+)([^`\n]+?)\1/g, (_m, ticks, body) =>
    stash(
      'C',
      `<span class="bb-md-syn-code"><span class="bb-md-syn-marker">${ticks}</span>${escapeHtml(body)}<span class="bb-md-syn-marker">${ticks}</span></span>`,
    ),
  );

  out = out.replace(/(\{\{)([^{}\n]+?)(\}\})/g, (_m, open, body, close) =>
    stash(
      'M',
      `<span class="bb-md-syn-macro"><span class="bb-md-syn-marker">${open}</span>${escapeHtml(body)}<span class="bb-md-syn-marker">${close}</span></span>`,
    ),
  );

  out = out.replace(
    /(<\/?)([a-zA-Z0-9_:-]+)((?:\s+[^<>\n]*?)?\/?>)/g,
    (_m, open, name, rest) => {
      const isClosing = open === '</';
      const escOpen = escapeHtml(open);
      const escName = escapeHtml(name);
      const escRest = escapeHtml(rest);
      if (!isClosing && name.toLowerCase() === 'img') {
        const srcMatch = rest.match(/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i);
        const rawSrc = srcMatch ? (srcMatch[1] ?? srcMatch[2] ?? srcMatch[3] ?? '').trim() : '';
        const previewHtml = isSafeImagePreviewSrc(rawSrc)
          ? `<span class="bb-md-img-preview-box" contenteditable="false" data-bb-md-ignore="true"><img class="bb-md-img-preview" src="${escapeAttr(rawSrc)}" alt="" loading="lazy" decoding="async" /></span>`
          : '';
        return stash(
          'X',
          `<span class="bb-md-img-widget"><span class="bb-md-syn-xml"><span class="bb-md-syn-marker">${escOpen}</span>${escName}<span class="bb-md-syn-marker">${escRest}</span></span>${previewHtml}</span>`,
        );
      }
      return stash(
        'X',
        `<span class="bb-md-syn-xml"><span class="bb-md-syn-marker">${escOpen}</span>${escName}<span class="bb-md-syn-marker">${escRest}</span></span>`,
      );
    },
  );

  out = out.replace(
    /(!\[)([^\]\n]*)(\]\()([^)\s\n]+)(\))/g,
    (_m, bangOpen, alt, mid, rawSrc, closeParen) => {
      const cleanSrc = rawSrc.trim();
      const previewHtml = isSafeImagePreviewSrc(cleanSrc)
        ? `<span class="bb-md-img-preview-box" contenteditable="false" data-bb-md-ignore="true"><img class="bb-md-img-preview" src="${escapeAttr(cleanSrc)}" alt="" loading="lazy" decoding="async" /></span>`
        : '';
      return stash(
        'I',
        `<span class="bb-md-img-widget"><span class="bb-md-syn-xml"><span class="bb-md-syn-marker">${escapeHtml(bangOpen)}</span>${escapeHtml(alt)}<span class="bb-md-syn-marker">${escapeHtml(mid)}</span>${escapeHtml(rawSrc)}<span class="bb-md-syn-marker">${escapeHtml(closeParen)}</span></span>${previewHtml}</span>`,
      );
    },
  );

  return { workText: out, tokens };
}

function unstashAtomicConstructs(html, tokens) {
  if (!tokens.length || !html.includes('\u0000')) return html;
  let out = html;
  let prev;
  do {
    prev = out;
    out = out.replace(/\u0000[CMXI](\d+)\u0000/g, (_, idx) => tokens[Number(idx)] || '');
  } while (out !== prev && out.includes('\u0000'));
  return out;
}

function renderLiveMdNodesWithLineSplits(nodes, activeClasses = []) {
  let out = '';

  const emitTextWithNewlines = (rawStr) => {
    if (!rawStr) return;
    if (!rawStr.includes('\n')) {
      out += escapeHtml(rawStr);
      return;
    }
    const parts = rawStr.split('\n');
    const closeActive = '</span>'.repeat(activeClasses.length);
    const reopenActive = activeClasses.map((cls) => `<span class="${cls}">`).join('');
    for (let p = 0; p < parts.length; p += 1) {
      if (p > 0) {
        out += `${closeActive}${LINE_SPLIT_SENTINEL}${reopenActive}`;
      }
      if (parts[p]) {
        out += escapeHtml(parts[p]);
      }
    }
  };

  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i];
    if (node.type === 'text') {
      emitTextWithNewlines(node.raw);
      continue;
    }
    if (node.type === 'code') {
      out += `<span class="bb-md-syn-code"><span class="bb-md-syn-marker">${escapeHtml(node.openRaw)}</span>${escapeHtml(node.innerRaw)}<span class="bb-md-syn-marker">${escapeHtml(node.closeRaw)}</span></span>`;
      continue;
    }

    const synClass = LIVE_MD_NODE_CLASS_MAP[node.type];
    if (!synClass) {
      emitTextWithNewlines(node.raw || '');
      continue;
    }

    out += `<span class="${synClass}">`;
    activeClasses.push(synClass);
    if (node.openRaw) {
      out += `<span class="bb-md-syn-marker">${escapeHtml(node.openRaw)}</span>`;
    }
    out += renderLiveMdNodesWithLineSplits(node.children || [], activeClasses);
    if (node.closeRaw) {
      out += `<span class="bb-md-syn-marker">${escapeHtml(node.closeRaw)}</span>`;
    }
    activeClasses.pop();
    out += '</span>';
  }

  return out;
}

function highlightMultilineBlock(rawLines, { allowTrailingOpenQuote = false } = {}) {
  if (!Array.isArray(rawLines) || rawLines.length === 0) return [];
  const joinedRaw = rawLines.join('\n');
  const { workText, tokens } = stashAtomicInlineConstructs(joinedRaw);
  const tree = parseInlineTree(workText, {
    allowOpenTail: false,
    allowTrailingOpenQuote: Boolean(allowTrailingOpenQuote),
    enableExtendedMarkdown: true,
  });
  const rendered = renderLiveMdNodesWithLineSplits(tree, []);
  const restored = unstashAtomicConstructs(rendered, tokens);
  return restored.split(LINE_SPLIT_SENTINEL);
}

function highlightSingleRawSegment(rawSegment) {
  if (!rawSegment) return '';
  return highlightMultilineBlock([rawSegment])[0] ?? '';
}

function isPlainProseLine(rawLine) {
  if (!rawLine) return false;
  if (/^(\s*)(`{3,})(.*)$/.test(rawLine)) return false;
  if (/^\s*(?:[-]{3,}|[*]{3,}|[_]{3,})\s*$/.test(rawLine)) return false;
  if (/^(\s*)(#{1,6})(\s+)(.*)$/.test(rawLine)) return false;
  if (/^(\s*)(>\s?)(.*)$/.test(rawLine)) return false;
  if (/^(\s*)([-*+]|\d+\.)(\s+)(.*)$/.test(rawLine)) return false;
  return true;
}

function findNextParagraphFirstLine(lines, afterIdx) {
  let k = afterIdx;
  while (k < lines.length && !lines[k]) {
    k += 1;
  }
  if (k < lines.length && isPlainProseLine(lines[k])) {
    return lines[k];
  }
  return '';
}

export function renderLiveMarkdownHtml(rawText) {
  const normalized = String(rawText ?? '').replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const htmlLines = [];
  let inCodeFence = false;
  let i = 0;

  while (i < lines.length) {
    const rawLine = lines[i];

    if (!rawLine) {
      htmlLines.push('<div class="bb-md-line bb-md-empty-line"><br></div>');
      i += 1;
      continue;
    }

    const fenceMatch = rawLine.match(/^(\s*)(`{3,})(.*)$/);
    if (fenceMatch) {
      inCodeFence = !inCodeFence;
      const [, indent, ticks, info] = fenceMatch;
      htmlLines.push(
        `<div class="bb-md-line bb-md-codeblock-line">${escapeHtml(indent)}<span class="bb-md-syn-marker">${escapeHtml(ticks)}</span><span class="bb-md-syn-code-lang">${escapeHtml(info)}</span></div>`,
      );
      i += 1;
      continue;
    }

    if (inCodeFence) {
      htmlLines.push(`<div class="bb-md-line bb-md-codeblock-line">${escapeHtml(rawLine)}</div>`);
      i += 1;
      continue;
    }

    if (/^\s*(?:[-]{3,}|[*]{3,}|[_]{3,})\s*$/.test(rawLine)) {
      htmlLines.push(
        `<div class="bb-md-line bb-md-hr-line"><span class="bb-md-syn-marker">${escapeHtml(rawLine)}</span></div>`,
      );
      i += 1;
      continue;
    }

    const headingMatch = rawLine.match(/^(\s*)(#{1,6})(\s+)(.*)$/);
    if (headingMatch) {
      const [, indent, hashes, space, rest] = headingMatch;
      const level = Math.min(hashes.length, 6);
      htmlLines.push(
        `<div class="bb-md-line bb-md-h-line bb-md-h${level}">${escapeHtml(indent)}<span class="bb-md-syn-marker">${escapeHtml(hashes)}${escapeHtml(space)}</span><span class="bb-md-syn-heading">${highlightSingleRawSegment(rest)}</span></div>`,
      );
      i += 1;
      continue;
    }

    const quoteMatch = rawLine.match(/^(\s*)(>\s?)(.*)$/);
    if (quoteMatch) {
      const quoteGroup = [];
      while (i < lines.length) {
        const qm = lines[i].match(/^(\s*)(>\s?)(.*)$/);
        if (!qm) break;
        quoteGroup.push({ indent: qm[1], marker: qm[2], rest: qm[3] });
        i += 1;
      }
      const highlightedRests = highlightMultilineBlock(quoteGroup.map((q) => q.rest));
      for (let qIdx = 0; qIdx < quoteGroup.length; qIdx += 1) {
        const q = quoteGroup[qIdx];
        htmlLines.push(
          `<div class="bb-md-line bb-md-quote-line">${escapeHtml(q.indent)}<span class="bb-md-syn-marker">${escapeHtml(q.marker)}</span>${highlightedRests[qIdx] ?? ''}</div>`,
        );
      }
      continue;
    }

    const ulMatch = rawLine.match(/^(\s*)([-*+])(\s+)(.*)$/);
    if (ulMatch) {
      const [, indent, bullet, space, rest] = ulMatch;
      htmlLines.push(
        `<div class="bb-md-line bb-md-list-line bb-md-ul-line">${escapeHtml(indent)}<span class="bb-md-syn-marker bb-md-list-marker">${escapeHtml(bullet)}${escapeHtml(space)}</span>${highlightSingleRawSegment(rest)}</div>`,
      );
      i += 1;
      continue;
    }

    const olMatch = rawLine.match(/^(\s*)(\d+\.)(\s+)(.*)$/);
    if (olMatch) {
      const [, indent, num, space, rest] = olMatch;
      htmlLines.push(
        `<div class="bb-md-line bb-md-list-line bb-md-ol-line">${escapeHtml(indent)}<span class="bb-md-syn-marker bb-md-list-marker">${escapeHtml(num)}${escapeHtml(space)}</span>${highlightSingleRawSegment(rest)}</div>`,
      );
      i += 1;
      continue;
    }

    const paraLines = [];
    while (i < lines.length && isPlainProseLine(lines[i])) {
      paraLines.push(lines[i]);
      i += 1;
    }

    const nextParaFirstLine = findNextParagraphFirstLine(lines, i);
    const joinedPara = paraLines.join('\n');
    const continuesSpeech =
      Boolean(nextParaFirstLine) &&
      startsWithDialogueOpenQuote(nextParaFirstLine) &&
      hasUnclosedDialogueQuote(joinedPara);

    const highlightedParaLines = highlightMultilineBlock(paraLines, {
      allowTrailingOpenQuote: continuesSpeech,
    });
    for (let pIdx = 0; pIdx < paraLines.length; pIdx += 1) {
      htmlLines.push(`<div class="bb-md-line">${highlightedParaLines[pIdx] ?? ''}</div>`);
    }
  }

  return htmlLines.join('');
}

export function extractRichPlainText(richEl) {
  if (!richEl) return '';
  const lineEls = Array.from(richEl.children).filter(
    (el) => el.nodeType === 1 && (el.tagName === 'DIV' || el.tagName === 'P'),
  );
  if (lineEls.length > 0) {
    return lineEls
      .map((el) => (el.textContent || '').replace(/\r/g, '').replace(/\u00a0/g, ' '))
      .join('\n');
  }
  return (richEl.innerText || richEl.textContent || '')
    .replace(/\r\n/g, '\n')
    .replace(/\u00a0/g, ' ');
}

export function getRichSelectionOffsets(richEl) {
  const sel = window.getSelection?.();
  if (!richEl || !sel || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  if (!richEl.contains(range.startContainer) || !richEl.contains(range.endContainer)) {
    return null;
  }

  const lines = Array.from(richEl.querySelectorAll(':scope > .bb-md-line'));
  const compute = (container, offset) => {
    if (lines.length === 0) {
      const pre = range.cloneRange();
      pre.selectNodeContents(richEl);
      pre.setEnd(container, offset);
      return pre.toString().length;
    }
    if (container === richEl) {
      let total = 0;
      const limit = Math.min(offset, lines.length);
      for (let i = 0; i < limit; i += 1) {
        total += (lines[i].textContent || '').length;
        if (i < lines.length - 1) {
          total += 1;
        }
      }
      return Math.max(0, total);
    }
    let total = 0;
    for (let i = 0; i < lines.length; i += 1) {
      const lineEl = lines[i];
      const lineLen = (lineEl.textContent || '').length;
      if (lineEl === container || lineEl.contains(container)) {
        const sub = document.createRange();
        sub.selectNodeContents(lineEl);
        sub.setEnd(container, offset);
        return total + Math.min(lineLen, sub.toString().length);
      }
      total += lineLen + 1;
    }
    return total;
  };

  const start = compute(range.startContainer, range.startOffset);
  const end = compute(range.endContainer, range.endOffset);
  return { start: Math.min(start, end), end: Math.max(start, end) };
}

export function setRichSelectionOffsets(richEl, startOffset, endOffset = startOffset) {
  const sel = window.getSelection?.();
  if (!richEl || !sel) return;
  const lines = Array.from(richEl.querySelectorAll(':scope > .bb-md-line'));
  if (lines.length === 0) return;

  const resolvePoint = (target) => {
    let rem = Math.max(0, target);
    for (let i = 0; i < lines.length; i += 1) {
      const lineEl = lines[i];
      const len = (lineEl.textContent || '').length;
      if (rem <= len || i === lines.length - 1) {
        const clamped = Math.min(rem, len);
        if (clamped === 0 && len === 0) return { node: lineEl, offset: 0 };
        const walker = document.createTreeWalker(lineEl, NodeFilter.SHOW_TEXT);
        let cur = walker.nextNode();
        let left = clamped;
        let last = null;
        while (cur) {
          const tLen = cur.nodeValue.length;
          if (left <= tLen) return { node: cur, offset: left };
          left -= tLen;
          last = cur;
          cur = walker.nextNode();
        }
        if (last) return { node: last, offset: last.nodeValue.length };
        return { node: lineEl, offset: 0 };
      }
      rem -= len + 1;
    }
    return { node: lines[0], offset: 0 };
  };

  try {
    const a = resolvePoint(startOffset);
    const b = endOffset === startOffset ? a : resolvePoint(endOffset);
    const range = document.createRange();
    range.setStart(a.node, a.offset);
    range.setEnd(b.node, b.offset);
    sel.removeAllRanges();
    sel.addRange(range);
  } catch {
    // ignore transient DOM selection mismatches
  }
}

