import { parse } from 'parse5';
import { WEB_FETCH_LIMITS } from '../../src/core/tools/webFetch.js';
import { validateWebFetchDestination, WebFetchError } from './webFetchPolicy.js';

const SKIP = new Set(['script', 'style', 'template', 'noscript', 'nav', 'aside', 'footer', 'header', 'form',
  'button', 'input', 'select', 'textarea', 'svg', 'canvas', 'iframe', 'object', 'embed']);
const BLOCK = new Set(['p', 'div', 'section', 'article', 'main', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'ul', 'ol', 'li', 'table', 'tr', 'blockquote', 'pre', 'dl', 'dt', 'dd', 'hr']);
const attribute = (node, name) => node.attrs?.find((attr) => attr.name === name)?.value || '';
const clean = (text) => text.replace(/[\t\r\f\v ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
const inline = (text) => text.replace(/\s+/g, ' ').trim();
const excluded = (node) => SKIP.has(node.tagName) || node.attrs?.some((attr) => attr.name === 'hidden')
  || attribute(node, 'aria-hidden') === 'true'
  || /(?:^|\s)(?:navbox|navigation|sidebar|toc|mw-editsection|metadata|catlinks|printfooter)(?:$|\s)/i
    .test(`${attribute(node, 'class')} ${attribute(node, 'id')}`);

/** Iterative traversal avoids stack exhaustion on deeply nested, untrusted HTML. */
function textOf(root) {
  const parts = []; const stack = [{ node: root, closing: false }];
  while (stack.length) {
    const { node, closing } = stack.pop();
    if (closing) {
      if (BLOCK.has(node.tagName)) parts.push('\n\n');
      else if (node.tagName === 'td' || node.tagName === 'th') parts.push(' | ');
      continue;
    }
    if (excluded(node)) continue;
    if (node.nodeName === '#text') { parts.push(node.value); continue; }
    if (node.tagName === 'br') parts.push('\n');
    if (BLOCK.has(node.tagName)) parts.push('\n');
    if (node.tagName === 'li') parts.push('- ');
    stack.push({ node, closing: true });
    const children = node.childNodes || [];
    for (let i = children.length - 1; i >= 0; i -= 1) stack.push({ node: children[i], closing: false });
  }
  return clean(parts.join('')).replace(/ *\| *\n/g, '\n').trim();
}

export function extractWebFetchContent({ url, contentType, body }) {
  if (typeof body !== 'string' || Buffer.byteLength(body) > WEB_FETCH_LIMITS.bodyBytes) throw new WebFetchError('body_too_large');
  const destination = validateWebFetchDestination(url).href;
  let title = ''; let text; const links = [];
  if (/^text\/plain(?:\s*;|$)/i.test(contentType)) text = clean(body);
  else if (/^text\/html(?:\s*;|$)/i.test(contentType)) {
    const document = parse(body); const stack = [document];
    let article; let main; let wiki; let bodyNode;
    while (stack.length) {
      const node = stack.pop();
      if (excluded(node)) continue;
      if (node.tagName === 'title' && !title) title = inline(textOf(node));
      if (node.tagName === 'article' && !article) article = node;
      if ((node.tagName === 'main' || attribute(node, 'role') === 'main') && !main) main = node;
      if (attribute(node, 'id') === 'mw-content-text' && !wiki) wiki = node;
      if (node.tagName === 'body') bodyNode = node;
      const children = node.childNodes || [];
      for (let i = children.length - 1; i >= 0; i -= 1) stack.push(children[i]);
    }
    const root = wiki || article || main || bodyNode || document;
    text = textOf(root);
    if (/^(?:just a moment|attention required|access denied|security check|verify you are human)/i.test(title)
      || /(?:verify (?:that )?you are human|checking your browser|enable javascript and cookies to continue)/i.test(text.slice(0, 2000))
      || text.length < 2000 && /(?:cf-chl-|challenge-platform|g-recaptcha|hcaptcha)/i.test(body)) throw new WebFetchError('challenge');
    const seen = new Set(); const pending = [root];
    while (pending.length && links.length < WEB_FETCH_LIMITS.links) {
      const node = pending.pop();
      if (excluded(node)) continue;
      if (node.tagName === 'a') {
        const href = attribute(node, 'href');
        if (href && !href.startsWith('#')) {
          try {
            const linkUrl = validateWebFetchDestination(new URL(href, destination).href).href;
            const label = inline(textOf(node)).slice(0, WEB_FETCH_LIMITS.linkTitleCharacters);
            if (label && linkUrl !== destination && !seen.has(linkUrl)) { seen.add(linkUrl); links.push({ title: label, url: linkUrl }); }
          } catch { /* Unsafe links are source data, not fetch candidates. */ }
        }
      }
      const children = node.childNodes || [];
      for (let i = children.length - 1; i >= 0; i -= 1) pending.push(children[i]);
    }
  } else throw new WebFetchError('response_invalid');
  if (!text) throw new WebFetchError('empty_text');
  const result = { status: 'success', url: destination, title: title.slice(0, WEB_FETCH_LIMITS.titleCharacters),
    text: text.slice(0, WEB_FETCH_LIMITS.textCharacters), links, truncated: text.length > WEB_FETCH_LIMITS.textCharacters };
  // JSON escaping and multi-byte text can exceed the shared tool-result byte budget.
  while (Buffer.byteLength(JSON.stringify(result)) > WEB_FETCH_LIMITS.resultBytes) {
    result.truncated = true;
    if (result.links.length) result.links.pop();
    else result.text = result.text.slice(0, Math.floor(result.text.length * 0.9));
  }
  return result;
}