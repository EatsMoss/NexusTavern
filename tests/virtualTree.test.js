import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildVirtualTreeLayout, sliceVirtualTree, measureVirtualTreeSlots } from '../src/ui/molecules/VirtualTree/virtualTreeMath.js';

const entries = (count) => Array.from({ length: count }, (_, index) => ({ key: `entry:${index}` }));
const mounted = (slice) => slice.parts.reduce((count, part) => count + (part.node ? 1 + (part.children ? mounted(part.children) : 0) : 0), 0);
function verifyHeight(slice) {
  const height = slice.parts.reduce((sum, part) => sum + (part.node ? part.height : part.spacer), 0)
    + Math.max(0, slice.parts.length - 1) * slice.gap;
  assert.equal(height, slice.height);
  for (const part of slice.parts) if (part.children) verifyHeight(part.children);
}

describe('virtual nested tree geometry', () => {
  it('bounds mounted rows and preserves exact total height across 3,000 root entries', () => {
    const layout = buildVirtualTreeLayout(entries(3000));
    for (const scrollTop of [0, 700, 30000, layout.height - 640, layout.height + 1000]) {
      const slice = sliceVirtualTree(layout, { scrollTop });
      assert.ok(mounted(slice) <= 30);
      verifyHeight(slice);
    }
  });
  it('windows a huge nested folder while preserving its ancestor frames', () => {
    const layout = buildVirtualTreeLayout([{ key: 'section', open: true, children: [
      { key: 'folder', open: true, children: entries(3000) },
    ] }]);
    for (const scrollTop of [0, 6000, layout.height - 640]) {
      const slice = sliceVirtualTree(layout, { scrollTop });
      assert.equal(slice.parts.find((part) => part.node).node.key, 'section');
      assert.ok(mounted(slice) <= 34);
      verifyHeight(slice);
    }
  });
  it('windows thousands of groups and accounts for collapsed and empty bodies', () => {
    const nodes = Array.from({ length: 3000 }, (_, index) => ({ key: `group:${index}`, open: index % 2 === 0, children: [] }));
    const layout = buildVirtualTreeLayout(nodes);
    const slice = sliceVirtualTree(layout, { scrollTop: 60000 });
    assert.ok(mounted(slice) < 32);
    verifyHeight(slice);
    const collapsed = buildVirtualTreeLayout([{ key: 'closed', open: false, children: entries(3000) }]);
    assert.equal(collapsed.height, 44);
    assert.equal(collapsed.rows[0].children, null);
  });
  it('keeps a dragged source mounted outside the viewport without mounting the whole tree', () => {
    const layout = buildVirtualTreeLayout(entries(3000));
    const slice = sliceVirtualTree(layout, { scrollTop: 30000, pinnedKeys: new Set(['entry:0']) });
    assert.ok(slice.parts.some((part) => part.node?.key === 'entry:0'));
    assert.ok(mounted(slice) <= 32);
    verifyHeight(slice);
  });
  it('uses measured heights and handles an empty tree', () => {
    const layout = buildVirtualTreeLayout(entries(3), { measurements: new Map([['item:entry:1', 100]]) });
    assert.equal(layout.height, 212);
    verifyHeight(sliceVirtualTree(layout, { scrollTop: 100, viewportHeight: 1, overscan: 0 }));
    verifyHeight(sliceVirtualTree(buildVirtualTreeLayout([])));
  });

  it('preserves compact manager geometry and every logical drag slot', () => {
    const layout = buildVirtualTreeLayout([{ key: 'folder', open: true, children: entries(3000) }], {
      itemHeight: 38, headerHeight: 38, groupPadding: 3, gap: 3, groupGap: 3,
    });
    const metrics = measureVirtualTreeSlots(layout, { top: -30000, left: 10, width: 400 });
    assert.equal(metrics.get('folder').rects.length, 3000);
    assert.equal(metrics.get('folder').gap, 3);
    assert.equal(metrics.get('root').headerRects[0].height, 38);
    const slice = sliceVirtualTree(layout, { scrollTop: 30000, pinnedKeys: new Set(['entry:0']) });
    assert.ok(mounted(slice) < 42);
    verifyHeight(slice);
  });

  it('uses per-node estimates until an exceptional row is measured', () => {
    const nodes = [{ key: 'history', estimatedHeight: 90 }, { key: 'prompt' }];
    assert.equal(buildVirtualTreeLayout(nodes, { itemHeight: 38, gap: 3 }).height, 131);
    assert.equal(buildVirtualTreeLayout(nodes, { itemHeight: 38, gap: 3, measurements: new Map([['item:history', 120]]) }).height, 161);
  });

  it('windows prompts, regex and the lorebook library with shared logical drag metrics', () => {
    const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
    for (const path of ['src/ui/organisms/PromptManager/PromptManager.jsx', 'src/ui/organisms/RegexManager/RegexManager.jsx']) {
      const component = read(path);
      assert.match(component, /<VirtualTree nodes=\{virtualNodes\}/);
      assert.match(component, /measureSlots: \(\) => virtualMetricsRef.current\?\.\(\)/);
      assert.match(component, /pinnedKeys=/);
      assert.doesNotMatch(component, /visibleChildren.map|folder.items.map\(\(script, ruleIndex\) => renderRuleSlot/);
    }
    const library = read('src/features/worlds/JournalHubView.jsx');
    assert.match(library, /<VirtualTree nodes=\{folderNodes\}/);
    assert.match(library, /<VirtualTree nodes=\{bookNodes\}/);
    assert.match(library, /stack\?\.headerRects\[index\]/);
    assert.doesNotMatch(library, /measureDirectSlots\(|fld.items.map\(\(w, bIdx\)/);
  });

  it('connects the shared UI-kit window to the real scroll viewport and preserves drag sources', () => {
    const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
    const tree = read('src/features/worlds/JournalEntryTree.jsx');
    const page = read('src/features/worlds/JournalBookView.jsx');
    const virtual = read('src/ui/molecules/VirtualTree/VirtualTree.jsx');
    assert.match(tree, /<VirtualTree nodes=\{nodes\} scrollRef=\{scrollRef\}/);
    assert.match(tree, /new Set\(dragState\?\.node \? \[dragState.node.key\] : \[\]\)/);
    assert.match(page, /ref=\{entriesScrollRef\}/);
    assert.match(page, /scrollRef=\{entriesScrollRef\}/);
    assert.match(virtual, /addEventListener\('scroll', schedule, \{ passive: true \}\)/);
    assert.match(virtual, /requestAnimationFrame\(measure\)/);
    assert.match(virtual, /signatureRef.current !== nextSignature/);
    assert.match(virtual, /ro.disconnect\(\)/);
    assert.match(read('src/ui/index.js'), /export \{ VirtualTree \}/);
    assert.match(read('src/ui/tokens/AtomsMoleculesShowcase.jsx'), /<VirtualTreeShowcase \/>/);
  });
});