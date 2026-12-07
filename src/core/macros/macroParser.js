/** Parses classic macro arguments without splitting nested macro expressions. */
export function parseMacroExpression(expression) {
  const match = expression.trim().match(/^([a-z][a-z0-9_]*)\s*(?:(::|:)|\s+)?([\s\S]*)$/i);
  if (!match) return null;
  const name = match[1].toLowerCase();
  const separator = match[2] || '';
  const raw = match[3];
  if (!raw && !separator) return { name, args: [], separator };
  const args = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < raw.length; i += 1) {
    if (raw.startsWith('{{', i)) { depth += 1; i += 1; }
    else if (raw.startsWith('}}', i)) { depth -= 1; i += 1; }
    else if (depth === 0 && raw.startsWith('::', i)) {
      args.push(raw.slice(start, i));
      start = i + 2;
      i += 1;
    }
  }
  args.push(raw.slice(start));
  return { name, args, separator };
}

/** Finds a balanced macro boundary; comments deliberately treat their body as literal. */
export function findMacroEnd(text, start) {
  if (/^\{\{\s*\/\//.test(text.slice(start))) {
    const end = text.indexOf('}}', start + 2);
    return end < 0 ? -1 : end + 2;
  }
  let depth = 1;
  for (let i = start + 2; i < text.length - 1; i += 1) {
    if (text.startsWith('{{', i)) { depth += 1; i += 1; }
    else if (text.startsWith('}}', i)) {
      depth -= 1;
      if (depth === 0) return i + 2;
      i += 1;
    }
  }
  return -1;
}