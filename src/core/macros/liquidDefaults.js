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

let registeredLiquidRenderer = null;

export function registerLiquidRenderer(fn) {
  registeredLiquidRenderer = typeof fn === 'function' ? fn : null;
}

export function renderLiquidTemplateIfLoaded(template, context = {}) {
  if (typeof registeredLiquidRenderer === 'function') {
    return registeredLiquidRenderer(template, context);
  }
  return { ok: false, output: String(template ?? ''), error: 'LiquidJS engine not loaded' };
}
