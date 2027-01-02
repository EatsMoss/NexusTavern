import { PluginExtensionError } from './extensionErrors.js';
import { assertPluginPackageId } from './packageContracts.js';

export const PLUGIN_RICH_HTML_MAX_BYTES = 256 * 1024;
export const PLUGIN_RICH_CSS_MAX_BYTES = 64 * 1024;
const bytes = (value) => new TextEncoder().encode(value).byteLength;
const invalid = () => { throw new PluginExtensionError('PLUGIN_MESSAGE_RENDER_INVALID'); };

export function validatePluginRichMessage(raw) {
  if (!raw || Object.getPrototypeOf(raw) !== Object.prototype
    || Reflect.ownKeys(raw).some((key) => !['html', 'appendHtml', 'prependHtml', 'mode', 'css', 'island'].includes(key)
      || !Object.hasOwn(Object.getOwnPropertyDescriptor(raw, key), 'value'))
    || raw.island !== undefined && typeof raw.island !== 'boolean'
    || raw.mode !== undefined && !['replace', 'append', 'prepend'].includes(raw.mode)
    || ['html', 'appendHtml', 'prependHtml'].some((key) => raw[key] !== undefined
      && (typeof raw[key] !== 'string' || bytes(raw[key]) > PLUGIN_RICH_HTML_MAX_BYTES))
    || raw.css !== undefined && (typeof raw.css !== 'string' || bytes(raw.css) > PLUGIN_RICH_CSS_MAX_BYTES)) invalid();
  const aliases = ['appendHtml', 'prependHtml'].filter((key) => raw[key] !== undefined);
  if (aliases.length > 1 || raw.html !== undefined && aliases.length) invalid();
  const aliasMode = aliases[0] === 'appendHtml' ? 'append' : 'prepend';
  const html = aliases.length ? raw[aliases[0]] : raw.html;
  if (typeof html !== 'string' || aliases.length && raw.mode !== undefined && raw.mode !== aliasMode) invalid();
  return { html, mode: raw.mode ?? (aliases.length ? aliasMode : 'replace'), css: raw.css ?? '',
    ...(raw.island === true ? { island: true } : {}) };
}

export function pluginRichMessageScope(pluginId) {
  assertPluginPackageId(pluginId);
  return `[data-plugin-scope="${pluginId}"]`;
}

const properties = new Set(('color background-color opacity display flex flex-direction flex-wrap flex-grow flex-shrink flex-basis flex-flow '
  + 'align-items align-content align-self justify-content justify-items justify-self place-items place-content place-self gap row-gap column-gap '
  + 'grid-template-columns grid-template-rows grid-column grid-row grid-auto-flow grid-area grid-auto-columns grid-auto-rows '
  + 'width min-width max-width height min-height max-height margin margin-top margin-right margin-bottom margin-left '
  + 'padding padding-top padding-right padding-bottom padding-left border border-width border-style border-color border-radius border-spacing '
  + 'font-size font-weight font-style font-family font-variant font-variant-numeric line-height letter-spacing text-align text-decoration text-transform text-overflow vertical-align white-space overflow-wrap word-break hyphens tab-size '
  + 'box-sizing overflow overflow-x overflow-y fill stroke stroke-width visibility accent-color caret-color '
  + 'position top right bottom left inset z-index background background-image background-size background-position background-repeat background-clip box-shadow text-shadow outline outline-offset '
  + 'border-top border-right border-bottom border-left border-top-left-radius border-top-right-radius border-bottom-left-radius border-bottom-right-radius '
  + 'aspect-ratio object-fit object-position filter backdrop-filter cursor user-select pointer-events list-style table-layout border-collapse empty-cells caption-side scroll-behavior overscroll-behavior '
  + 'transform transform-origin transition transition-property transition-duration transition-timing-function transition-delay').split(' '));

const selectorPart = '(?:[a-z][a-z0-9-]*|\\.[a-zA-Z_][\\w-]*)(?:\\.[a-zA-Z_][\\w-]*|:(?:hover|focus|focus-visible|disabled|active|first-child|last-child)|:nth-child\\(\\s*(?:odd|even|[+-]?\\d+|[+-]?(?:\\d+)?n(?:\\s*[+-]\\s*\\d+)?)\\s*\\))*';
const selectorPattern = new RegExp(`^${selectorPart}(?:(?:\\s*>\\s*|\\s+)${selectorPart})*$`);
const functionsAllowed = new Set(['var', 'calc', 'min', 'max', 'clamp', 'rgb', 'rgba', 'hsl', 'hsla',
  'linear-gradient', 'radial-gradient', 'conic-gradient', 'repeating-linear-gradient', 'repeating-radial-gradient',
  'color-mix', 'translate', 'translatex', 'translatey', 'scale', 'scalex', 'scaley', 'rotate', 'skew',
  'blur', 'brightness', 'contrast', 'drop-shadow', 'saturate', 'opacity', 'cubic-bezier', 'steps',
  'minmax', 'repeat', 'fit-content']);

/** Local widget CSS: scoped class/tag selectors, no global at-rules or resource loading. */
export function scopePluginRichCss(raw, pluginId) {
  const scope = pluginRichMessageScope(pluginId);
  if (typeof raw !== 'string' || bytes(raw) > PLUGIN_RICH_CSS_MAX_BYTES) invalid();
  const css = raw.replace(/\/\*[\s\S]*?\*\//g, '');
  if (/[\\@<\u0000-\u001f]/.test(css.replace(/[\r\n\t]/g, '')) || /\/\*/.test(css)) invalid();
  let output = ''; let offset = 0; let count = 0;
  const rules = /([^{}]+)\{([^{}]*)\}/g;
  for (const rule of css.matchAll(rules)) {
    if (css.slice(offset, rule.index).trim() || ++count > 128) invalid();
    offset = rule.index + rule[0].length;
    const selectors = rule[1].split(',').map((selector) => {
      const value = selector.trim();
      if (!value || value.length > 256
        || !selectorPattern.test(value)) invalid();
      return `${scope} ${value}`;
    });
    if (selectors.length > 16) invalid();
    const declarations = [];
    for (const declaration of rule[2].split(';')) {
      if (!declaration.trim()) continue;
      const colon = declaration.indexOf(':');
      const property = declaration.slice(0, colon).trim().toLowerCase();
      const value = declaration.slice(colon + 1).trim();
      const isCustom = /^--[a-z][a-z0-9-]{0,63}$/.test(property);
      const isFont = property === 'font-family';
      if (colon < 1 || !value || value.length > 512
        || (isFont ? /[!{};:\\<>]/.test(value) : /[!{};:"'\\<>]/.test(value))
        || /(?:url|image|image-set|expression|attr|env|element|paint)\s*\(|(?:https?:|\/\/)/i.test(value)
        || (isFont ? !/^[a-zA-Z0-9_#.,%()+*/\s"'-]+$/.test(value) : !/^[a-zA-Z0-9_#.,%()+*/\s-]+$/.test(value))) invalid();
      const functions = [...value.matchAll(/([a-z-]+)\s*\(/gi)].map((match) => match[1].toLowerCase());
      if (functions.some((name) => !functionsAllowed.has(name))
        || property === 'position' && !/^(?:static|relative|absolute|sticky)$/i.test(value)) invalid();
      if (!properties.has(property) && !isCustom) continue;
      declarations.push(`${property}:${value}`);
    }
    if (declarations.length > 64) invalid();
    if (declarations.length) output += `${selectors.join(',')}{${declarations.join(';')}}`;
  }
  if (css.slice(offset).trim()) invalid();
  return output;
}

export function parsePluginRichAction(action, payload = 'null') {
  if (typeof action !== 'string' || !/^[a-z][a-z0-9_-]{0,63}$/.test(action)
    || typeof payload !== 'string' || bytes(payload) > 4096) invalid();
  let value;
  try { value = JSON.parse(payload); } catch { invalid(); }
  const check = (item, depth) => {
    if (depth > 8) invalid();
    if (item && typeof item === 'object') {
      if (Object.keys(item).length > 64) invalid();
      for (const [key, child] of Object.entries(item)) {
        if (['__proto__', 'constructor', 'prototype'].includes(key)) invalid();
        check(child, depth + 1);
      }
    }
  };
  check(value, 0);
  return { action, payload: value };
}