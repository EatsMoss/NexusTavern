import { MACRO_CATALOG, MACRO_EXAMPLES } from './macroCatalog.js';

/** Finds a Liquid output name or filter name at a collapsed caret. */
export function findMacroCompletion(text, start, end = start) {
  text = String(text ?? '');
  if (!Number.isInteger(start) || start < 0 || start > text.length || start !== end) return null;

  const before = text.slice(0, start);
  let from = -1;
  let filterFrom = -1;
  let quote = '';
  for (let index = 0; index < start; index += 1) {
    const pair = before.slice(index, index + 2);
    const char = before[index];
    if (from < 0) {
      if (pair === '{%') {
        const tag = /^{%-?\s*(raw|comment)\s*-?%}/.exec(before.slice(index));
        const close = tag ? new RegExp(`{%-?\\s*end${tag[1]}\\s*-?%}`, 'g') : /%}/g;
        close.lastIndex = index + (tag?.[0].length ?? 2);
        if (!close.exec(before)) return null;
        index = close.lastIndex - 1;
      } else if (pair === '{{') {
        from = index;
        index += 1;
      }
    } else if (quote) {
      if (char === quote) quote = '';
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (pair === '}}') {
      from = -1;
      filterFrom = -1;
      index += 1;
    } else if (pair === '{{' || pair === '{%') {
      return null;
    } else if (char === '|') {
      filterFrom = index + 1;
    }
  }
  if (from < 0 || quote) return null;

  const prefix = before.slice(filterFrom < 0 ? from + 2 : filterFrom);
  if (!/^\s*(?:[A-Za-z_][\w-]*)?$/.test(prefix)) return null;
  const tail = text.slice(start).match(/^[\w-]*/)[0];
  const to = start + tail.length;
  if (/^\s*::/.test(text.slice(to))) return null;
  const query = prefix.trim();
  return filterFrom < 0 ? { from, to, query } : { from: filterFrom, to, query, filter: true };
}

export function getMacroSuggestions(query = '', filtersOnly = false) {
  const prefix = String(query).trim();
  return MACRO_CATALOG.filter((entry) => entry.name.startsWith(prefix)
    && (!filtersOnly || entry.filter));
}

export function formatMacroSuggestion(entry) {
  return `{{${MACRO_EXAMPLES[entry.name]}}}`;
}

/** Returns a source edit and a collapsed caret. */
export function applyMacroCompletion(text, completion, entry) {
  text = String(text ?? '');
  const { from, to, filter } = completion;
  const suffix = text.slice(to);
  const closing = /^\s*}}?/.exec(suffix)?.[0].length ?? 0;
  const example = MACRO_EXAMPLES[entry.name];
  let inserted;
  let rest = suffix;
  if (filter) {
    const args = entry.requiresArgument
      ? example.slice(example.lastIndexOf(' | ') + 3 + entry.name.length) : '';
    inserted = ` ${entry.name}${/^\s*:/.test(suffix) ? '' : args}`;
    if (closing || !suffix.trim()) {
      inserted += '}}';
      rest = closing ? suffix.slice(closing) : '';
    }
  } else if (!entry.requiresArgument && /^\s*[|.[]/.test(suffix)) {
    inserted = `{{${entry.name}`;
  } else {
    inserted = formatMacroSuggestion(entry);
    rest = suffix.slice(closing);
  }
  const caret = from + inserted.length;
  return { text: text.slice(0, from) + inserted + rest, start: caret, end: caret };
}
