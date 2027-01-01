import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EXIT_KEYFRAMES, resolveExitMotionTokens, animateExit } from '../src/ui/atoms/ViewTransitionStage/exitMotion.js';

test('M3 exit uses only opacity and a subtle upward translation', () => {
  assert.deepEqual(EXIT_KEYFRAMES, [
    { opacity: 1, transform: 'translateY(0px)' },
    { opacity: 0, transform: 'translateY(-4px)' },
  ]);
});

test('M3 exit resolves existing short duration and standard easing tokens', () => {
  for (const raw of ['150ms', '0.15s', '']) {
    const options = resolveExitMotionTokens({ getPropertyValue: (name) => name.includes('duration') ? raw : '' });
    assert.equal(options.duration, 150);
    assert.equal(options.easing, 'cubic-bezier(0.2, 0, 0, 1)');
    assert.equal(options.fill, 'forwards');
  }
});

test('unsupported animation targets skip the exit safely', () => {
  assert.equal(animateExit(null), null);
  assert.equal(animateExit({}), null);
});