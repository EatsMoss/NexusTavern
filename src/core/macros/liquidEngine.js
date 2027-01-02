import { Liquid } from 'liquidjs';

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

export const DEFAULT_GROUP_LIQUID_TEMPLATES = Object.freeze({
  description: `{%- assign valid_chars = characters | where_exp: "c", "c.description != blank" -%}
{%- if valid_chars.size > 0 -%}
<Characters_descriptions>
{% if settings.subprompts %}
### This section contains characters descriptions. The AI should accurately convey the original descriptions provided by the system.
{% endif -%}
{%- for c in valid_chars -%}
{%- assign name = c.name | default: c.id -%}
#{{ name }}
<{{ name }}>
{{ c.description | strip }}
</{{ name }}>
- - -
{% endfor -%}
</Characters_descriptions>
{%- endif -%}`,

  personality: `{%- assign valid_chars = characters | where_exp: "c", "c.personality != blank" -%}
{%- if valid_chars.size > 0 -%}
<Characters_personalities>
{% if settings.subprompts %}
### This section contains characters personalities.
{% endif -%}
{%- for c in valid_chars -%}
{%- assign name = c.name | default: c.id -%}
#{{ name }}
<{{ name }}>
{{ c.personality | strip }}
</{{ name }}>
- - -
{% endfor -%}
</Characters_personalities>
{%- endif -%}`,

  scenario: `{%- if scenario_override != blank -%}
{{ scenario_override | strip }}
{%- else -%}
{%- assign valid_chars = characters | where_exp: "c", "c.scenario != blank" -%}
{%- if valid_chars.size > 0 -%}
<Characters_Scenarios>
{% if settings.subprompts %}
### [Story buildup and other miscellaneous information.]
{% endif -%}
{%- for c in valid_chars -%}
{%- assign name = c.name | default: c.id -%}
#{{ name }}
<{{ name }}>
{{ c.scenario | strip }}
</{{ name }}>
- - -
{% endfor -%}
</Characters_Scenarios>
{%- endif -%}
{%- endif -%}`,

  examples: `{%- unless settings.exclude_examples -%}
{%- assign valid_chars = characters | where_exp: "c", "c.mes_example != blank" -%}
{%- if valid_chars.size > 0 -%}
<START>
<Characters_MessagesExamples>
{% if settings.subprompts %}
### [The information within <Characters_MessagesExamples> is not to be taken literally as what happens within the current story.]
{% endif -%}
{%- for c in valid_chars -%}
{%- assign name = c.name | default: c.id -%}
#{{ name }}
<{{ name }}>
{{ c.mes_example | strip }}
</{{ name }}>
- - -
{% endfor -%}
</Characters_MessagesExamples>
{%- endif -%}
{%- endunless -%}`,
});

export const DEFAULT_LIQUID_TEMPLATE_SETTINGS = Object.freeze({
  enabled: false,
  evaluateGlobalPrompts: true,
  groupTemplates: { ...DEFAULT_GROUP_LIQUID_TEMPLATES },
});

export function normalizeLiquidTemplateSettings(raw = null) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const rawGrp = src.groupTemplates && typeof src.groupTemplates === 'object' ? src.groupTemplates : {};
  const pickTpl = (key) =>
    typeof rawGrp[key] === 'string' && rawGrp[key].trim().length > 0
      ? rawGrp[key]
      : DEFAULT_GROUP_LIQUID_TEMPLATES[key];

  return {
    enabled: Boolean(src.enabled),
    evaluateGlobalPrompts:
      typeof src.evaluateGlobalPrompts === 'boolean' ? src.evaluateGlobalPrompts : true,
    groupTemplates: {
      description: pickTpl('description'),
      personality: pickTpl('personality'),
      scenario: pickTpl('scenario'),
      examples: pickTpl('examples'),
    },
  };
}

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
