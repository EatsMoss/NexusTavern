import { MACRO_CATALOG } from './macroCatalog.js';

/** Finds an unfinished macro name at a collapsed caret, including nested expressions. */
export function findMacroCompletion(text, start, end = start) {
  text = String(text ?? '');
  if (!Number.isInteger(start) || start < 0 || start > text.length || start !== end) return null;
  const stack = [];
  for (let index = 0; index < start - 1; index += 1) {
    const pair = text.slice(index, index + 2);
    if (pair === '{{') {
      stack.push(index);
      index += 1;
      if (/^\s*\/\//.test(text.slice(index + 1))) {
        const close = text.indexOf('}}', index + 1);
        if (close < 0 || close + 2 > start) return null;
        stack.pop();
        index = close + 1;
      }
    } else if (pair === '}}') {
      stack.pop();
      index += 1;
    }
  }
  if (!stack.length) return null;
  const from = stack[stack.length - 1];
  const prefix = text.slice(from + 2, start);
  if (!/^\s*[a-z]*$/i.test(prefix)) return null;
  const tail = text.slice(start).match(/^[a-z]*/i)[0];
  return { from, to: start + tail.length, query: prefix.trim().toLowerCase() };
}

export function getMacroSuggestions(query = '') {
  const normalized = String(query).trim().toLowerCase();
  return MACRO_CATALOG.filter((entry) => entry.name.toLowerCase().startsWith(normalized));
}

/** Returns an edit and caret offset, leaving existing arguments and surrounding text intact. */
export function applyMacroCompletion(text, completion, entry) {
  text = String(text ?? '');
  const suffix = text.slice(completion.to);
  const hasArguments = /^\s*:/.test(suffix);
  const closingLength = suffix.startsWith('}}') ? 2 : suffix.startsWith('}') ? 1 : 0;
  const argument = entry.requiresArgument && !hasArguments ? (entry.name === '//' ? ' ' : '::') : '';
  const inserted = `{{${entry.name}${argument}${hasArguments ? '' : '}}'}`;
  const next = text.slice(0, completion.from) + inserted + suffix.slice(hasArguments ? 0 : closingLength);
  const caret = completion.from + inserted.length - (argument ? 2 : 0);
  return { text: next, start: caret, end: caret };
}