import { parseFragment, serialize } from 'parse5';

export const MAX_ICON_BYTES = 128 * 1024;
const tags = new Set(['svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'polygon', 'polyline', 'line',
  'defs', 'linearGradient', 'radialGradient', 'stop', 'clipPath', 'mask', 'title', 'desc', 'use',
  'filter', 'feBlend', 'feColorMatrix', 'feComposite', 'feFlood', 'feGaussianBlur', 'feOffset']);

/** Reject executable/external SVG content before it reaches disk or a browser. */
export function validateModelIconSvg(raw) {
  if (typeof raw !== 'string' || Buffer.byteLength(raw) > MAX_ICON_BYTES || /<!|<\?/i.test(raw)) throw new Error('Invalid icon SVG');
  const fragment = parseFragment(raw);
  const roots = fragment.childNodes.filter((node) => node.nodeName !== '#text' || node.value.trim());
  if (roots.length !== 1 || roots[0].tagName !== 'svg') throw new Error('Expected one SVG');
  const root = roots[0];
  const viewBox = root.attrs.find(({ name }) => name === 'viewBox')?.value.trim().split(/[\s,]+/).map(Number);
  if (!viewBox || viewBox.length !== 4 || !viewBox.every(Number.isFinite) || viewBox[2] <= 0 || viewBox[3] <= 0) throw new Error('Invalid icon viewBox');
  let geometry = false;
  let count = 0;
  const visit = (node, depth = 0) => {
    if (++count > 5000 || depth > 40) throw new Error('Icon is too complex');
    if (node.nodeName === '#text') return;
    if (!tags.has(node.tagName) || node.namespaceURI !== 'http://www.w3.org/2000/svg') throw new Error(`Unsupported SVG element: ${node.tagName}`);
    node.attrs = node.attrs.filter(({ name }) => name !== 'style');
    for (const { name, value } of node.attrs) {
      if (/^on/i.test(name) || /(?:javascript:|data:|https?:|\/\/)/i.test(value) && name !== 'xmlns' ||
        name === 'href' && !/^#[\w.-]+$/.test(value) ||
        /url\s*\(/i.test(value) && !/^url\(#[\w.-]+\)$/.test(value)) throw new Error('Unsafe SVG attribute');
    }
    if (['path', 'rect', 'circle', 'ellipse', 'polygon', 'polyline', 'line', 'use'].includes(node.tagName)) geometry = true;
    for (const child of node.childNodes || []) visit(child, depth + 1);
  };
  visit(root);
  if (!geometry) throw new Error('Empty icon');
  root.attrs = root.attrs.filter(({ name }) => !['width', 'height'].includes(name));
  return serialize(fragment).trim();
}