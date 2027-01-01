import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { stepNumericValue } from '../src/ui/molecules/TypedValueField/numericStep.js';

test('numeric buttons increment and decrement with schema steps and clamp to limits', () => {
  assert.equal(stepNumericValue(12, 1, { step: 1, min: 1, max: 10000 }), 13);
  assert.equal(stepNumericValue(12, -1, { step: 1 }), 11);
  assert.equal(stepNumericValue(8, 1, { step: 4 }), 12);
  assert.equal(stepNumericValue(1.5, 1, { step: 1 }), 2.5);
  assert.equal(stepNumericValue(0.2, 1, { step: 0.1 }), 0.3);
  assert.equal(stepNumericValue(1.1999999999999997, 1, { step: 0.1 }), 1.3);
  assert.equal(stepNumericValue(0.3, -1, { step: 0.1 }), 0.2);
  assert.equal(stepNumericValue(0.2, 1, { step: 0.01 }), 0.21);
  assert.equal(stepNumericValue(0, -1, { min: 0 }), 0);
  assert.equal(stepNumericValue(99, 1, { step: 4, max: 100 }), 100);
  assert.equal(stepNumericValue(Number.MAX_SAFE_INTEGER - 1, 1, { max: Number.MAX_SAFE_INTEGER }), Number.MAX_SAFE_INTEGER);
  assert.equal(stepNumericValue(Number.MAX_SAFE_INTEGER, 1, { max: Number.MAX_SAFE_INTEGER }), Number.MAX_SAFE_INTEGER);
});

test('numeric buttons do not replace incomplete or nonnumeric drafts', () => {
  for (const raw of ['', ' ', '-', 'abc', Infinity, NaN]) assert.equal(stepNumericValue(raw, 1), null);
  assert.equal(stepNumericValue(1, 1, { step: 0 }), null);
  assert.equal(stepNumericValue(1, 1, { step: 'any' }), null);
});

test('numeric fields reuse UI-kit buttons and schema steps with keyboard support', async () => {
  const field = await fs.readFile(new URL('../src/ui/molecules/TypedValueField/TypedValueField.jsx', import.meta.url), 'utf8');
  const workflow = await fs.readFile(new URL('../src/features/comfyui/ComfyWorkflowFields.jsx', import.meta.url), 'utf8');
  assert.match(field, /variant="b2" size="sm"/);
  assert.match(field, /trailing=\{<span className="bb-typed-value-field__steps">/);
  assert.match(field, /icon=\{<span className="bb-typed-value-field__step-symbol"/);
  assert.doesNotMatch(field, /onClick=\{\(\) => stepValue\(direction\)\}>/);
  assert.doesNotMatch(field, /className="bb-typed-value-field__number"/);
  assert.match(field, /Decrease.*Increase/);
  assert.match(field, /event.key === 'ArrowUp'/);
  assert.match(field, /nextValue\(direction\) === Number\(draft\)/);
  assert.match(workflow, /step=\{field.config.step/);
});