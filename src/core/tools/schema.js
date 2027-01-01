const encoder = new TextEncoder();
const invalid = () => { throw new Error('Invalid tool schema or arguments'); };
const reserved = new Set(['__proto__', 'constructor', 'prototype']);
const keywords = new Set(['type', 'properties', 'required', 'additionalProperties', 'items', 'enum',
  'description', 'minLength', 'maxLength', 'minimum', 'maximum', 'minItems', 'maxItems']);

/** Bounded JSON Schema subset, intentionally no refs, patterns, coercion or executable validators. */
export function validateToolSchema(raw) {
  let nodes = 0;
  function visit(schema, depth) {
    if (++nodes > 256 || depth > 8 || !schema || Object.getPrototypeOf(schema) !== Object.prototype
      || Object.keys(schema).some((key) => !keywords.has(key))
      || !['object', 'array', 'string', 'number', 'integer', 'boolean'].includes(schema.type)) invalid();
    if (schema.description !== undefined && (typeof schema.description !== 'string' || schema.description.length > 2048)) invalid();
    if (schema.enum !== undefined && (!Array.isArray(schema.enum) || !schema.enum.length || schema.enum.length > 64
      || schema.enum.some((value) => value === null || !['string', 'number', 'boolean'].includes(typeof value)))) invalid();
    for (const key of ['minLength', 'maxLength', 'minItems', 'maxItems']) {
      if (schema[key] !== undefined && (!Number.isSafeInteger(schema[key]) || schema[key] < 0 || schema[key] > 65536)) invalid();
    }
    for (const key of ['minimum', 'maximum']) if (schema[key] !== undefined && !Number.isFinite(schema[key])) invalid();
    for (const [min, max] of [['minLength', 'maxLength'], ['minItems', 'maxItems'], ['minimum', 'maximum']]) {
      if (schema[min] !== undefined && schema[max] !== undefined && schema[min] > schema[max]) invalid();
    }
    if (schema.type === 'object') {
      if (!schema.properties || Object.getPrototypeOf(schema.properties) !== Object.prototype
        || Object.keys(schema.properties).length > 64 || schema.additionalProperties !== false
        || !Array.isArray(schema.required) || new Set(schema.required).size !== schema.required.length
        || schema.required.some((key) => !Object.hasOwn(schema.properties, key))) invalid();
      for (const [key, child] of Object.entries(schema.properties)) {
        if (reserved.has(key) || !/^[a-zA-Z_][a-zA-Z0-9_-]{0,63}$/.test(key)) invalid();
        visit(child, depth + 1);
      }
    } else if (schema.type === 'array') {
      if (!Number.isSafeInteger(schema.maxItems) || schema.maxItems > 256) invalid();
      visit(schema.items, depth + 1);
    }
  }
  if (raw?.type !== 'object') invalid();
  visit(raw, 0);
  if (encoder.encode(JSON.stringify(raw)).byteLength > 32768) invalid();
  return structuredClone(raw);
}

export function validateToolArguments(schema, raw) {
  function visit(rule, value, depth) {
    if (depth > 8 || rule.enum && !rule.enum.includes(value)) invalid();
    switch (rule.type) {
      case 'object':
        if (!value || Object.getPrototypeOf(value) !== Object.prototype
          || Object.keys(value).some((key) => !Object.hasOwn(rule.properties, key))
          || rule.required.some((key) => !Object.hasOwn(value, key))) invalid();
        for (const [key, child] of Object.entries(value)) visit(rule.properties[key], child, depth + 1);
        break;
      case 'array':
        if (!Array.isArray(value) || value.length < (rule.minItems ?? 0) || value.length > rule.maxItems) invalid();
        value.forEach((item) => visit(rule.items, item, depth + 1)); break;
      case 'string':
        if (typeof value !== 'string' || value.length < (rule.minLength ?? 0) || value.length > (rule.maxLength ?? 65536)) invalid(); break;
      case 'number': case 'integer':
        if (!Number.isFinite(value) || rule.type === 'integer' && !Number.isSafeInteger(value)
          || value < (rule.minimum ?? -Infinity) || value > (rule.maximum ?? Infinity)) invalid(); break;
      case 'boolean': if (typeof value !== 'boolean') invalid(); break;
      default: invalid();
    }
  }
  if (encoder.encode(JSON.stringify(raw)).byteLength > 65536) invalid();
  visit(schema, raw, 0); return structuredClone(raw);
}
