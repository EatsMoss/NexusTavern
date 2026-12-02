import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAvalancheSelectionFrom,
  toggleAvalancheSelection,
  shouldSubmitMessageEditOnKeyDown,
} from '../src/core/chats/messageMultiSelectMath.js';

describe('messageMultiSelectMath — avalanche selection & editor submit shortcuts', () => {
  it('selects an avalanche from target message down to the last selectable message on enter', () => {
    const selectable = [0, 1, 2, 3, 4];
    assert.deepEqual(computeAvalancheSelectionFrom(selectable, 2), [2, 3, 4]);
    assert.deepEqual(computeAvalancheSelectionFrom(selectable, 4), [4]);
    assert.deepEqual(computeAvalancheSelectionFrom(selectable, 0), [0, 1, 2, 3, 4]);
    assert.deepEqual(computeAvalancheSelectionFrom(selectable, 99), []);
  });

  it('keeps selection as an avalanche from the last message on every toggle', () => {
    const selectable = [10, 11, 12, 13, 14];

    // Selecting an unselected earlier message extends the avalanche to [target..last]
    assert.deepEqual(
      toggleAvalancheSelection(selectable, [13, 14], 11),
      [11, 12, 13, 14],
    );

    // Selecting from empty selects [target..last]
    assert.deepEqual(
      toggleAvalancheSelection(selectable, [], 12),
      [12, 13, 14],
    );

    // Clicking the boundary selected message shrinks selection to strictly newer messages
    assert.deepEqual(
      toggleAvalancheSelection(selectable, [11, 12, 13, 14], 11),
      [12, 13, 14],
    );

    // Clicking an inner selected message shrinks selection below it so the invariant holds
    assert.deepEqual(
      toggleAvalancheSelection(selectable, [11, 12, 13, 14], 13),
      [14],
    );

    // Clicking the last message when selected clears the selection
    assert.deepEqual(
      toggleAvalancheSelection(selectable, [13, 14], 14),
      [],
    );
  });

  it('inherits Enter / Ctrl+Enter / Button-Only submission semantics from the send bar', () => {
    // Enter mode (desktop)
    assert.equal(shouldSubmitMessageEditOnKeyDown({ key: 'Enter' }, 'enter'), true);
    assert.equal(
      shouldSubmitMessageEditOnKeyDown({ key: 'Enter', shiftKey: true }, 'enter'),
      false,
    );
    assert.equal(
      shouldSubmitMessageEditOnKeyDown({ key: 'Enter', ctrlKey: true }, 'enter'),
      false,
    );
    assert.equal(
      shouldSubmitMessageEditOnKeyDown({ key: 'Enter', isComposing: true }, 'enter'),
      false,
    );
    assert.equal(
      shouldSubmitMessageEditOnKeyDown({ key: 'Enter' }, 'enter', { isMobile: true }),
      false,
    );

    // Ctrl+Enter mode
    assert.equal(shouldSubmitMessageEditOnKeyDown({ key: 'Enter' }, 'ctrl-enter'), false);
    assert.equal(
      shouldSubmitMessageEditOnKeyDown({ key: 'Enter', ctrlKey: true }, 'ctrl-enter'),
      true,
    );
    assert.equal(
      shouldSubmitMessageEditOnKeyDown({ key: 'Enter', metaKey: true }, 'ctrl-enter'),
      true,
    );
    assert.equal(
      shouldSubmitMessageEditOnKeyDown(
        { key: 'Enter', ctrlKey: true },
        'ctrl-enter',
        { isMobile: true },
      ),
      true,
    );

    // Button-only mode
    assert.equal(shouldSubmitMessageEditOnKeyDown({ key: 'Enter' }, 'button-only'), false);
    assert.equal(
      shouldSubmitMessageEditOnKeyDown({ key: 'Enter', ctrlKey: true }, 'button-only'),
      false,
    );
  });
});
