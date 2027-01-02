import { Liquid } from 'liquidjs';
import {
  DEFAULT_GROUP_LIQUID_TEMPLATES,
  DEFAULT_LIQUID_TEMPLATE_SETTINGS,
  normalizeLiquidTemplateSettings,
  registerLiquidRenderer,
} from './liquidDefaults.js';

export {
  DEFAULT_GROUP_LIQUID_TEMPLATES,
  DEFAULT_LIQUID_TEMPLATE_SETTINGS,
  normalizeLiquidTemplateSettings,
};

/**
 * Single module-level LiquidJS engine shared across server prompt compilation
 * and client template validation/preview. Never instantiated inside React components.
 */
const liquidEngine = new Liquid({
  strictVariables: false,
  strictFilters: false,
  lenientIf: true,
  greedy: false,
});

const LIQUID_TAG_RE = /\{%-?[\s\S]*?-?%\}/;
const LIQUID_EXPR_RE = /\{\{-?\s*(?:[a-zA-Z_][\w]*\.[a-zA-Z_][\w]*|[^}]*\|[^}]*)\s*-?\}\}/;

// ST-only macro syntax that LiquidJS should never try to parse (colons, comments, directives).
const ST_ONLY_MACRO_RE = /\{\{(?:\/\/|[a-zA-Z_][\w]*\s*:|trim|original|newline|space|noop)[\s\S]*?\}\}/gi;

/**
 * Fast check for whether a prompt string uses LiquidJS tags or filter/property expressions.
 */
export function hasLiquidSyntax(text) {
  const str = String(text || '');
  if (!str) return false;
  return LIQUID_TAG_RE.test(str) || LIQUID_EXPR_RE.test(str);
}

/**
 * Safely evaluates a LiquidJS template while preserving SillyTavern-only `{{...}}` macros
 * (such as `{{random::a::b}}`, `{{setvar::...}}`, `{{// comment}}`, `{{original}}`).
 *
 * @param {string} template
 * @param {object} context
 * @returns {{ ok: boolean, output: string, error: string | null }}
 */
export function renderLiquidTemplateSafe(template, context = {}) {
  const source = String(template ?? '');
  if (!source) return { ok: true, output: '', error: null };

  const preserved = [];
  const shielded = source.replace(ST_ONLY_MACRO_RE, (match) => {
    const token = `__NEXUS_ST_MACRO_${preserved.length}__`;
    preserved.push(match);
    return token;
  });

  try {
    let rendered = String(liquidEngine.parseAndRenderSync(shielded, context || {}));
    if (preserved.length > 0) {
      rendered = rendered.replace(/__NEXUS_ST_MACRO_(\d+)__/g, (_m, idx) => preserved[Number(idx)] ?? '');
    }
    return { ok: true, output: rendered, error: null };
  } catch (err) {
    return {
      ok: false,
      output: source,
      error: err?.message || 'LiquidJS template syntax error',
    };
  }
}

/**
 * Validates a LiquidJS template string without throwing.
 */
export function validateLiquidTemplate(template) {
  const source = String(template ?? '');
  if (!source.trim()) return { ok: true, error: null };
  try {
    liquidEngine.parse(source);
    return { ok: true, error: null };
  } catch (err) {
    return { ok: false, error: err?.message || 'Invalid LiquidJS syntax' };
  }
}

registerLiquidRenderer(renderLiquidTemplateSafe);
