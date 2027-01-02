import { resolveDateMacro } from '../macros/macroDates.js';


function repeat(character, count) {
  const size = Number(count);
  if (!Number.isInteger(size) || size < 0 || size > 10000) {
    throw new RangeError('Expected a count between 0 and 10000');
  }
  return character.repeat(size);
}


function dateFilter(name) {
  return function (...args) {
    const { data } = this.context.getRegister('template');
    const value = resolveDateMacro(name, args, data);
    if (value === undefined) throw new RangeError(`Invalid ${name} argument`);
    return value;
  };
}

function variableFilter(operation, field) {
  return function (key, value) {
    const state = this.context.getRegister('template');
    const store = this.context.environments[field];
    const name = String(key);
    const exists = Object.hasOwn(store, name);
    if (operation === 'has') return exists;
    if (!state.writable) throw new Error('Variables are read-only here');

    state.changed = true;
    if (operation === 'delete') {
      delete store[name];
      return '';
    }
    const current = exists ? store[name] : '';
    const number = Number(current);
    const delta = operation === 'inc' ? 1 : -1;
    let next = (Number.isFinite(number) ? number : 0) + delta;
    if (operation === 'add') {
      if (value === undefined) throw new TypeError('Missing value to add');
      next = Number.isFinite(number) && Number.isFinite(Number(value))
        ? number + Number(value) : `${current}${value}`;
    }
    // Define an own key even when the variable name is __proto__.
    Object.defineProperty(store, name, {
      value: String(next), enumerable: true, writable: true, configurable: true,
    });
    return operation === 'add' ? '' : next;
  };
}

export const filters = {

  time: dateFilter('time'),
  datetimeformat: dateFilter('datetimeformat'),
  timeDiff: dateFilter('timediff'),
  newline: (count) => repeat('\n', count),
  space: (count) => repeat(' ', count),
  reverse_text: (value) => Array.from(String(value)).reverse().join(''),
  hasExtension(name) {
    const { data } = this.context.getRegister('template');
    const key = String(name).trim().toLowerCase();
    return data.extensions?.some((v) => v.toLowerCase() === key) ?? false;
  },
  outlet(name) {
    const { data } = this.context.getRegister('template');
    const key = String(name).trim();
    const outlets = data.outlets ?? {};
    return Object.hasOwn(outlets, key) ? outlets[key] : '';
  },
};

for (const op of ['add', 'inc', 'dec', 'delete', 'has']) {
  filters[`${op}var`] = variableFilter(op, 'variables');
  filters[`${op}globalvar`] = variableFilter(op, 'globalVariables');
}
