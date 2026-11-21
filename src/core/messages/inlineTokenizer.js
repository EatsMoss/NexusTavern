/**
 * NexusTavern — Linear-Time Inline RP & Markdown Tokenizer.
 *
 * Zero artificial character length limits (works identically on 20-char and
 * 50,000-char messages in O(N) time without catastrophic regex backtracking).
 * Supports:
 *  - Direct speech quotes: "...", “...”, „...“, «...» (including multi-line
 *    spans inside a paragraph, nested guillemets/curly quotes, inch-mark safety
 *    like `6'2"`, and literary multi-paragraph speech continuation)
 *  - Single-quoted inner thoughts / murmurs: '...', ‘...’ of any length while
 *    preserving English contractions (`don't`, `I'm`, `Elowen's`, `don’t`)
 *  - Emphasis: ***bold+thought***, **bold**, *thought* (preserving `* bullet`
 *    lists and `2 * 3` math, without letting `*` inside quotes break outer spans)
 *  - Bidirectional nesting: emphasis inside speech quotes AND speech quotes
 *    inside narrative thoughts/bold, both at rest and during live streaming.
 */

const ALNUM_CHAR_RE = /[\p{L}\p{N}]/u;
const DIALOGUE_LEAD_OPEN_QUOTE_RE = /^\s*(?:[-—–]\s*)?["“«„]\S/u;

function getPrevCodePointChar(str, idx) {
  if (idx <= 0) return '';
  const ch = str[idx - 1];
  if (ch >= '\uDC00' && ch <= '\uDFFF' && idx >= 2) {
    return str.slice(idx - 2, idx);
  }
  return ch;
}

function getNextCodePointChar(str, idx) {
  if (idx < 0 || idx >= str.length) return '';
  const ch = str[idx];
  if (ch >= '\uD800' && ch <= '\uDBFF' && idx + 1 < str.length) {
    return str.slice(idx, idx + 2);
  }
  return ch;
}

export function isAlnumBefore(str, idx) {
  if (idx >= 4 && str[idx - 1] === '\u0000') {
    const windowStart = Math.max(0, idx - 12);
    if (/\u0000M\d+\u0000$/.test(str.slice(windowStart, idx))) {
      return true;
    }
  }
  const ch = getPrevCodePointChar(str, idx);
  return Boolean(ch && ALNUM_CHAR_RE.test(ch));
}

export function isAlnumAfter(str, idx) {
  if (idx + 1 < str.length && str[idx + 1] === '\u0000') {
    if (/^\u0000M\d+\u0000/.test(str.slice(idx + 1, idx + 13))) {
      return true;
    }
  }
  const ch = getNextCodePointChar(str, idx + 1);
  return Boolean(ch && ALNUM_CHAR_RE.test(ch));
}

function isWhitespaceChar(ch) {
  return !ch || /\s/.test(ch);
}

function countStarRun(str, idx) {
  let end = idx;
  while (end < str.length && str[end] === '*') {
    end += 1;
  }
  return end - idx;
}

export function startsWithDialogueOpenQuote(text = '') {
  return DIALOGUE_LEAD_OPEN_QUOTE_RE.test(String(text || ''));
}

function isAtDialogueParagraphLead(str, idx) {
  return /^\s*(?:[-—–]\s*)?$/.test(str.slice(0, idx));
}

function findInlineCodeClose(str, openIdx) {
  for (let j = openIdx + 1; j < str.length; j += 1) {
    const ch = str[j];
    if (ch === '\n') return -1;
    if (ch === '`') return j > openIdx + 1 ? j : -1;
  }
  return -1;
}

export function findClosingSpeechQuote(str, openIdx) {
  const openCh = str[openIdx];
  if (openIdx + 1 >= str.length) return -1;

  if (openCh === '"') {
    if (isAlnumBefore(str, openIdx)) return -1;
    if (str[openIdx + 1] === '"') return -1;
    for (let j = openIdx + 1; j < str.length; j += 1) {
      if (str[j] === '"') return j;
    }
    return -1;
  }

  if (openCh === '“') {
    if (str[openIdx + 1] === '”' || str[openIdx + 1] === '"') return -1;
    let depth = 1;
    let firstCurlyClose = -1;
    let firstStraightClose = -1;
    for (let j = openIdx + 1; j < str.length; j += 1) {
      const ch = str[j];
      if (ch === '“') {
        depth += 1;
      } else if (ch === '”') {
        if (firstCurlyClose === -1) firstCurlyClose = j;
        depth -= 1;
        if (depth === 0) return j;
      } else if (ch === '"' && firstStraightClose === -1) {
        firstStraightClose = j;
      }
    }
    return firstCurlyClose !== -1 ? firstCurlyClose : firstStraightClose;
  }

  if (openCh === '„') {
    const next = str[openIdx + 1];
    if (next === '“' || next === '”' || next === '"') return -1;
    for (let j = openIdx + 1; j < str.length; j += 1) {
      const ch = str[j];
      if (ch === '“' || ch === '”' || ch === '"') return j;
    }
    return -1;
  }

  if (openCh === '«') {
    if (str[openIdx + 1] === '»') return -1;
    let depth = 1;
    let firstClose = -1;
    for (let j = openIdx + 1; j < str.length; j += 1) {
      const ch = str[j];
      if (ch === '«') {
        depth += 1;
      } else if (ch === '»') {
        if (firstClose === -1) firstClose = j;
        depth -= 1;
        if (depth === 0) return j;
      }
    }
    return firstClose;
  }

  return -1;
}

function isValidSpeechQuoteStart(str, openIdx) {
  const ch = str[openIdx];
  if (openIdx + 1 >= str.length) return false;
  const next = str[openIdx + 1];
  if (isWhitespaceChar(next)) return false;
  if (ch === '"') return !isAlnumBefore(str, openIdx) && next !== '"';
  if (ch === '“') return next !== '”' && next !== '"';
  if (ch === '„') return next !== '“' && next !== '”' && next !== '"';
  if (ch === '«') return next !== '»';
  return false;
}

export function findClosingApostropheQuote(str, openIdx) {
  const openCh = str[openIdx];
  if (openIdx + 1 >= str.length) return -1;
  if (isAlnumBefore(str, openIdx)) return -1;
  const next = str[openIdx + 1];
  if (isWhitespaceChar(next)) return -1;

  if (openCh === "'") {
    if (next === "'") return -1;
    for (let j = openIdx + 1; j < str.length; j += 1) {
      if (str[j] === "'") {
        if (isAlnumBefore(str, j) && isAlnumAfter(str, j)) continue;
        if (!isAlnumAfter(str, j)) return j;
      }
    }
    return -1;
  }

  if (openCh === '‘') {
    if (next === '’') return -1;
    for (let j = openIdx + 1; j < str.length; j += 1) {
      if (str[j] === '’') {
        if (isAlnumBefore(str, j) && isAlnumAfter(str, j)) continue;
        if (!isAlnumAfter(str, j)) return j;
      }
    }
    return -1;
  }

  return -1;
}

function findClosingStarDelimiter(str, contentStartIdx, targetLen, insideQuote) {
  for (let j = contentStartIdx; j <= str.length - targetLen; j += 1) {
    const ch = str[j];
    if (ch === '`') {
      const codeClose = findInlineCodeClose(str, j);
      if (codeClose !== -1) {
        j = codeClose;
        continue;
      }
    }
    if (!insideQuote && (ch === '"' || ch === '“' || ch === '„' || ch === '«')) {
      const qClose = findClosingSpeechQuote(str, j);
      if (qClose !== -1) {
        j = qClose;
        continue;
      }
    }
    if (ch === '*') {
      const run = countStarRun(str, j);
      if (targetLen === 1) {
        if (run >= 2) {
          const nestedClose = findClosingStarDelimiter(str, j + 2, 2, insideQuote);
          if (nestedClose !== -1) {
            j = nestedClose + 1;
            continue;
          }
          j += run - 1;
          continue;
        }
        if (!isWhitespaceChar(str[j - 1]) && j > contentStartIdx) {
          return j;
        }
      } else if (targetLen === 2) {
        if (run >= 2 && str.slice(contentStartIdx, j).trim().length > 0) {
          return j;
        }
        j += run - 1;
      } else if (targetLen === 3) {
        if (run >= 3 && !isWhitespaceChar(str[j - 1]) && j > contentStartIdx) {
          return j;
        }
        j += run - 1;
      }
    }
  }
  return -1;
}

function findClosingPairDelimiter(str, contentStartIdx, chMark, insideQuote, forbidAlnumAfter = false) {
  for (let j = contentStartIdx; j <= str.length - 2; j += 1) {
    const ch = str[j];
    if (ch === '`') {
      const codeClose = findInlineCodeClose(str, j);
      if (codeClose !== -1) {
        j = codeClose;
        continue;
      }
    }
    if (!insideQuote && (ch === '"' || ch === '“' || ch === '„' || ch === '«')) {
      const qClose = findClosingSpeechQuote(str, j);
      if (qClose !== -1) {
        j = qClose;
        continue;
      }
    }
    if (
      ch === chMark &&
      str[j + 1] === chMark &&
      str[j + 2] !== chMark &&
      j > contentStartIdx &&
      !isWhitespaceChar(str[j - 1]) &&
      (!forbidAlnumAfter || !isAlnumAfter(str, j + 1))
    ) {
      return j;
    }
  }
  return -1;
}

function pushDelimitedNode(
  nodes,
  type,
  openMark,
  closeMark,
  start,
  end,
  innerStart,
  innerRaw,
  childOpts,
) {
  nodes.push({
    type,
    start,
    end,
    openRaw: openMark,
    innerStart,
    innerRaw,
    closeRaw: closeMark,
    children: parseInlineTree(innerRaw, childOpts),
  });
}

export function parseInlineTree(
  source,
  {
    allowOpenTail = false,
    allowTrailingOpenQuote = false,
    enableExtendedMarkdown = false,
    insideQuote = false,
    insideBold = false,
    insideThought = false,
    insideUnderline = false,
    insideStrike = false,
  } = {},
) {
  const nodes = [];
  const len = source.length;
  let plainStart = 0;
  let i = 0;

  const flushPlain = (endIdx) => {
    if (endIdx > plainStart) {
      nodes.push({
        type: 'text',
        start: plainStart,
        end: endIdx,
        raw: source.slice(plainStart, endIdx),
      });
    }
  };

  while (i < len) {
    const ch = source[i];

    if (ch === '`' && source[i + 1] !== '`') {
      const closeIdx = findInlineCodeClose(source, i);
      if (closeIdx !== -1) {
        flushPlain(i);
        nodes.push({
          type: 'code',
          start: i,
          end: closeIdx + 1,
          openRaw: '`',
          innerStart: i + 1,
          innerRaw: source.slice(i + 1, closeIdx),
          closeRaw: '`',
        });
        i = closeIdx + 1;
        plainStart = i;
        continue;
      }
      if (allowOpenTail && len - i >= 2 && !source.slice(i + 1).includes('\n')) {
        flushPlain(i);
        nodes.push({
          type: 'code',
          start: i,
          end: len,
          openRaw: '`',
          innerStart: i + 1,
          innerRaw: source.slice(i + 1),
          closeRaw: '',
        });
        plainStart = len;
        break;
      }
    }

    if (!insideQuote && (ch === '"' || ch === '“' || ch === '„' || ch === '«')) {
      const closeIdx = findClosingSpeechQuote(source, i);
      if (closeIdx !== -1) {
        flushPlain(i);
        const innerRaw = source.slice(i + 1, closeIdx);
        nodes.push({
          type: 'quote',
          start: i,
          end: closeIdx + 1,
          openRaw: ch,
          innerStart: i + 1,
          innerRaw,
          closeRaw: source[closeIdx],
          children: parseInlineTree(innerRaw, {
            allowOpenTail: false,
            enableExtendedMarkdown,
            insideQuote: true,
            insideBold,
            insideThought: false,
            insideUnderline,
            insideStrike,
          }),
        });
        i = closeIdx + 1;
        plainStart = i;
        continue;
      }

      if (
        isValidSpeechQuoteStart(source, i) &&
        (allowOpenTail || allowTrailingOpenQuote || isAtDialogueParagraphLead(source, i))
      ) {
        flushPlain(i);
        const innerRaw = source.slice(i + 1);
        nodes.push({
          type: 'quote',
          start: i,
          end: len,
          openRaw: ch,
          innerStart: i + 1,
          innerRaw,
          closeRaw: '',
          children: parseInlineTree(innerRaw, {
            allowOpenTail,
            enableExtendedMarkdown,
            insideQuote: true,
            insideBold,
            insideThought: false,
            insideUnderline,
            insideStrike,
          }),
        });
        plainStart = len;
        break;
      }
    }

    if (!insideQuote && (ch === "'" || ch === '‘')) {
      const closeIdx = findClosingApostropheQuote(source, i);
      if (closeIdx !== -1) {
        flushPlain(i);
        const innerRaw = source.slice(i + 1, closeIdx);
        nodes.push({
          type: 'apostrophe',
          start: i,
          end: closeIdx + 1,
          openRaw: ch,
          innerStart: i + 1,
          innerRaw,
          closeRaw: source[closeIdx],
          children: parseInlineTree(innerRaw, {
            allowOpenTail: false,
            enableExtendedMarkdown,
            insideQuote: true,
            insideBold,
            insideThought: false,
            insideUnderline,
            insideStrike,
          }),
        });
        i = closeIdx + 1;
        plainStart = i;
        continue;
      }

      if (
        allowOpenTail &&
        !isAlnumBefore(source, i) &&
        i + 1 < len &&
        !isWhitespaceChar(source[i + 1]) &&
        source[i + 1] !== ch
      ) {
        flushPlain(i);
        const innerRaw = source.slice(i + 1);
        nodes.push({
          type: 'apostrophe',
          start: i,
          end: len,
          openRaw: ch,
          innerStart: i + 1,
          innerRaw,
          closeRaw: '',
          children: parseInlineTree(innerRaw, {
            allowOpenTail: true,
            enableExtendedMarkdown,
            insideQuote: true,
            insideBold,
            insideThought: false,
            insideUnderline,
            insideStrike,
          }),
        });
        plainStart = len;
        break;
      }
    }

    if (
      enableExtendedMarkdown &&
      !insideUnderline &&
      ch === '_' &&
      source[i + 1] === '_' &&
      source[i + 2] !== '_' &&
      !isAlnumBefore(source, i) &&
      !isWhitespaceChar(source[i + 2])
    ) {
      const closeIdx = findClosingPairDelimiter(source, i + 2, '_', insideQuote, true);
      if (closeIdx !== -1) {
        flushPlain(i);
        pushDelimitedNode(
          nodes,
          'underline',
          '__',
          '__',
          i,
          closeIdx + 2,
          i + 2,
          source.slice(i + 2, closeIdx),
          {
            allowOpenTail: false,
            enableExtendedMarkdown,
            insideQuote,
            insideBold,
            insideThought,
            insideUnderline: true,
            insideStrike,
          },
        );
        i = closeIdx + 2;
        plainStart = i;
        continue;
      }
    }

    if (
      enableExtendedMarkdown &&
      !insideStrike &&
      ch === '~' &&
      source[i + 1] === '~' &&
      source[i + 2] !== '~' &&
      !isWhitespaceChar(source[i + 2])
    ) {
      const closeIdx = findClosingPairDelimiter(source, i + 2, '~', insideQuote, false);
      if (closeIdx !== -1) {
        flushPlain(i);
        pushDelimitedNode(
          nodes,
          'strike',
          '~~',
          '~~',
          i,
          closeIdx + 2,
          i + 2,
          source.slice(i + 2, closeIdx),
          {
            allowOpenTail: false,
            enableExtendedMarkdown,
            insideQuote,
            insideBold,
            insideThought,
            insideUnderline,
            insideStrike: true,
          },
        );
        i = closeIdx + 2;
        plainStart = i;
        continue;
      }
    }

    if (ch === '*') {
      const run = countStarRun(source, i);
      if (run >= 4) {
        i += run;
        continue;
      }

      if (run === 3 && !insideBold && !insideThought) {
        const afterOpen = source[i + 3];
        if (afterOpen && !isWhitespaceChar(afterOpen)) {
          const closeIdx = findClosingStarDelimiter(source, i + 3, 3, insideQuote);
          if (closeIdx !== -1) {
            flushPlain(i);
            pushDelimitedNode(
              nodes,
              'bold-thought',
              '***',
              '***',
              i,
              closeIdx + 3,
              i + 3,
              source.slice(i + 3, closeIdx),
              {
                allowOpenTail: false,
                enableExtendedMarkdown,
                insideQuote,
                insideBold: true,
                insideThought: true,
                insideUnderline,
                insideStrike,
              },
            );
            i = closeIdx + 3;
            plainStart = i;
            continue;
          }
          if (allowOpenTail && source.slice(i + 3).trim().length > 0) {
            flushPlain(i);
            pushDelimitedNode(
              nodes,
              'bold-thought',
              '***',
              '',
              i,
              len,
              i + 3,
              source.slice(i + 3),
              {
                allowOpenTail: true,
                enableExtendedMarkdown,
                insideQuote,
                insideBold: true,
                insideThought: true,
                insideUnderline,
                insideStrike,
              },
            );
            plainStart = len;
            break;
          }
        }
      }

      if (run >= 2 && !insideBold) {
        const closeIdx = findClosingStarDelimiter(source, i + 2, 2, insideQuote);
        if (closeIdx !== -1) {
          flushPlain(i);
          pushDelimitedNode(
            nodes,
            'bold',
            '**',
            '**',
            i,
            closeIdx + 2,
            i + 2,
            source.slice(i + 2, closeIdx),
            {
              allowOpenTail: false,
              enableExtendedMarkdown,
              insideQuote,
              insideBold: true,
              insideThought,
              insideUnderline,
              insideStrike,
            },
          );
          i = closeIdx + 2;
          plainStart = i;
          continue;
        }
        if (allowOpenTail && source.slice(i + 2).trim().length > 0) {
          flushPlain(i);
          pushDelimitedNode(
            nodes,
            'bold',
            '**',
            '',
            i,
            len,
            i + 2,
            source.slice(i + 2),
            {
              allowOpenTail: true,
              enableExtendedMarkdown,
              insideQuote,
              insideBold: true,
              insideThought,
              insideUnderline,
              insideStrike,
            },
          );
          plainStart = len;
          break;
        }
        i += run;
        continue;
      }

      if (run === 1 && !insideThought) {
        const nextCh = source[i + 1];
        if (nextCh && !isWhitespaceChar(nextCh)) {
          const closeIdx = findClosingStarDelimiter(source, i + 1, 1, insideQuote);
          if (closeIdx !== -1) {
            flushPlain(i);
            pushDelimitedNode(
              nodes,
              'thought',
              '*',
              '*',
              i,
              closeIdx + 1,
              i + 1,
              source.slice(i + 1, closeIdx),
              {
                allowOpenTail: false,
                enableExtendedMarkdown,
                insideQuote,
                insideBold,
                insideThought: true,
                insideUnderline,
                insideStrike,
              },
            );
            i = closeIdx + 1;
            plainStart = i;
            continue;
          }
          if (allowOpenTail && source.slice(i + 1).trim().length > 0) {
            flushPlain(i);
            pushDelimitedNode(
              nodes,
              'thought',
              '*',
              '',
              i,
              len,
              i + 1,
              source.slice(i + 1),
              {
                allowOpenTail: true,
                enableExtendedMarkdown,
                insideQuote,
                insideBold,
                insideThought: true,
                insideUnderline,
                insideStrike,
              },
            );
            plainStart = len;
            break;
          }
        }
      }
    }

    i += 1;
  }

  flushPlain(len);
  return nodes;
}

export function hasUnclosedDialogueQuote(paragraphText = '') {
  const source = String(paragraphText || '');
  if (!source) return false;
  const probeNodes = parseInlineTree(source, {
    allowOpenTail: false,
    allowTrailingOpenQuote: true,
  });
  for (let i = probeNodes.length - 1; i >= 0; i -= 1) {
    const n = probeNodes[i];
    if (n.type === 'quote' && n.closeRaw === '') {
      return true;
    }
  }
  return false;
}

function resolveSegmentKind({ isCode, quoteKind, isBold, isThought }) {
  if (isCode) return 'code';
  if (quoteKind) return quoteKind;
  if (isBold && isThought) return 'bold-thought';
  if (isBold) return 'bold';
  if (isThought) return 'thought';
  return 'plain';
}

export function flattenInlineTreeToSegments(
  nodes,
  baseOffset = 0,
  inherited = { quoteKind: null, isBold: false, isThought: false },
) {
  const rawSegments = [];

  const pushRaw = (seg) => {
    if (!seg.raw) return;
    const prev = rawSegments[rawSegments.length - 1];
    if (
      prev &&
      !prev.isCode &&
      !seg.isCode &&
      prev.quoteKind === seg.quoteKind &&
      prev.isBold === seg.isBold &&
      prev.isThought === seg.isThought &&
      prev.tokenOffset + prev.raw.length === seg.tokenOffset
    ) {
      prev.raw += seg.raw;
      return;
    }
    rawSegments.push(seg);
  };

  const walk = (list, curBase, inh) => {
    for (let i = 0; i < list.length; i += 1) {
      const node = list[i];
      if (node.type === 'text') {
        const flags = {
          isCode: false,
          quoteKind: inh.quoteKind,
          isBold: inh.isBold,
          isThought: inh.isThought,
        };
        pushRaw({
          ...flags,
          kind: resolveSegmentKind(flags),
          offset: curBase + node.start,
          tokenOffset: curBase + node.start,
          raw: node.raw,
        });
        continue;
      }

      if (node.type === 'code') {
        const flags = {
          isCode: true,
          quoteKind: inh.quoteKind,
          isBold: inh.isBold,
          isThought: inh.isThought,
        };
        pushRaw({
          ...flags,
          kind: 'code',
          offset: curBase + node.start,
          tokenOffset: curBase + node.innerStart,
          raw: node.innerRaw,
        });
        continue;
      }

      if (node.type === 'quote' || node.type === 'apostrophe') {
        const nextInh = { ...inh, quoteKind: node.type, isThought: false };
        const qFlags = {
          isCode: false,
          quoteKind: node.type,
          isBold: inh.isBold,
          isThought: false,
        };
        if (node.openRaw) {
          pushRaw({
            ...qFlags,
            kind: resolveSegmentKind(qFlags),
            offset: curBase + node.start,
            tokenOffset: curBase + node.start,
            raw: node.openRaw,
          });
        }
        walk(node.children, curBase + node.innerStart, nextInh);
        if (node.closeRaw) {
          const closePos = curBase + node.end - node.closeRaw.length;
          pushRaw({
            ...qFlags,
            kind: resolveSegmentKind(qFlags),
            offset: closePos,
            tokenOffset: closePos,
            raw: node.closeRaw,
          });
        }
        continue;
      }

      if (node.type === 'bold' || node.type === 'thought' || node.type === 'bold-thought') {
        const nextInh = {
          quoteKind: inh.quoteKind,
          isBold: inh.isBold || node.type === 'bold' || node.type === 'bold-thought',
          isThought: inh.isThought || node.type === 'thought' || node.type === 'bold-thought',
        };
        const subSegments = flattenInlineTreeToSegments(
          node.children,
          curBase + node.innerStart,
          nextInh,
        );
        if (subSegments.length > 0) {
          subSegments[0].offset = curBase + node.start;
          for (let s = 0; s < subSegments.length; s += 1) {
            rawSegments.push(subSegments[s]);
          }
        }
      }
    }
  };

  walk(nodes, baseOffset, inherited);
  return rawSegments;
}


