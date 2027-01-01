const OPERATIONS = new Set(['get', 'set', 'add', 'inc', 'dec', 'has', 'delete']);

export function isVariableMacro(name) {
  const match = name.match(/^(get|set|add|inc|dec|has|delete)(global)?var$/);
  return Boolean(match && OPERATIONS.has(match[1]));
}

function read(store, key) {
  return store instanceof Map ? store.get(key) : Object.hasOwn(store, key) ? store[key] : undefined;
}

function write(store, key, value) {
  if (store instanceof Map) store.set(key, value);
  else Object.defineProperty(store, key, { value, writable: true, enumerable: true, configurable: true });
}

export function resolveVariableMacro(name, args, ctx) {
  const [, operation, global] = name.match(/^(get|set|add|inc|dec|has|delete)(global)?var$/);
  const store = global ? ctx.globalVariables : ctx.variables;
  const key = String(args[0] ?? '').trim();
  const current = read(store, key);
  const value = args.slice(1).join('::');
  if (operation === 'get') return String(current ?? '');
  if (operation === 'has') return String(current !== undefined);
  if (operation === 'delete') {
    if (store instanceof Map) store.delete(key);
    else delete store[key];
    return '';
  }
  if (operation === 'set') write(store, key, value);
  else if (operation === 'add') {
    const left = Number(current ?? 0);
    const right = Number(value);
    write(store, key, String(Number.isFinite(left) && Number.isFinite(right)
      ? left + right : `${current ?? ''}${value}`));
  } else {
    const number = Number(current ?? 0);
    const next = (Number.isFinite(number) ? number : 0) + (operation === 'inc' ? 1 : -1);
    write(store, key, String(next));
    return String(next);
  }
  return '';
}