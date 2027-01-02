import { Context, Liquid } from 'liquidjs';
import { filters } from './filters.js';
import { templateVariables } from './variables.js';

const sourceLimit = 128 * 1024;
const outputLimit = 2 * 1024 * 1024;

const liquid = new Liquid({
  templates: Object.create(null),
  ownPropertyOnly: true,
  strictVariables: true,
  strictFilters: true,
  parseLimit: sourceLimit,
  memoryLimit: 4 * 1024 * 1024,
  renderLimit: 250,
  // Charge repeated interpolations, including those inside capture blocks.
  outputEscape(value) {
    const { outputEscape } = this.context.getRegister('template');
    const result = outputEscape ? outputEscape(value) : value;
    if (typeof result === 'string') {
      if (result.length > outputLimit) throw new RangeError('Output limit exceeded');
      this.context.memoryLimit.use(result.length);
    }
    return result;
  },
});

// Only the caller supplies source. File tags and escape bypasses are disabled.
for (const tag of ['include', 'render', 'layout']) delete liquid.tags[tag];
delete liquid.filters.raw;
for (const [name, filter] of Object.entries(filters)) {
  liquid.registerFilter(name, filter);
}

export function renderTemplate(source, data = {}, options = {}) {
  const text = String(source ?? '');
  if (text.length > sourceLimit) throw new RangeError('Template limit exceeded');
  if (!text.includes('{{') && !text.includes('{%')) return text;

  const nodes = liquid.parse(text);
  const scope = templateVariables(data);
  const ctx = new Context(scope, liquid.options, { sync: true }, { liquid });
  // Registers keep callbacks and mutable state outside the Liquid namespace.
  const state = {
    data,
    outputEscape: options.outputEscape,
    writable: Boolean(options.commit),
    changed: false,
  };
  ctx.setRegister('template', state);
  const result = liquid.renderSync(nodes, ctx);
  if (result.length > outputLimit) throw new RangeError('Output limit exceeded');

  // A failed template must not commit partial writes to the next preset block.
  if (state.changed) {
    options.commit({
      variables: new Map(Object.entries(scope.variables)),
      globalVariables: new Map(Object.entries(scope.globalVariables)),
    });
  }
  return result;
}

// Keep diagnostics separate from authored text, including identical prefixes.
export function templateResult(source, data) {
  try {
    return { text: renderTemplate(source, data), error: '' };
  } catch (error) {
    return { text: '', error: `Template error: ${error.message}` };
  }
}

export function displayTemplate(source, data) {
  const result = templateResult(source, data);
  return result.error || result.text;
}
