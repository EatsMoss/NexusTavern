import React, { useState, useMemo, useSyncExternalStore, memo } from 'react';
import { usePluginDisplayText } from '../../../core/hooks/usePluginDisplayText.js';
import { TypingDots } from '../../atoms/TypingDots/TypingDots.jsx';
import {
  extractThinkingAndCleanBody,
  extractRecapAndCleanBody,
  extractLatestReasoningHeading,
  replaceDisplayMacros,
  decorateInlineText,
  decorateTextNodesInHtml,
  markMessageDetailsEdges,
  tokenizeStreamingInline,
  startsWithDialogueOpenQuote,
  hasUnclosedDialogueQuote,
  stripNonHtmlXmlTags,
  hasHtmlMarkup,
} from '@core/messages/messageDecorator.js';
import { sanitizeMessageHtml } from '@core/messages/messageHtml.js';
import { prepareMessageHtml } from '@core/messages/messageMarkup.js';
import {
  applyRegexPipeline,
  REGEX_PLACEMENT,
} from '@core/regex/regexEngine.js';
import { useBackendDisplayRegex } from '@core/regex/regexBackendClient.js';
import { useRegexDisplayStore } from '@core/regex/regexDisplayStore.js';
import {
  subscribeCustomizationRuntime,
  getCustomizationRuntimeSnapshot,
} from '@core/customization/customizationRuntimeStore.js';
import { MessageRecapBox } from '../MessageRecapBox/MessageRecapBox.jsx';
import { normalizeMessageDisclosureWidth } from '@core/messages/messageDisclosurePresentation.js';
import { formatStreamingStatus } from '@core/chats/streamingStatus.js';
import { stripGroupCharacterTags } from '@core/groups/groupReplyParser.js';
import './MessageDecorator.css';

const renderPlainBodySurface = (content) => content;

function getDecoratorFlagsSnapshot() {
  const ai = getCustomizationRuntimeSnapshot()?.chatAndAi;
  if (!ai) return '0|1|0|1';
  return `${ai.forbidExternalMedia ? 1 : 0}|${ai.reasoningAutoParse !== false ? 1 : 0}|${
    ai.reasoningAutoExpand ? 1 : 0
  }|${ai.smoothStreaming !== false ? 1 : 0}`;
}

function parseMarkdownTableCells(rowLine = '') {
  let trimmed = String(rowLine || '').trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
  return trimmed.split('|').map((c) => c.trim());
}

function tryParseMarkdownTable(paragraphText = '') {
  const lines = String(paragraphText || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return null;
  if (!lines[0].includes('|') || !lines[1].includes('|')) return null;

  const sepCells = parseMarkdownTableCells(lines[1]);
  if (
    sepCells.length === 0 ||
    !sepCells.every((cell) => /^:?-{2,}:?$/.test(cell))
  ) {
    return null;
  }

  const headers = parseMarkdownTableCells(lines[0]);
  if (headers.length === 0) return null;
  const rows = lines.slice(2).map((line) => parseMarkdownTableCells(line));
  return { type: 'table', headers, rows };
}

function wrapHtmlTablesForScroll(html = '') {
  if (!html || !/<table\b/i.test(html)) return html;
  return String(html).replace(
    /<table\b[\s\S]*?<\/table>/gi,
    (tableMarkup) => `<div class="bb-decorator-table-scroll">${tableMarkup}</div>`,
  );
}

/**
 * Splits a plain-text body into structural blocks:
 * fenced code blocks, Markdown tables, blockquotes, dividers and paragraphs.
 * Only applied when the body carries no HTML markup of its own.
 */
function parseMessageBlocks(cleanText) {
  if (!cleanText) return [];

  const blocks = [];
  const codeBlockRegex = /```([a-zA-Z0-9_-]*)\n?([\s\S]*?)```/g;
  let lastIdx = 0;
  let match;

  const pushProseSegment = (segmentText) => {
    const rawParagraphs = segmentText.split(/\n{2,}/);
    for (const rawPara of rawParagraphs) {
      const trimmed = rawPara.trim();
      if (!trimmed) continue;

      if (/^(?:-\s*-\s*-+|\*\s*\*\s*\*+|_\s*_\s*_+)$/.test(trimmed)) {
        blocks.push({ type: 'hr' });
      } else if (trimmed.startsWith('> ')) {
        const quoteClean = trimmed
          .split('\n')
          .map((line) => line.replace(/^>\s?/, ''))
          .join('\n');
        blocks.push({ type: 'blockquote', content: quoteClean });
      } else {
        const parsedTable = tryParseMarkdownTable(trimmed);
        if (parsedTable) {
          blocks.push(parsedTable);
        } else {
          blocks.push({ type: 'paragraph', content: trimmed });
        }
      }
    }
  };

  while ((match = codeBlockRegex.exec(cleanText)) !== null) {
    if (match.index > lastIdx) {
      pushProseSegment(cleanText.slice(lastIdx, match.index));
    }
    blocks.push({
      type: 'code',
      lang: match[1] || 'text',
      content: String(match[2] || '').replace(/\n$/, ''),
    });
    lastIdx = match.index + match[0].length;
  }

  if (lastIdx < cleanText.length) {
    pushProseSegment(cleanText.slice(lastIdx));
  }

  for (let i = 0; i < blocks.length - 1; i += 1) {
    const cur = blocks[i];
    const next = blocks[i + 1];
    if (
      cur.type === 'paragraph' &&
      next.type === 'paragraph' &&
      startsWithDialogueOpenQuote(next.content) &&
      hasUnclosedDialogueQuote(cur.content)
    ) {
      cur.allowTrailingOpenQuote = true;
    }
  }

  return blocks;
}

const VOID_HTML_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

const ATTR_REACT_NAME_MAP = {
  class: 'className',
  for: 'htmlFor',
  tabindex: 'tabIndex',
  colspan: 'colSpan',
  rowspan: 'rowSpan',
  readonly: 'readOnly',
  maxlength: 'maxLength',
};

function parseInlineCssToObject(styleStr = '') {
  const out = {};
  for (const decl of String(styleStr).split(';')) {
    const colonIdx = decl.indexOf(':');
    if (colonIdx <= 0) continue;
    const rawProp = decl.slice(0, colonIdx).trim();
    const val = decl.slice(colonIdx + 1).trim();
    if (!rawProp || !val) continue;
    const camelProp = rawProp.startsWith('--')
      ? rawProp
      : rawProp.replace(/-([a-z])/gi, (_, ch) => ch.toUpperCase());
    out[camelProp] = val;
  }
  return out;
}

function buildStreamingInlineContent(
  content,
  keyScope = '',
  animateWords = true,
  trailingNode = null,
  tokenizeOptions = undefined,
) {
  const prefix = keyScope ? `${keyScope}-` : '';
  const sourceContent = trailingNode
    ? String(content || '').replace(/[ \t\r\n]+$/, '')
    : content;
  const segments = tokenizeStreamingInline(sourceContent, tokenizeOptions);
  if (segments.length === 0) {
    return trailingNode || null;
  }

  return segments.map((seg, segIdx) => {
    const isLastSeg = Boolean(trailingNode) && segIdx === segments.length - 1;
    const lastTokIdx = seg.tokens.length - 1;

    const children = seg.tokens.map((tok, tokIdx) => {
      const renderSpaceToken = (spaceStr) => {
        if (!spaceStr.includes('\n')) return spaceStr;
        const parts = spaceStr.split('\n');
        return parts.map((part, pIdx) => (
          <React.Fragment key={`${prefix}br-${tok.offset}-${pIdx}`}>
            {pIdx > 0 && <br />}
            {part}
          </React.Fragment>
        ));
      };

      const tokEl = tok.isSpace ? (
        renderSpaceToken(tok.text)
      ) : animateWords ? (
        <span key={`${prefix}w-${tok.offset}`} className="bb-stream-word">
          {tok.text}
        </span>
      ) : (
        <span key={`${prefix}w-${tok.offset}`}>{tok.text}</span>
      );

      if (isLastSeg && tokIdx === lastTokIdx) {
        if (!tok.isSpace && tok.text.length <= 28) {
          return (
            <span key={`${prefix}tail-${tok.offset}`} className="bb-decorator-tail-anchor">
              {tokEl}
              {trailingNode}
            </span>
          );
        }
        return (
          <React.Fragment key={`${prefix}tail-${tok.offset}`}>
            {tokEl}
            {trailingNode}
          </React.Fragment>
        );
      }

      return tokEl;
    });

    const segKey = `${prefix}s-${seg.offset}`;
    if (seg.isCode || seg.kind === 'code') {
      return (
        <code key={segKey} className="bb-decorator-inline-code">
          {children}
        </code>
      );
    }

    let wrapped = children;
    const hasOuterWrapper = Boolean(seg.quoteKind || seg.isBold || seg.isThought);
    if (!hasOuterWrapper) {
      return <React.Fragment key={segKey}>{children}</React.Fragment>;
    }

    if (seg.isThought) {
      wrapped = (
        <em key={seg.quoteKind || seg.isBold ? undefined : segKey} className="bb-decorator-thought">
          {wrapped}
        </em>
      );
    }
    if (seg.isBold) {
      wrapped = (
        <strong key={seg.quoteKind ? undefined : segKey} className="bb-decorator-bold">
          {wrapped}
        </strong>
      );
    }
    if (seg.quoteKind === 'apostrophe') {
      wrapped = (
        <span key={segKey} className="bb-decorator-apostrophe">
          {wrapped}
        </span>
      );
    } else if (seg.quoteKind === 'quote') {
      wrapped = (
        <span key={segKey} className="bb-decorator-quote">
          {wrapped}
        </span>
      );
    }
    return wrapped;
  });
}

const StreamingInlineContent = memo(function StreamingInlineContent({
  content, keyScope, animateWords, trailingNode, allowOpenTail, allowTrailingOpenQuote,
}) {
  return buildStreamingInlineContent(content, keyScope, animateWords, trailingNode, {
    allowOpenTail, allowTrailingOpenQuote,
  });
});

function renderStreamingInlineContent(content, keyScope = '', animateWords = true, trailingNode = null, tokenizeOptions) {
  return <StreamingInlineContent
    content={content}
    keyScope={keyScope}
    animateWords={animateWords}
    trailingNode={trailingNode}
    allowOpenTail={tokenizeOptions?.allowOpenTail}
    allowTrailingOpenQuote={tokenizeOptions?.allowTrailingOpenQuote}
  />;
}

function findLastVisibleTextNode(root) {
  if (typeof document === 'undefined' || !root) return null;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let lastTextNode = null;
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (!node.data || !node.data.trim()) continue;
    const parent = node.parentElement;
    if (parent && parent.closest('style, script, custom-style, noscript, svg')) {
      continue;
    }
    const closedDetails = parent?.closest('details:not([open])');
    if (closedDetails && !parent?.closest('summary')) {
      continue;
    }
    lastTextNode = node;
  }
  return lastTextNode;
}

/**
 * Converts sanitized HTML into stable React nodes while `isStreaming` is true,
 * so even messages containing `<details>`, `<div>`, or status cards keep silky
 * word-by-word reveal without resetting `innerHTML` on every frame.
 * Only the active trailing branch animates newly mounted words, preventing
 * earlier prose paragraphs from re-flashing when a trailing `<details>` block opens.
 */
const STRUCTURAL_TABLE_TAGS = new Set([
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'colgroup',
]);

function renderStreamingSanitizedHtml(sanitizedHtml = '', appendTailDots = false) {
  if (typeof document === 'undefined' || !sanitizedHtml) return null;
  const root = document.createElement('div');
  root.innerHTML = sanitizedHtml;
  markMessageDetailsEdges(root);
  const targetDotsTextNode = appendTailDots ? findLastVisibleTextNode(root) : null;

  const findLastMeaningfulIdx = (nodes) => {
    for (let i = nodes.length - 1; i >= 0; i -= 1) {
      const n = nodes[i];
      if (n.nodeType === 1) {
        if (n.tagName.toLowerCase() === 'style') continue;
        return i;
      }
      if (n.nodeType === 3 && (n.data || '').trim()) return i;
    }
    return nodes.length - 1;
  };

  const convertNode = (node, pathKey, isRootChild = false, isTailBranch = false) => {
    if (node.nodeType === 3) {
      const raw = node.data || '';
      if (!raw) return null;
      const parentTag = node.parentElement?.tagName?.toLowerCase() || '';
      if (!raw.trim() && STRUCTURAL_TABLE_TAGS.has(parentTag)) {
        return null;
      }
      const isTargetDotsNode = Boolean(targetDotsTextNode && node === targetDotsTextNode);
      if (isRootChild && /\n{2,}/.test(raw)) {
        const paras = raw
          .replace(/\r\n?/g, '\n')
          .split(/\n{2,}/)
          .map((p) => p.trim())
          .filter(Boolean);
        return paras.map((para, pIdx) => {
          const isTailPara = isTailBranch && pIdx === paras.length - 1;
          const dotsNode =
            isTargetDotsNode && pIdx === paras.length - 1 ? (
              <TypingDots inline className="bb-decorator-stall-dots" />
            ) : null;
          return (
            <p key={`${pathKey}-p${pIdx}`} className="bb-decorator-p bb-decorator-p--streaming">
              {renderStreamingInlineContent(para, `${pathKey}-p${pIdx}`, isTailPara, dotsNode)}
            </p>
          );
        });
      }
      if (!raw.trim()) return raw;
      const dotsNode = isTargetDotsNode ? (
        <TypingDots inline className="bb-decorator-stall-dots" />
      ) : null;
      return (
        <React.Fragment key={pathKey}>
          {renderStreamingInlineContent(raw, pathKey, isTailBranch, dotsNode)}
        </React.Fragment>
      );
    }

    if (node.nodeType !== 1) return null;

    const tag = node.tagName.toLowerCase();
    if (tag === 'style') {
      return (
        <style
          key={pathKey}
          dangerouslySetInnerHTML={{ __html: node.textContent || '' }}
        />
      );
    }

    const props = { key: pathKey };
    for (const attr of Array.from(node.attributes || [])) {
      const name = attr.name.toLowerCase();
      if (name.startsWith('on')) continue;
      if (name === 'style') {
        props.style = parseInlineCssToObject(attr.value);
      } else if (name === 'open' || name === 'disabled' || name === 'checked') {
        props[name] = true;
      } else if (name === 'closed') {
        continue;
      } else {
        props[ATTR_REACT_NAME_MAP[name] || attr.name] = attr.value;
      }
    }

    // Sanitized SVG stays native: HTML spans would break SVG text and namespaces.
    if (tag === 'svg') {
      return <svg {...props} dangerouslySetInnerHTML={{ __html: node.innerHTML }} />;
    }

    if (VOID_HTML_TAGS.has(tag)) {
      return React.createElement(tag, props);
    }

    if (tag === 'code' || tag === 'pre') {
      const containsTarget = Boolean(targetDotsTextNode && node.contains(targetDotsTextNode));
      const rawCode = node.textContent || '';
      const trimmedCode = containsTarget ? rawCode.replace(/[ \t\r\n]+$/, '') : rawCode;
      return React.createElement(
        tag,
        props,
        tag === 'pre' ? <code>{trimmedCode}</code> : trimmedCode,
        containsTarget ? (
          <TypingDots key="stall-dots" inline className="bb-decorator-stall-dots" />
        ) : null,
      );
    }

    const childArr = Array.from(node.childNodes);
    const lastChildIdx = findLastMeaningfulIdx(childArr);
    const children = [];
    childArr.forEach((child, idx) => {
      const rendered = convertNode(
        child,
        `${pathKey}.${idx}`,
        false,
        isTailBranch && idx === lastChildIdx,
      );
      if (Array.isArray(rendered)) {
        children.push(...rendered);
      } else if (rendered !== null && rendered !== undefined) {
        children.push(rendered);
      }
    });

    const tableNode = React.createElement(tag, props, children.length > 0 ? children : null);
    if (tag === 'table') {
      return (
        <div key={`${pathKey}-tscroll`} className="bb-decorator-table-scroll">
          {tableNode}
        </div>
      );
    }
    return tableNode;
  };

  const rootChildren = Array.from(root.childNodes);
  const lastRootIdx = findLastMeaningfulIdx(rootChildren);
  const out = [];
  rootChildren.forEach((child, idx) => {
    const rendered = convertNode(child, `rh-${idx}`, true, idx === lastRootIdx);
    if (Array.isArray(rendered)) {
      out.push(...rendered);
    } else if (rendered !== null && rendered !== undefined) {
      out.push(rendered);
    }
  });
  return out;
}

export const MessageDecorator = memo(function MessageDecorator({
  text = '',
  reasoning = '',
  reasoningDurationMs = null,
  webFetchActions = [],
  userName = 'User',
  charName = 'Character',
  macroContext = null,
  isUser = false,
  depth = 0,
  overrideRegexScripts = null,
  defaultReasoningOpen = false,
  isStreaming = false,
  streamPhase = null,
  streamStalled = false,
  streamStatus = null,
  isRecapCompressed = false,
  recapCompressDepth = null,
  onSaveRecap,
  onSaveThink,
  renderBodySurface = renderPlainBodySurface,
  disclosureVariant = 'reading',
  disclosureWidth = null,
  displayTransform = null,
}) {
  const displayText = usePluginDisplayText(text, displayTransform, isUser, depth, isStreaming);
  const flagsKey = useSyncExternalStore(
    subscribeCustomizationRuntime,
    getDecoratorFlagsSnapshot,
    getDecoratorFlagsSnapshot,
  );
  const [fExt, fParse, fExpand, fSmooth] = flagsKey.split('|');
  const forbidExternalMedia = fExt === '1';
  const reasoningAutoParse = fParse === '1';
  const reasoningAutoExpand = fExpand === '1';
  const smoothStreaming = fSmooth === '1';
  const resolvedDisclosureWidth = normalizeMessageDisclosureWidth(disclosureWidth);

  const [manualReasoningOpen, setManualReasoningOpen] = useState(null);
  const [copiedCodeIdx, setCopiedCodeIdx] = useState(null);
  const regexDisplayState = useRegexDisplayStore();
  const activeDisplayScripts =
    overrideRegexScripts !== null ? overrideRegexScripts : regexDisplayState.combinedScripts;

  const preRegex = useMemo(() => {
    const macroResolved = replaceDisplayMacros(displayText, userName, charName, macroContext || {});
    const extracted = reasoningAutoParse
      ? extractThinkingAndCleanBody(macroResolved, reasoning, { isStreaming })
      : {
          reasoningText: String(reasoning || '').trim(),
          cleanBody: String(macroResolved || '').trim(),
        };
    const resolvedReasoning = replaceDisplayMacros(
      extracted.reasoningText,
      userName,
      charName,
      macroContext || {},
    );
    const recapExtracted = !isUser
      ? extractRecapAndCleanBody(extracted.cleanBody, { isStreaming })
      : { recapText: '', cleanBody: extracted.cleanBody, isRecapStreaming: false };
    const cleanBody = !isUser
      ? stripGroupCharacterTags(recapExtracted.cleanBody, { isStreaming })
      : recapExtracted.cleanBody;
    return {
      cleanBody,
      resolvedReasoning,
      recapText: recapExtracted.recapText,
      isRecapStreaming: recapExtracted.isRecapStreaming,
    };
  }, [displayText, reasoning, userName, charName, macroContext, isUser, isStreaming, reasoningAutoParse]);

  const messagePlacement = isUser ? REGEX_PLACEMENT.USER_INPUT : REGEX_PLACEMENT.AI_OUTPUT;
  const backendRegex = useBackendDisplayRegex({
    enabled: !isStreaming && Array.isArray(activeDisplayScripts) && activeDisplayScripts.length > 0,
    scripts: activeDisplayScripts,
    text: preRegex.cleanBody,
    reasoning: preRegex.resolvedReasoning,
    placement: messagePlacement,
    depth,
    charName,
    userName,
  });

  const { reasoningText, recapText, isRecapStreaming, blocks, htmlBody, streamingHtmlNodes } =
    useMemo(() => {
      let bodyBeforeSanitize = preRegex.cleanBody;
      let resolvedReasoning = preRegex.resolvedReasoning;
      let resolvedRecap = preRegex.recapText;

      if (backendRegex.active && backendRegex.ready) {
        if (typeof backendRegex.text === 'string') bodyBeforeSanitize = backendRegex.text;
        if (typeof backendRegex.reasoning === 'string') resolvedReasoning = backendRegex.reasoning;
      } else if (Array.isArray(activeDisplayScripts) && activeDisplayScripts.length > 0) {
        const localScripts = backendRegex.active
          ? activeDisplayScripts.filter((s) => !s?.runOnBackend)
          : activeDisplayScripts;
        if (localScripts.length > 0) {
          if (bodyBeforeSanitize) {
            bodyBeforeSanitize = applyRegexPipeline(bodyBeforeSanitize, localScripts, {
              placement: messagePlacement,
              isMarkdown: true,
              isStreaming,
              depth,
              charName,
              userName,
            });
          }
          if (resolvedReasoning) {
            resolvedReasoning = applyRegexPipeline(resolvedReasoning, localScripts, {
              placement: REGEX_PLACEMENT.REASONING,
              isMarkdown: true,
              isStreaming,
              depth,
              charName,
              userName,
            });
          }
        }
      }

      if (resolvedRecap) {
        resolvedRecap = stripNonHtmlXmlTags(resolvedRecap, {
          stripTrailingPartial: preRegex.isRecapStreaming,
        }).trim();
      }

      const cleanedBody = stripNonHtmlXmlTags(bodyBeforeSanitize, {
        stripTrailingPartial: isStreaming,
      });

      if (hasHtmlMarkup(cleanedBody)) {
        const sanitized = sanitizeMessageHtml(prepareMessageHtml(cleanedBody), {
          allowExternalMedia: !forbidExternalMedia,
        });
        if (isStreaming) {
          return {
            reasoningText: resolvedReasoning,
            recapText: resolvedRecap,
            isRecapStreaming: preRegex.isRecapStreaming,
            blocks: [],
            htmlBody: '',
            streamingHtmlNodes: renderStreamingSanitizedHtml(
              sanitized,
              Boolean(
                isStreaming &&
                  !webFetchActions.length &&
                  streamStalled &&
                  !preRegex.isRecapStreaming &&
                  streamPhase !== 'waiting' &&
                  streamPhase !== 'generating',
              ),
            ),
          };
        }
        return {
          reasoningText: resolvedReasoning,
          recapText: resolvedRecap,
          isRecapStreaming: false,
          blocks: [],
          htmlBody: wrapHtmlTablesForScroll(decorateTextNodesInHtml(sanitized)),
          streamingHtmlNodes: null,
        };
      }

      return {
        reasoningText: resolvedReasoning,
        recapText: resolvedRecap,
        isRecapStreaming: preRegex.isRecapStreaming,
        blocks: parseMessageBlocks(cleanedBody),
        htmlBody: '',
        streamingHtmlNodes: null,
      };
    }, [
      preRegex,
      backendRegex.active,
      backendRegex.ready,
      backendRegex.text,
      backendRegex.reasoning,
      userName,
      charName,
      messagePlacement,
      depth,
      activeDisplayScripts,
      isStreaming,
      streamStalled,
      streamPhase,
      forbidExternalMedia,
      webFetchActions,
    ]);

  const hasRichStreamingNodes =
    Array.isArray(streamingHtmlNodes) && streamingHtmlNodes.length > 0;
  const isActivelyThinking = Boolean(
    isStreaming &&
      reasoningText &&
      blocks.length === 0 &&
      !htmlBody &&
      !hasRichStreamingNodes,
  );
  const effectiveReasoningOpen =
    manualReasoningOpen !== null
      ? manualReasoningOpen
      : Boolean(defaultReasoningOpen || reasoningAutoExpand);

  const liveThinkingHeading = useMemo(() => {
    if (!isActivelyThinking) return null;
    return extractLatestReasoningHeading(reasoningText) || 'Thinking...';
  }, [isActivelyThinking, reasoningText]);

  const reasoningMetaLabel = useMemo(() => {
    if (!reasoningText) return '';
    if (Number.isFinite(reasoningDurationMs) && reasoningDurationMs >= 0) {
      return `${(reasoningDurationMs / 1000).toFixed(1)}s`;
    }
    return '';
  }, [reasoningText, reasoningDurationMs]);

  const handleCopyCode = (codeContent, idx) => {
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(codeContent).catch(() => {});
    }
    setCopiedCodeIdx(idx);
    setTimeout(() => setCopiedCodeIdx(null), 1500);
  };

  let paraCounter = 0;
  const hasBodyContent =
    blocks.length > 0 || Boolean(htmlBody) || hasRichStreamingNodes;
  const serverStatusLabel = formatStreamingStatus(streamStatus);
  const reading = webFetchActions.findLast((action) => action.status === 'reading');
  const latestWebAction = reading || webFetchActions.at(-1);
  const webReadingHeading = useMemo(() => {
    if (!latestWebAction) return '';
    let site = '';
    try {
      site = new URL(latestWebAction.url).hostname;
    } catch {
      // Keep a meaningful status even when a failed action has no valid URL.
    }
    if (latestWebAction.status === 'reading') return site ? `Reading information on ${site}…` : 'Reading information…';
    const source = latestWebAction.title || site;
    if (latestWebAction.status === 'success') return source ? `Read page: ${source}` : 'Page read.';
    return source ? `Unable to read page: ${source}` : 'Unable to read page.';
  }, [latestWebAction]);
  const finishedReasoningLabel = webFetchActions.length
    ? 'Reasoning and source reading finished.' : 'Reasoning finished.';
  const showLoadingIndicator = Boolean(
    isStreaming &&
      !webFetchActions.length &&
      (serverStatusLabel || streamPhase === 'waiting' ||
        streamPhase === 'generating' ||
        (!streamPhase && !reasoningText && !hasBodyContent)),
  );
  const loadingStatusLabel = serverStatusLabel
    || (streamPhase === 'generating' ? 'Generating response…' : 'Waiting for response…');
  const showStallIndicator = Boolean(
    isStreaming && streamStalled && !webFetchActions.length && !showLoadingIndicator && hasBodyContent,
  );
  let lastTextBlockIdx = -1;
  for (let i = blocks.length - 1; i >= 0; i -= 1) {
    if (blocks[i].type !== 'hr' && String(blocks[i].content || '').trim()) {
      lastTextBlockIdx = i;
      break;
    }
  }

  const reasoningElement = reasoningText || webFetchActions.length ? (
    <MessageRecapBox
      key="reasoning"
      variant={disclosureVariant}
      disclosureWidth={resolvedDisclosureWidth}
      className="bb-message-decorator__reasoning"
      recapText={reasoningText}
      editorText={extractThinkingAndCleanBody(text, reasoning).reasoningText}
      isStreaming={isStreaming}
      open={effectiveReasoningOpen}
      onOpenChange={setManualReasoningOpen}
      onSaveRecap={reasoningText ? onSaveThink : undefined}
      label={finishedReasoningLabel}
      icon="lightbulb"
      editLabel="Quick-edit Think"
      saveLabel="Save Think"
      editorPlaceholder="Thinking process…"
      streamingLabel={webReadingHeading || liveThinkingHeading || 'Thinking…'}
      animateStreamingLabel={Boolean(reading) || isActivelyThinking}
      emptyLabel="Thinking…"
      tokenLabel="Estimated thinking tokens"
      metaLabel={reasoningMetaLabel}
      helpTooltip={webFetchActions.length ? 'Model reasoning and temporary web reading actions for this response. Sources are not restored after reload.' : 'Model reasoning for this response. Edit it independently of the message body.'}
      extraContent={webFetchActions.length ? (
        <div className="bb-recap-box__body" role="log" aria-label="Web reading actions">
          {webFetchActions.map((action) => (
            <div key={action.callId}>
              <span>{action.status === 'reading' ? 'Reading page… ' : action.status === 'success' ? 'Read page: ' : 'Reading failed: '}</span>
              {action.url ? <a href={action.url} target="_blank" rel="noopener noreferrer">{action.title || action.url}</a> : null}
              {action.truncated ? <span> (truncated)</span> : null}
              {action.message ? <span> — {action.message}</span> : null}
            </div>
          ))}
        </div>
      ) : null}
      {...(!reasoningText ? { children: <></> } : {})}
    />
  ) : null;
  return (
    <div className={`bb-message-decorator ${isStreaming ? 'is-streaming' : ''}`.trim()}>
      {reasoningElement}

      {(hasBodyContent || showLoadingIndicator) && renderBodySurface(
        <div className="bb-message-decorator__answer">
          {hasBodyContent && (
            <div className="bb-decorator-body">
              {hasRichStreamingNodes ? (
                <div
                  className="bb-decorator-rich"
                  onErrorCapture={(e) => {
                    const target = e.target;
                    if (target && target.tagName === 'IMG' && !target.dataset.bbFallbackApplied) {
                      target.dataset.bbFallbackApplied = '1';
                      const label = String(target.getAttribute('alt') || '').trim();
                      const placeholder = document.createElement('span');
                      placeholder.className = 'bb-decorator-img-fallback';
                      placeholder.textContent = label || 'Image unavailable';
                      target.replaceWith(placeholder);
                    }
                  }}
                >
                  {streamingHtmlNodes}
                </div>
              ) : htmlBody ? (
                <div
                  className="bb-decorator-rich"
                  onErrorCapture={(e) => {
                    const target = e.target;
                    if (target && target.tagName === 'IMG' && !target.dataset.bbFallbackApplied) {
                      target.dataset.bbFallbackApplied = '1';
                      const label = String(target.getAttribute('alt') || '').trim();
                      const placeholder = document.createElement('span');
                      placeholder.className = 'bb-decorator-img-fallback';
                      placeholder.textContent = label || 'Image unavailable';
                      target.replaceWith(placeholder);
                    }
                  }}
                  dangerouslySetInnerHTML={{ __html: htmlBody }}
                />
              ) : null}

              {blocks.map((block, idx) => {
                const showBlockTailDots = showStallIndicator && idx === lastTextBlockIdx;
                const tailDotsEl = showBlockTailDots ? (
                  <TypingDots inline className="bb-decorator-stall-dots" />
                ) : null;

                if (block.type === 'hr') {
                  return <hr key={`b-${idx}`} className="bb-decorator-hr" />;
                }

                if (block.type === 'table') {
                  return (
                    <div key={`b-${idx}`} className="bb-decorator-table-scroll">
                      <table>
                        <thead>
                          <tr>
                            {block.headers.map((hCell, hIdx) => (
                              <th
                                key={`th-${hIdx}`}
                                dangerouslySetInnerHTML={{ __html: decorateInlineText(hCell) }}
                              />
                            ))}
                          </tr>
                        </thead>
                        {block.rows.length > 0 && (
                          <tbody>
                            {block.rows.map((rCells, rIdx) => (
                              <tr key={`tr-${rIdx}`}>
                                {rCells.map((cText, cIdx) => (
                                  <td
                                    key={`td-${cIdx}`}
                                    dangerouslySetInnerHTML={{ __html: decorateInlineText(cText) }}
                                  />
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        )}
                      </table>
                    </div>
                  );
                }

                if (block.type === 'blockquote') {
                  return isStreaming ? (
                    <blockquote key={`b-${idx}`} className="bb-decorator-blockquote">
                      {renderStreamingInlineContent(
                        block.content,
                        `b-${idx}`,
                        smoothStreaming,
                        tailDotsEl,
                      )}
                    </blockquote>
                  ) : (
                    <blockquote
                      key={`b-${idx}`}
                      className="bb-decorator-blockquote"
                      dangerouslySetInnerHTML={{ __html: decorateInlineText(block.content) }}
                    />
                  );
                }

                if (block.type === 'code') {
                  const codeText = showBlockTailDots
                    ? String(block.content || '').replace(/[ \t\r\n]+$/, '')
                    : block.content;
                  return (
                    <div key={`b-${idx}`} className="bb-decorator-codeblock">
                      <div className="bb-decorator-codeblock__bar">
                        <span>{block.lang}</span>
                        <button
                          type="button"
                          className="bb-decorator-codeblock__copy"
                          onClick={() => handleCopyCode(block.content, idx)}
                        >
                          {copiedCodeIdx === idx ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                      <pre className="bb-decorator-codeblock__pre">
                        <code>
                          {codeText}
                          {tailDotsEl}
                        </code>
                      </pre>
                    </div>
                  );
                }

                const currentParaIdx = paraCounter++;
                if (isStreaming) {
                  const isActiveStreamTailBlock = idx === lastTextBlockIdx;
                  return (
                    <p
                      key={`b-${idx}`}
                      className="bb-decorator-p bb-decorator-p--streaming"
                      data-para-index={currentParaIdx}
                    >
                      {renderStreamingInlineContent(
                        block.content,
                        `b-${idx}`,
                        smoothStreaming,
                        tailDotsEl,
                        {
                          allowOpenTail: isActiveStreamTailBlock,
                          allowTrailingOpenQuote: Boolean(block.allowTrailingOpenQuote),
                        },
                      )}
                    </p>
                  );
                }

                return (
                  <p
                    key={`b-${idx}`}
                    className="bb-decorator-p"
                    data-para-index={currentParaIdx}
                    dangerouslySetInnerHTML={{
                      __html: decorateInlineText(block.content, {
                        allowTrailingOpenQuote: Boolean(block.allowTrailingOpenQuote),
                      }),
                    }}
                  />
                );
              })}
            </div>
          )}

          {showLoadingIndicator && (
            serverStatusLabel ? (
              <div className="bb-decorator-server-status">
                <TypingDots label={loadingStatusLabel} />
              </div>
            ) : (
              <TypingDots className="bb-decorator-waiting" label={loadingStatusLabel} />
            )
          )}
        </div>,
      )}

      {!isUser && (recapText || isRecapStreaming) && (
        <MessageRecapBox
          className="bb-message-decorator__recap"
          variant={resolvedDisclosureWidth ? disclosureVariant : 'boxed'}
          disclosureWidth={resolvedDisclosureWidth}
          recapText={recapText}
          isStreaming={isRecapStreaming}
          isCompressed={Boolean(isRecapCompressed)}
          compressedTooltip={
            typeof recapCompressDepth === 'number'
              ? `Active context compression — full <story> block is stripped at depth ${depth} (threshold ≥ ${recapCompressDepth}), sending only this recap to the model.`
              : undefined
          }
          tokenContext={{ charName, userName }}
          onSaveRecap={onSaveRecap}
        />
      )}
    </div>
  );
});
