import assert from 'node:assert/strict';
import test from 'node:test';
import { runWorldInfoEngine } from '../src/core/worlds/worldInfoEngine.js';
import { estimateLoreTokens } from '../src/core/worlds/worldInfoModel.js';

function constantEntry(uid, content, extra = {}) {
  return { uid, comment: `Constant ${uid}`, key: [], constant: true, content, order: uid, ...extra };
}

function bigContent(label, tokens) {
  // estimateLoreTokens uses ~3.8 chars per token.
  return `${label} ${'x'.repeat(Math.max(1, Math.round(tokens * 3.8) - label.length - 1))}`;
}

test('constant entries are capped by the reserve instead of bypassing the budget', () => {
  const books = [
    {
      name: 'Delta',
      source: 'global',
      entries: [
        constantEntry(1, bigContent('A', 900)),
        constantEntry(2, bigContent('B', 900)),
        constantEntry(3, bigContent('C', 900)),
      ],
    },
  ];

  const result = runWorldInfoEngine({
    books,
    scanSettings: { contextBudgetPercent: 10 },
    messages: ['hello'],
    maxContextTokens: 2000, // budget = 200 tokens, reserve 15% = 30
  });

  assert.equal(result.budgetTokens, 200);
  assert.equal(result.totalTokens, 0, 'the hard budget holds: nothing fits, nothing is injected');
  assert.equal(result.activated.length, 0);
  assert.equal(result.constantDropped, 3);
  assert.equal(result.overflowTokens, 0);
  assert.ok(
    result.skippedByBudget.every((entry) => ['budget', 'constant-reserve'].includes(entry.reason)),
    'every dropped entry carries a reason for the Live Debugger',
  );
});

test('legacyConstantUnlimited restores the pre-retrieval behaviour on request', () => {
  const books = [
    {
      name: 'Delta',
      source: 'global',
      entries: [
        constantEntry(1, bigContent('A', 900)),
        constantEntry(2, bigContent('B', 900)),
      ],
    },
  ];

  const legacy = runWorldInfoEngine({
    books,
    scanSettings: {
      contextBudgetPercent: 10,
      retrieval: { legacyConstantUnlimited: true },
    },
    messages: ['hello'],
    maxContextTokens: 2000,
  });

  assert.equal(legacy.activated.length, 2);
  assert.equal(legacy.legacyConstantUnlimited, true);
  assert.ok(legacy.totalTokens > legacy.budgetTokens, 'legacy mode over-spends by design');

  const strict = runWorldInfoEngine({
    books,
    scanSettings: { contextBudgetPercent: 10 },
    messages: ['hello'],
    maxContextTokens: 2000,
  });
  assert.ok(strict.totalTokens <= strict.budgetTokens);
});

test('small constant entries keep their guaranteed reserve while keywords fill the rest', () => {
  const small = 'Short constant note.';
  const books = [
    {
      name: 'Delta',
      source: 'global',
      entries: [
        constantEntry(1, small),
        { uid: 2, comment: 'Hero', key: ['hero'], content: 'Hero lore matches.', order: 200 },
        { uid: 3, comment: 'Villain', key: ['villain'], content: 'Villain lore matches.', order: 210 },
      ],
    },
  ];

  const result = runWorldInfoEngine({
    books,
    scanSettings: { contextBudgetPercent: 10, retrieval: { constantReservePercent: 15 } },
    messages: ['hero'],
    maxContextTokens: 2000,
  });

  const titles = result.activated.map((entry) => entry.entry.comment);
  assert.ok(titles.includes('Constant 1'), 'constant keeps its reserved slice');
  assert.ok(titles.includes('Hero'), 'keyword match is packed');
  assert.equal(titles.includes('Villain'), false, 'unmatched keyword entry stays out');
  assert.equal(
    result.totalTokens,
    result.activated.reduce((sum, entry) => sum + estimateLoreTokens(entry.entry.content), 0),
  );
});