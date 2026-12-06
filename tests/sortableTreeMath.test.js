import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  computeVerticalSlotDisplacement, computeDropIndicatorBox,
} from '../src/ui/molecules/SortableTree/sortableTreeMath.js';

describe('shared Prompt Manager sortable tree physics', () => {
  it('renders opaque ghosts and uses a collapsed folder preview without a full-body height', () => {
    const css = readFileSync(new URL('../src/ui/molecules/SortableTree/SortableTree.css', import.meta.url), 'utf8');
    const jsx = readFileSync(new URL('../src/ui/organisms/RegexManager/RegexManager.jsx', import.meta.url), 'utf8');
    assert.match(css, /\.bb-sortable-tree-drag-ghost\s*\{[^}]*opacity: 1;/);
    assert.match(jsx, /script\.disabled && !isGhost/);
    assert.match(jsx, /renderScriptItem\(dragState\.node\.script, \{ isGhost: true \}\)/);
    assert.match(jsx, /className="bb-rx-folder is-collapsed"/);
    assert.match(jsx, /height: dragState\.node\.type === 'rule'.*undefined/);
  });
  const metrics = { scopeId: 'folder', containerRect: { top: 100 }, rects: [
    { top: 106, bottom: 148, height: 42 },
    { top: 154, bottom: 196, height: 42 },
  ] };

  it('opens an exact insertion slot in the destination folder', () => {
    const hover = { scopeId: 'folder', sourceScopeId: 'root', sourceIndex: -1, targetIndex: 1 };
    assert.equal(computeVerticalSlotDisplacement(0, hover, metrics, 42), undefined);
    assert.deepEqual(computeVerticalSlotDisplacement(1, hover, metrics, 42), {
      transform: 'translate3d(0, 48px, 0)',
    });
    assert.deepEqual(computeDropIndicatorBox(hover, metrics, 42), { top: 54, height: 42 });
    assert.deepEqual(computeDropIndicatorBox({ ...hover, targetIndex: 2 }, metrics, 42), {
      top: 102, height: 42,
    });
  });

  it('uses the same empty-folder placeholder and in-list displacement', () => {
    const hover = { scopeId: 'folder', sourceScopeId: 'folder', sourceIndex: 0, targetIndex: 1 };
    assert.deepEqual(computeVerticalSlotDisplacement(1, hover, metrics, 42), {
      transform: 'translate3d(0, -48px, 0)',
    });
    assert.deepEqual(computeDropIndicatorBox(hover, { ...metrics, rects: [] }, 42), {
      top: 6, height: 42,
    });
    assert.equal(computeDropIndicatorBox({ ...hover, scopeId: 'root' }, metrics, 42), null);
  });
});