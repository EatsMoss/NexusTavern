import { findMacroEnd, parseMacroExpression } from './macroParser.js';
import { isVariableMacro, resolveVariableMacro } from './macroVariables.js';
import { resolveRandomMacro } from './macroRandom.js';
import { resolveValueMacro } from './macroValues.js';

const MAX_DEPTH = 32;
const MAX_EVALUATIONS = 10000;

/** Evaluates classic macros left-to-right, sharing explicit state across prompt segments. */
export function resolveMacros(input, context = {}) {
  const ctx = {
    ...context,
    variables: context.variables || new Map(),
    globalVariables: context.globalVariables || new Map(),
    now: context.now instanceof Date ? context.now : new Date(),
  };
  let evaluations = 0;

  function expand(inputText, depth = 0, active = new Set()) {
    const text = String(inputText ?? '');
    if (depth >= MAX_DEPTH) return text;
    let output = '';
    let cursor = 0;
    let trimNext = false;
    while (cursor < text.length) {
      const start = text.indexOf('{{', cursor);
      if (start < 0) {
        output += trimNext ? text.slice(cursor).replace(/^(?:\r?\n)+/, '') : text.slice(cursor);
        break;
      }
      const literal = text.slice(cursor, start);
      output += trimNext ? literal.replace(/^(?:\r?\n)+/, '') : literal;
      if (literal) trimNext = false;
      const end = findMacroEnd(text, start);
      if (end < 0 || evaluations >= MAX_EVALUATIONS) { output += text.slice(start); break; }
      const full = text.slice(start, end);
      const expression = text.slice(start + 2, end - 2);
      cursor = end;
      if (/^\s*\/\//.test(expression)) continue;
      const parsed = parseMacroExpression(expression);
      if (!parsed || active.has(full)) { output += full; continue; }
      if (parsed.name === 'trim') {
        output = output.replace(/(?:\r?\n)+$/, '');
        trimNext = true;
        continue;
      }
      evaluations += 1;
      if (ctx.readOnly && isVariableMacro(parsed.name) && !/^(get|has)/.test(parsed.name)) continue;
      const args = parsed.args.map((value) => expand(value, depth + 1, active));
      let value;
      if (isVariableMacro(parsed.name)) value = resolveVariableMacro(parsed.name, args, ctx);
      else if (['random', 'pick', 'roll'].includes(parsed.name)) {
        value = resolveRandomMacro(parsed.name, args, ctx, start, parsed.separator);
      } else value = resolveValueMacro(parsed.name, args, ctx);
      if (value === undefined) { output += full; continue; }
      const nextActive = new Set(active);
      nextActive.add(full);
      output += expand(value, depth + 1, nextActive);
    }
    return output;
  }

  return expand(input).replace(/<(USER|BOT|CHAR|GROUP|CHARIFNOTGROUP)>/gi, (_full, key) =>
    resolveValueMacro(key.toLowerCase() === 'bot' ? 'char' : key.toLowerCase(), [], ctx));
}