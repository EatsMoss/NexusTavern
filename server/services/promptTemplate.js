import { createMacroResolver } from './macroResolver.js';
import defaultEngine from './templates/liquid.js';

const limits = Object.freeze({
  sourceChars: 128 * 1024,
  outputChars: 2 * 1024 * 1024,
  memory: 4 * 1024 * 1024,
  renderMs: 250,
});

/**
 * Render only the supplied source. Treat scope and macro results as data.
 * Adapters enforce time and allocation limits inside their own runtime.
 * @callback PromptEngine
 * @param {{
 *   source: string,
 *   scope: ReturnType<typeof import('./templates/context.js').createPromptContext>['scope'],
 *   macros: ReturnType<typeof createMacroResolver>,
 *   limits: typeof limits
 * }} request
 * @returns {string}
 */

/** @param {PromptEngine} [engine] */
export function renderPrompt(source, scope, context, engine = defaultEngine) {
  const text = String(source ?? '');
  if (text.length > limits.sourceChars) {
    throw new RangeError('Prompt template exceeds the character limit');
  }

  const result = engine({
    source: text,
    scope: { ...scope },
    macros: createMacroResolver(context),
    limits,
  });
  if (typeof result !== 'string') {
    throw new TypeError('A prompt engine must return a string synchronously');
  }
  if (result.length > limits.outputChars) {
    throw new RangeError('Prompt output exceeds the character limit');
  }
  return result;
}
