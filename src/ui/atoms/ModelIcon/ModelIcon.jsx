import React, { useEffect, useId, useMemo, useSyncExternalStore } from 'react';
import DOMPurify from 'dompurify';
import {
  getModelIconSnapshot,
  getModelIconServerSnapshot,
  isBundledModelIconsSettled,
  subscribeModelIcons,
} from '../../../core/models/modelIconRuntime.js';
import './ModelIcon.css';

const GENERIC_ICON_MODULES = import.meta.glob('./icons/generic.svg', {
  query: '?raw',
  import: 'default',
  eager: true,
});
const genericSvg = Object.values(GENERIC_ICON_MODULES)[0] || '';

const RAW_ICON_LOADERS = import.meta.glob(['./icons/*.svg', '!./icons/generic.svg'], {
  query: '?raw',
  import: 'default',
});

const RAW_ICON_LOADER_BY_KEY = Object.entries(RAW_ICON_LOADERS).reduce((acc, [filePath, loader]) => {
  const match = filePath.match(/\/([^/]+)\.svg$/i);
  if (match && typeof loader === 'function') {
    acc[match[1].toLowerCase()] = loader;
  }
  return acc;
}, {});

let localIconsSnapshot = { generic: genericSvg };
const RAW_ICON_PENDING = new Set();
const localIconListeners = new Set();

function subscribeLocalIcons(listener) {
  localIconListeners.add(listener);
  return () => localIconListeners.delete(listener);
}
function getLocalIconsSnapshot() {
  return localIconsSnapshot;
}
function requestLocalIcon(iconKey) {
  if (!iconKey || localIconsSnapshot[iconKey] || RAW_ICON_PENDING.has(iconKey)) return;
  const loader = RAW_ICON_LOADER_BY_KEY[iconKey];
  if (!loader) return;
  RAW_ICON_PENDING.add(iconKey);
  void loader()
    .then((rawSvg) => {
      if (typeof rawSvg === 'string') {
        localIconsSnapshot = { ...localIconsSnapshot, [iconKey]: rawSvg };
        for (const listener of localIconListeners) listener();
      }
    })
    .catch(() => {})
    .finally(() => {
      RAW_ICON_PENDING.delete(iconKey);
    });
}

const NORMALIZED_SVG_CACHE = new Map();

const LOBE_ICON_ALIASES = {
  makersuite: 'gemini', mistralai: 'mistral', llamacpp: 'meta', '01ai': 'yi', novel: 'novelai',
  azure_openai: 'azure', togetherai: 'together', fireworks: 'fireworks', kimi: 'kimi',
};

function getRawIcon(iconKey, catalog, color, localIcons = localIconsSnapshot) {
  const key = LOBE_ICON_ALIASES[iconKey] || iconKey;
  return (color && catalog[`${key}-color`]) || catalog[key] || localIcons[iconKey] || localIcons.generic;
}

function getNormalizedSvgTemplate(iconKey, catalog, color, localIcons = localIconsSnapshot) {
  const resolvedKey = iconKey;
  const raw = getRawIcon(iconKey, catalog, color, localIcons);
  const cacheKey = `${resolvedKey}:${color ? 'color' : 'mono'}`;
  const cached = NORMALIZED_SVG_CACHE.get(cacheKey);
  if (cached?.raw === raw) {
    return cached.svg;
  }

  let svg = String(raw || '');

  svg = svg
    .replace(/<\?xml[\s\S]*?\?>/gi, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .trim();

  svg = svg.replace(/<svg\b([^>]*)>/i, (_, attrs) => {
    let cleaned = attrs
      .replace(/\s(?:width|height|x|y|class|data-inject-url)="[^"]*"/gi, '')
      .replace(/\s(?:inkscape|sodipodi):[a-z0-9_-]+="[^"]*"/gi, '');
    if (!color) cleaned = cleaned.replace(/\sfill="[^"]*"/gi, '');
    return `<svg${cleaned}${/\sfill=/.test(cleaned) ? '' : ' fill="currentColor"'} focusable="false" aria-hidden="true">`;
  });

  svg = svg
    .replace(/<sodipodi:namedview[\s\S]*?(?:\/>|<\/sodipodi:namedview>)/gi, '')
    .replace(/\sfill=""/gi, '');

  if (resolvedKey === 'openrouter') {
    svg = svg.replace(
      /<path\b([^>]*\bstroke-width="90"[^>]*)>/gi,
      '<path$1 fill="none" stroke="currentColor">',
    );
  }

  if (!color) svg = svg
    .replace(
      /\bfill="black"/gi,
      'fill="var(--bb-page-card-bg, var(--md-sys-color-surface-container))"',
    )
    .replace(
      /fill:#ffffff/gi,
      'fill:var(--bb-page-card-bg, var(--md-sys-color-surface-container))',
    );

  const sanitized =
    typeof window !== 'undefined'
      ? DOMPurify.sanitize(svg, {
          USE_PROFILES: { svg: true, svgFilters: true },
          ADD_TAGS: ['use'],
          ADD_ATTR: [
            'xlink:href',
            'href',
            'clip-path',
            'fill-rule',
            'clip-rule',
            'preserveAspectRatio',
            'viewBox',
          ],
        })
      : svg;

  NORMALIZED_SVG_CACHE.set(cacheKey, { raw, svg: sanitized });
  return sanitized;
}

function scopeSvgIds(svgMarkup, instanceSuffix) {
  if (!svgMarkup || !instanceSuffix) return svgMarkup;
  const ids = [];
  svgMarkup.replace(/\bid="([^"]+)"/g, (_, id) => {
    ids.push(id);
    return _;
  });
  if (ids.length === 0) return svgMarkup;

  let scoped = svgMarkup;
  for (const id of ids) {
    const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const nextId = `${id}_${instanceSuffix}`;
    scoped = scoped
      .replace(new RegExp(`\\bid="${escaped}"`, 'g'), `id="${nextId}"`)
      .replace(new RegExp(`url\\(#${escaped}\\)`, 'g'), `url(#${nextId})`)
      .replace(new RegExp(`href="#${escaped}"`, 'g'), `href="#${nextId}"`);
  }
  return scoped;
}

const API_ICON_ALIASES = {
  anthropic: 'claude',
  google: 'makersuite',
  'google-ai': 'makersuite',
  'vertex-ai': 'vertexai',
  mistral: 'mistralai',
  ooba: 'textgenerationwebui',
  kobold: 'koboldcpp',
  horde: 'koboldhorde',
  novelai: 'novel',
  'open-router': 'openrouter',
  llama: 'llamacpp',
  yi: '01ai',
  zhipu: 'zai',
  glm: 'zai',
  kimi: 'moonshot',
};

export function inferModelFamily(modelId = '', api = '', catalog = getModelIconSnapshot()) {
  const s = String(modelId || '').trim().toLowerCase();
  const a = String(api || '').trim().toLowerCase();

  if (s) {
    if (s.includes('claude') || s.includes('anthropic')) return 'claude';
    if (s.includes('gemma')) return 'gemma';
    if (s.includes('gemini') || s.includes('learnlm')) return 'makersuite';
    if (s.includes('palm') || s.includes('bison')) return 'palm';
    if (s.includes('deepseek')) return 'deepseek';
    if (
      s.includes('gpt-') ||
      s.includes('gpt4') ||
      s.includes('chatgpt') ||
      /(?:^|\/|:)o[134](?:[-/]|$)/.test(s) ||
      s.startsWith('openai/')
    ) {
      return 'openai';
    }
    if (s.includes('grok') || s.includes('x-ai/') || s.startsWith('xai/')) return 'xai';
    if (
      s.includes('mistral') ||
      s.includes('mixtral') ||
      s.includes('pixtral') ||
      s.includes('codestral') ||
      s.includes('ministral') ||
      s.includes('magistral') ||
      s.includes('devstral')
    ) {
      return 'mistralai';
    }
    if (s.includes('kimi')) return 'kimi';
    if (s.includes('moonshot')) return 'moonshot';
    if (s.includes('qwen') || s.includes('qwq')) return 'qwen';
    if (
      s.includes('glm') ||
      s.includes('chatglm') ||
      s.includes('zhipu') ||
      s.startsWith('z-ai/') ||
      s.startsWith('zai/')
    ) {
      return 'zai';
    }
    if (s.includes('command') || s.includes('cohere') || s.includes('aya-')) return 'cohere';
    if (s.includes('sonar') || s.includes('perplexity') || s.includes('r1-1776')) return 'perplexity';
    if (s.includes('yi-') || s.includes('01-ai/')) return '01ai';
    if (s.includes('jamba') || s.includes('jurassic') || s.includes('ai21')) return 'ai21';
    if (s.includes('kayra') || s.includes('erato') || s.includes('clio')) return 'novel';
    if (s.includes('llama')) return 'llamacpp';
    // Brand keys from the complete catalog, including newly downloaded brands.
    const keys = Object.keys(catalog).filter((key) => !key.endsWith('-color')).sort((left, right) => right.length - left.length);
    const segments = s.split(/[^a-z0-9-]+/);
    const match = keys.find((key) => segments.some((segment) => segment === key || segment.startsWith(`${key}-`)));
    if (match) return match;
  }

  if (a) {
    const aliased = API_ICON_ALIASES[a];
    if (aliased && RAW_ICON_LOADER_BY_KEY[aliased]) return aliased;
    if (catalog[a] || RAW_ICON_LOADER_BY_KEY[a]) return a;
  }

  return 'generic';
}

export const AVAILABLE_MODEL_ICONS = ['generic', ...Object.keys(RAW_ICON_LOADER_BY_KEY)].sort();

export function ModelIcon({
  model = '',
  api = '',
  icon = '',
  color = false,
  size = 15,
  className = '',
  style,
}) {
  const rawUid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const catalog = useSyncExternalStore(subscribeModelIcons, getModelIconSnapshot, getModelIconServerSnapshot);
  const localIcons = useSyncExternalStore(subscribeLocalIcons, getLocalIconsSnapshot, getLocalIconsSnapshot);
  const resolvedKey = useMemo(() => {
    const explicit = String(icon || '').trim().toLowerCase();
    if (explicit && (catalog[explicit] || RAW_ICON_LOADER_BY_KEY[explicit] || localIcons[explicit])) return explicit;
    if (explicit && API_ICON_ALIASES[explicit]) return API_ICON_ALIASES[explicit];
    return inferModelFamily(model, api, catalog);
  }, [icon, model, api, catalog, localIcons]);

  const needsLocalIcon = useMemo(() => {
    if (!isBundledModelIconsSettled()) return false;
    const key = LOBE_ICON_ALIASES[resolvedKey] || resolvedKey;
    const hasCatalog = Boolean((color && catalog[`${key}-color`]) || catalog[key]);
    return !hasCatalog && Boolean(RAW_ICON_LOADER_BY_KEY[resolvedKey]) && !localIcons[resolvedKey];
  }, [resolvedKey, catalog, color, localIcons]);

  useEffect(() => {
    if (needsLocalIcon) {
      requestLocalIcon(resolvedKey);
    }
  }, [needsLocalIcon, resolvedKey]);

  const svgHtml = useMemo(() => {
    const base = getNormalizedSvgTemplate(resolvedKey, catalog, color, localIcons);
    return scopeSvgIds(base, rawUid);
  }, [resolvedKey, rawUid, catalog, color, localIcons]);

  return (
    <span
      aria-hidden="true"
      data-model-icon={resolvedKey}
      data-model-icon-variant={color && catalog[`${LOBE_ICON_ALIASES[resolvedKey] || resolvedKey}-color`] ? 'color' : 'mono'}
      className={`bb-model-icon bb-model-icon--${resolvedKey} ${className}`.trim()}
      style={{ width: size, height: size, ...style }}
      dangerouslySetInnerHTML={{ __html: svgHtml }}
    />
  );
}
