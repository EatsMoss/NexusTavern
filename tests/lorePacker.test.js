import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MIN_LORE_BUDGET_TOKENS,
  packLoreBudget,
  resolveLoreBudget,
} from '../src/core/lore/packer.js';

function item(key, tokens, { constant = false, order = 100, score = 0 } = {}) {
  return { key, tokens, isConstant: constant, order, score };
}

test('ignoreBudget Pass 0 accounts for overflow without exempting ordinary constants', () => {
  const result = packLoreBudget({ budgetTokens: 100, constantReservePercent: 100, items: [
    { ...item('exempt', 150, { constant: true }), ignoreBudget: true },
    item('constant', 10, { constant: true }), item('ordinary', 10),
    { ...item('exempt-entry', 20), entry: { ignoreBudget: true } },
  ] });
  assert.deepEqual(result.included.map((row) => row.key), ['exempt', 'exempt-entry']);
  assert.ok(result.included.every((row) => row.admittedBy === 'ignore-budget'));
  assert.equal(result.usedTokens, 170);
  assert.equal(result.overflowTokens, 70);
  assert.equal(result.constantTokens, 150);
  assert.equal(result.skipped.length, 2);
});

test('retention budget respects 12k floor, safety ceiling and explicit cap', () => {
  const halfOfHuge = resolveLoreBudget({
    maxContextTokens: 200000,
    activatedTokens: 150000,
    loreBudgetPercent: 50,
  });
  assert.equal(halfOfHuge.budgetTokens, 75000);
  assert.equal(halfOfHuge.budgetPercent, 50);
  assert.equal(halfOfHuge.autoBudget, false);
  assert.equal(halfOfHuge.safetyCapApplied, false);
  assert.equal(halfOfHuge.capApplied, false);

  // Small activated lore under the 12k floor is not aggressively trimmed.
  const underFloor = resolveLoreBudget({
    maxContextTokens: 128000,
    activatedTokens: 6000,
    loreBudgetPercent: 50,
  });
  assert.equal(underFloor.budgetTokens, 12000);

  const capped = resolveLoreBudget({
    maxContextTokens: 200000,
    activatedTokens: 150000,
    loreBudgetPercent: 50,
    loreBudgetCapTokens: 1500,
  });
  assert.equal(capped.budgetTokens, 1500);
  assert.equal(capped.capApplied, true);

  const tiny = resolveLoreBudget({ maxContextTokens: 100, activatedTokens: 500, loreBudgetPercent: 50 });
  assert.equal(tiny.budgetTokens, 70);
  assert.equal(resolveLoreBudget({ maxContextTokens: 50, activatedTokens: 500 }).budgetTokens, MIN_LORE_BUDGET_TOKENS);
});

test('auto retention stays consistent across large contexts and yields to context safety ceiling on small contexts', () => {
  // 150k activated lore at Auto (50%) -> 75,000 tokens identically on 128k, 200k, and 1M contexts.
  for (const maxContextTokens of [131072, 200000, 1000000]) {
    const resolved = resolveLoreBudget({ maxContextTokens, activatedTokens: 150000, loreBudgetPercent: 0 });
    assert.equal(resolved.autoBudget, true);
    assert.equal(resolved.budgetPercent, 50);
    assert.equal(resolved.budgetTokens, 75000);
    assert.equal(resolved.safetyCapApplied, false);
  }

  // On 32k context, the 70% safety ceiling protects chat history (32768 * 0.70 = 22937).
  const smallCtx = resolveLoreBudget({ maxContextTokens: 32768, activatedTokens: 150000, loreBudgetPercent: 0 });
  assert.equal(smallCtx.safetyCapApplied, true);
  assert.equal(smallCtx.budgetTokens, 22937);

  // Without activatedTokens (settings UI preview), returns the safety ceiling bounded by any hard cap.
  const preview = resolveLoreBudget({
    maxContextTokens: 15384,
    loreBudgetPercent: 50,
    loreBudgetCapTokens: 600,
  });
  assert.equal(preview.autoBudget, false);
  assert.equal(preview.budgetPercent, 50);
  assert.equal(preview.budgetTokens, 600);
  assert.equal(preview.capApplied, true);
});

test('constant entries no longer bypass the hard budget', () => {
  const result = packLoreBudget({
    items: [
      item('constant-1', 300, { constant: true, order: 10 }),
      item('constant-2', 300, { constant: true, order: 20 }),
      item('constant-3', 300, { constant: true, order: 30 }),
      item('keyword', 200, { order: 40, score: 5 }),
    ],
    budgetTokens: 700,
    constantReservePercent: 20,
  });

  // Reserve is 20% of 700 = 140 tokens: 300-token constants cannot claim it, so the
  // relevant keyword goes first and a single constant is admitted from the leftover.
  assert.deepEqual(result.included.map((x) => x.key), ['constant-1', 'keyword']);
  assert.equal(result.usedTokens, 500);
  assert.ok(result.usedTokens <= result.budgetTokens);
  assert.equal(result.constantReserveTokens, 140);
  assert.deepEqual(
    result.skipped.map((x) => x.key),
    ['constant-2', 'constant-3'],
  );
  assert.deepEqual(new Set(result.skipped.map((x) => x.reason)), new Set(['constant-reserve']));
  assert.deepEqual(
    result.included.map((x) => x.admittedBy),
    ['leftover', 'relevance'],
    'every admitted row explains which rule let it in',
  );
});

test('leftover budget is not wasted when no relevant entry competes', () => {
  const result = packLoreBudget({
    items: [
      item('constant-1', 100, { constant: true, order: 10 }),
      item('constant-2', 300, { constant: true, order: 20 }),
    ],
    budgetTokens: 600,
    constantReservePercent: 20,
  });

  assert.deepEqual(result.included.map((x) => x.key), ['constant-1', 'constant-2']);
  assert.deepEqual(
    result.included.map((x) => x.admittedBy),
    ['constant-reserve', 'leftover'],
  );
  assert.equal(result.usedTokens, 400);
  assert.deepEqual(result.skipped, []);
});

test('relevance decides what fills the remaining budget', () => {
  const result = packLoreBudget({
    items: [
      item('low', 200, { score: 1, order: 10 }),
      item('high', 200, { score: 9, order: 90 }),
      item('mid', 200, { score: 5, order: 50 }),
    ],
    budgetTokens: 400,
    constantReservePercent: 0,
  });
  // Admitted rows are returned in entry order (stable prompt layout), so the assertion is
  // on *which* entries won the budget, not on the order they are listed in.
  assert.deepEqual(result.included.map((x) => x.key), ['mid', 'high']);
  assert.deepEqual(result.skipped.map((x) => x.key), ['low']);
  assert.equal(result.skipped[0].reason, 'budget');
});

test('legacy mode restores unlimited constant entries', () => {
  const items = [
    item('constant-1', 400, { constant: true, order: 10 }),
    item('constant-2', 400, { constant: true, order: 20 }),
    item('keyword', 400, { order: 30, score: 2 }),
  ];
  const legacy = packLoreBudget({
    items,
    budgetTokens: 500,
    constantReservePercent: 15,
    legacyConstantUnlimited: true,
  });
  assert.deepEqual(legacy.included.map((x) => x.key), ['constant-1', 'constant-2']);
  assert.equal(legacy.usedTokens, 800, 'legacy over-spends exactly like the old engine');
  assert.equal(legacy.legacyConstantUnlimited, true);

  const strict = packLoreBudget({ items, budgetTokens: 500, constantReservePercent: 15 });
  // 400-token constants cannot fit the 75-token reserve; the relevant keyword takes the
  // budget first and the constants are reported with the reserve reason.
  assert.deepEqual(strict.included.map((x) => x.key), ['keyword']);
  assert.ok(strict.usedTokens <= 500);
  assert.deepEqual(strict.skipped.map((x) => x.key), ['constant-1', 'constant-2']);
  assert.equal(strict.skipped[0].reason, 'constant-reserve');
});

test('an oversized constant entry is dropped, never allowed to break the hard budget', () => {
  const alone = packLoreBudget({
    items: [item('huge-constant', 900, { constant: true })],
    budgetTokens: 500,
    constantReservePercent: 10,
  });
  assert.deepEqual(alone.included, [], 'hard budget has no exceptions');
  assert.equal(alone.skipped[0].reason, 'budget', 'the entry alone exceeds the whole budget');
  assert.equal(alone.overflowTokens, 0);

  const withOthers = packLoreBudget({
    items: [
      item('huge-constant', 900, { constant: true, order: 1 }),
      item('keyword', 100, { score: 3 }),
    ],
    budgetTokens: 500,
    constantReservePercent: 10,
  });
  assert.deepEqual(withOthers.included.map((x) => x.key), ['keyword']);
  assert.deepEqual(withOthers.skipped.map((x) => x.key), ['huge-constant']);
  assert.ok(withOthers.usedTokens <= 500);

  const smallConstant = packLoreBudget({
    items: [
      item('small-constant', 40, { constant: true, order: 1 }),
      item('keyword', 100, { score: 3 }),
    ],
    budgetTokens: 500,
    constantReservePercent: 10,
  });
  assert.deepEqual(smallConstant.included.map((x) => x.key), ['small-constant', 'keyword']);
  assert.equal(smallConstant.constantTokens, 40);
});

test('an oversized entry is dropped and reported, not silently admitted', () => {
  const result = packLoreBudget({
    items: [item('oversized', 900, { score: 2 })],
    budgetTokens: 500,
    constantReservePercent: 15,
  });
  assert.deepEqual(result.included, []);
  assert.deepEqual(result.skipped.map((x) => x.key), ['oversized']);
  assert.equal(result.skipped[0].reason, 'budget');
  assert.equal(result.overflowTokens, 0, 'nothing admitted means nothing to overflow');
});

test('a constant entry that only breaks the reserve reports the reserve reason', () => {
  const blockedByReserve = packLoreBudget({
    items: [
      item('small-constant', 100, { constant: true, order: 1 }),
      item('big-relevant', 450, { score: 9 }),
    ],
    budgetTokens: 500,
    constantReservePercent: 10, // 50 tokens of reserve, 50 tokens left after relevance
  });
  assert.deepEqual(blockedByReserve.included.map((x) => x.key), ['big-relevant']);
  assert.deepEqual(blockedByReserve.skipped.map((x) => x.key), ['small-constant']);
  assert.equal(
    blockedByReserve.skipped[0].reason,
    'constant-reserve',
    'it fits the budget, only the reserved slice and relevance blocked it',
  );

  const tooBigForBudget = packLoreBudget({
    items: [item('huge-constant', 900, { constant: true })],
    budgetTokens: 500,
    constantReservePercent: 100,
  });
  assert.equal(tooBigForBudget.skipped[0].reason, 'budget');
});

test('packer output is stable, ordered and safe on empty input', () => {
  const empty = packLoreBudget({});
  assert.deepEqual(empty.included, []);
  assert.deepEqual(empty.skipped, []);
  assert.equal(empty.budgetTokens, 0);

  const result = packLoreBudget({
    items: [
      item('b', 100, { order: 20 }),
      item('a', 100, { order: 10 }),
    ],
    budgetTokens: 1000,
  });
  assert.deepEqual(result.included.map((x) => x.key), ['a', 'b']);
  assert.deepEqual(
    result.included.map((x) => x.index),
    [1, 0],
    'index preserves the caller order for stable debugging',
  );
});