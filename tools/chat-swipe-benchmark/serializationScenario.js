import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { summarize } from './scenario.js';

export function createSerializationMessages(count, textLength) {
  return Array.from({ length: count }, (_, index) => ({
    name: index % 2 ? 'Character' : 'User',
    is_user: index % 2 === 0,
    mes: `Message ${index}: ${'Narrative Привет 世界 {{char}}. '.repeat(Math.ceil(textLength / 28)).slice(0, textLength)}`,
    extra: {
      reasoning: `Reasoning ${index}`,
      attachments: [{ url: `/user/files/fixture-${index}.txt`, name: 'Fixture' }],
      unknown: { nested: [index, true, null] },
    },
    swipe_info: [{ extra: { nexustavern: { continuation: 'a'.repeat(64) } } }],
  }));
}

/** Isolate CPU primitives used by continuation save/load, excluding filesystem I/O. */
export async function measureSerialization({ messages, rounds = 100 }) {
  if (!Array.isArray(messages) || !Number.isInteger(rounds) || rounds < 1) {
    throw new Error('Invalid serialization benchmark configuration');
  }
  const expected = JSON.stringify({ version: 1, messages });
  const reference = crypto.createHash('sha256').update(expected).digest('hex');
  const samples = Object.fromEntries(['stringify', 'hash', 'parse', 'clone', 'cpuTotal'].map((key) => [key, []]));
  for (let index = 0; index < rounds; index += 1) {
    // Yield between samples; do not include scheduling or assertions in phase timings.
    await new Promise((resolve) => setImmediate(resolve));
    let start = performance.now();
    const serialized = JSON.stringify({ version: 1, messages });
    const stringifyMs = performance.now() - start;
    start = performance.now();
    const hash = crypto.createHash('sha256').update(serialized).digest('hex');
    const hashMs = performance.now() - start;
    start = performance.now();
    const restored = JSON.parse(serialized);
    const parseMs = performance.now() - start;
    start = performance.now();
    const clone = structuredClone(messages);
    const cloneMs = performance.now() - start;
    samples.stringify.push(stringifyMs);
    samples.hash.push(hashMs);
    samples.parse.push(parseMs);
    samples.clone.push(cloneMs);
    samples.cpuTotal.push(stringifyMs + hashMs + parseMs);
    assert.equal(serialized, expected);
    assert.equal(hash, reference);
    assert.deepEqual(restored, { version: 1, messages });
    assert.deepEqual(clone, messages);
    if (messages.length) {
      assert.notEqual(restored.messages[0], messages[0]);
      assert.notEqual(clone[0], messages[0]);
    }
  }
  return {
    messages: messages.length,
    bytes: Buffer.byteLength(expected, 'utf8'),
    reference,
    phases: Object.fromEntries(Object.entries(samples).map(([key, values]) => [key, summarize(values)])),
  };
}