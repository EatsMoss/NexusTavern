import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolveViewTransitionVariant } from '@ui/atoms/ViewTransitionStage/viewTransitionMath.js';

describe('viewTransitionMath — M3 Shared Axis & Fade-Through view transition variants', () => {
  it('returns "none" on initial mount or when key and depth are unchanged', () => {
    assert.equal(resolveViewTransitionVariant({ prevKey: undefined, nextKey: 'hub' }), 'none');
    assert.equal(
      resolveViewTransitionVariant({
        prevKey: 'hub',
        nextKey: 'hub',
        prevDepth: 0,
        nextDepth: 0,
      }),
      'none',
    );
  });

  it('resolves "drill-forward" when navigating deeper and "drill-back" when returning', () => {
    assert.equal(
      resolveViewTransitionVariant({
        prevKey: 'hub',
        nextKey: 'themes-palette',
        prevDepth: 0,
        nextDepth: 1,
      }),
      'drill-forward',
    );
    assert.equal(
      resolveViewTransitionVariant({
        prevKey: 'themes-palette',
        nextKey: 'hub',
        prevDepth: 1,
        nextDepth: 0,
      }),
      'drill-back',
    );
  });

  it('resolves "tab" when switching between peer tabs at the same depth', () => {
    assert.equal(
      resolveViewTransitionVariant({
        prevKey: 'characters',
        nextKey: 'chats',
        prevDepth: 0,
        nextDepth: 0,
      }),
      'tab',
    );
    assert.equal(
      resolveViewTransitionVariant({
        prevKey: 'prompts',
        nextKey: 'samplers',
        prevDepth: 0,
        nextDepth: 0,
        mode: 'tab',
      }),
      'tab',
    );
  });
});
