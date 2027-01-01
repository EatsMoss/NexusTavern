import createDOMPurify from 'dompurify';
import { PluginExtensionError } from '../../core/plugins/extensionErrors.js';
import { validatePluginRichMessage, scopePluginRichCss, parsePluginRichAction } from '../../core/plugins/richMessageContracts.js';

let purifier;
const tags = ['div', 'span', 'p', 'br', 'hr', 'strong', 'b', 'em', 'i', 'small', 'code', 'pre', 'blockquote',
  'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tr', 'td', 'th', 'caption', 'h1', 'h2', 'h3', 'h4',
  'button', 'details', 'summary', 'svg', 'g', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'ellipse', 'title'];
const attributes = ['class', 'title', 'aria-label', 'aria-hidden', 'role', 'colspan', 'rowspan',
  'viewBox', 'd', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'x1', 'x2', 'y1', 'y2', 'width', 'height',
  'points', 'fill', 'stroke', 'stroke-width', 'data-plugin-action', 'data-plugin-payload'];

/** Browser-only sanitizer, isolated from the native message DOMPurify instance and its hooks. */
export function sanitizePluginRichMessage(raw, pluginId, token) {
  const value = validatePluginRichMessage(raw);
  let css = scopePluginRichCss(value.css, pluginId);
  if (token !== undefined) {
    if (typeof token !== 'string' || !/^[a-f0-9-]{36}$/.test(token)) throw new PluginExtensionError('PLUGIN_MESSAGE_RENDER_INVALID');
    css = css.replaceAll(`[data-plugin-scope="${pluginId}"]`, `[data-plugin-scope="${pluginId}"][data-plugin-render="${token}"]`);
  }
  if (!globalThis.window?.document) throw new PluginExtensionError('PLUGIN_EXTENSION_UNAVAILABLE');
  purifier ??= createDOMPurify(globalThis.window);
  const fragment = purifier.sanitize(value.html, { ALLOWED_TAGS: tags, ALLOWED_ATTR: attributes,
    ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false, RETURN_DOM_FRAGMENT: true,
    FORBID_TAGS: ['style', 'script', 'iframe', 'object', 'embed', 'foreignObject', 'animate', 'set'],
    FORBID_ATTR: ['style', 'id', 'name', 'href', 'src', 'xlink:href', 'tabindex'] });
  const nodes = fragment.querySelectorAll('*');
  if (nodes.length > 2048) throw new PluginExtensionError('PLUGIN_MESSAGE_RENDER_INVALID');
  for (const node of nodes) {
    if (node.tagName.toLowerCase() === 'button') node.setAttribute('type', 'button');
    // SVG paint attributes must not reference resources, including fragment URL references.
    for (const attr of ['fill', 'stroke']) {
      const paint = node.getAttribute(attr);
      if (paint && !/^(?:none|currentColor|transparent|#[a-f0-9]{3,8}|[a-z]+)$/i.test(paint)) node.removeAttribute(attr);
    }
    if (node.hasAttribute('data-plugin-action')) {
      try { parsePluginRichAction(node.getAttribute('data-plugin-action'), node.getAttribute('data-plugin-payload') ?? 'null'); }
      catch { node.removeAttribute('data-plugin-action'); node.removeAttribute('data-plugin-payload'); }
    } else node.removeAttribute('data-plugin-payload');
  }
  const container = globalThis.document.createElement('div'); container.append(fragment);
  return { html: container.innerHTML, css, mode: value.mode };
}