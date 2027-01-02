import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  isVideoFile,
  isGifFile,
  isImageFile,
  inferTimestampFromFilename,
  getDateGroupMeta,
  enrichMediaItem,
  filterMediaItems,
  computeMediaPagination,
  buildDateSectionsForPage,
  resolveScenarioFolderName,
  formatMediaBytes,
} from '../src/core/media/mediaModel.js';
import {
  MIN_MASONRY_RATIO,
  MAX_MASONRY_RATIO,
  clampMasonryAspectRatio,
  computeGridGeometry,
  buildVirtualizedMasonryLayout,
  computeVisibleMasonryNodes,
} from '../src/core/media/mediaVirtualMath.js';
import {
  sanitizeMediaFolderName,
  resolveMediaFolderPath,
  listMediaFolders,
  createMediaFolder,
  listMediaItems,
  uploadMediaItems,
  moveMediaItems,
  deleteMediaItems,
} from '../server/services/mediaGalleryStore.js';

// Minimal valid 1x1 transparent PNG (base64) for isolated in-memory upload tests
const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

describe('media gallery core model', () => {
  it('classifies image, gif, and video extensions accurately', () => {
    assert.equal(isImageFile('art.png'), true);
    assert.equal(isImageFile('photo.WEBP'), true);
    assert.equal(isGifFile('loop.gif'), true);
    assert.equal(isVideoFile('clip.mp4'), true);
    assert.equal(isVideoFile('scene.webm'), true);
    assert.equal(isVideoFile('art.png'), false);
  });

  it('infers timestamps from epoch and date filenames', () => {
    assert.equal(inferTimestampFromFilename('img_1700000000000.png'), 1700000000000);
    const dt = inferTimestampFromFilename('render_2025-04-15_01.png');
    assert.ok(dt > 0);
    assert.equal(new Date(dt).getFullYear(), 2025);
    assert.equal(inferTimestampFromFilename('plain.png'), 0);
  });

  it('formats Today, Yesterday, older dates, and undated items', () => {
    const now = new Date(2026, 4, 10, 12, 0, 0);
    const today = getDateGroupMeta(new Date(2026, 4, 10, 9, 0, 0).getTime(), now);
    const yesterday = getDateGroupMeta(new Date(2026, 4, 9, 18, 0, 0).getTime(), now);
    const older = getDateGroupMeta(new Date(2026, 3, 1, 10, 0, 0).getTime(), now);
    const undated = getDateGroupMeta(0, now);

    assert.match(today.label, /^Today — /);
    assert.match(yesterday.label, /^Yesterday — /);
    assert.doesNotMatch(older.label, /^(Today|Yesterday)/);
    assert.equal(undated.key, 'unknown');
    assert.equal(undated.label, 'Undated Media');
  });

  it('filters, paginates, and builds date sections', () => {
    const now = new Date(2026, 4, 10, 12, 0, 0);
    const raw = [
      enrichMediaItem({ name: 'alpha.png', url: '/u/a.png', mtime: new Date(2026, 4, 10, 8).getTime() }, now),
      enrichMediaItem({ name: 'beta.mp4', url: '/u/b.mp4', mtime: new Date(2026, 4, 10, 7).getTime() }, now),
      enrichMediaItem({ name: 'gamma.jpg', url: '/u/g.jpg', mtime: new Date(2026, 4, 9, 10).getTime() }, now),
    ];

    assert.equal(filterMediaItems(raw, { mediaFilter: 'video' }).length, 1);
    assert.equal(filterMediaItems(raw, { mediaFilter: 'image' }).length, 2);
    assert.equal(filterMediaItems(raw, { searchQuery: 'gam' }).length, 1);

    const pag = computeMediaPagination(raw.length, 1, 2);
    assert.equal(pag.totalPages, 2);
    assert.equal(pag.startIdx, 0);
    assert.equal(pag.endIdx, 2);

    const sections = buildDateSectionsForPage(raw, 0, 3);
    assert.equal(sections.length, 2);
    assert.equal(sections[0].entries.length, 2);
    assert.equal(sections[1].entries.length, 1);
  });

  it('resolves scenario folder names and byte formatting cleanly', () => {
    assert.equal(resolveScenarioFolderName({ name: 'Aura: Test' }, null), 'Aura_ Test');
    assert.equal(resolveScenarioFolderName({ avatar: 'Hero.png' }, null), 'Hero');
    assert.equal(formatMediaBytes(512), '512 B');
    assert.equal(formatMediaBytes(2048), '2.0 KB');
    assert.equal(formatMediaBytes(2 * 1024 * 1024), '2.00 MB');
  });
});

describe('media gallery server store', () => {
  it('sanitizes folder names and blocks path traversal', () => {
    assert.equal(sanitizeMediaFolderName('..'), '');
    assert.equal(sanitizeMediaFolderName('   '), '');
    assert.throws(() => resolveMediaFolderPath('..'));
    assert.throws(() => resolveMediaFolderPath(''));
  });

  it('creates folders, uploads, lists, moves, and deletes media in isolated test dir', async () => {
    const folderA = `GalleryTestA_${Date.now()}`;
    const folderB = `GalleryTestB_${Date.now()}`;

    await createMediaFolder(folderA);
    await createMediaFolder(folderB);

    const uploadRes = await uploadMediaItems(folderA, [
      { name: 'sample_one.png', mimeType: 'image/png', dataUrl: TINY_PNG_DATA_URL },
      { name: 'sample_two.png', mimeType: 'image/png', dataUrl: TINY_PNG_DATA_URL },
    ]);
    assert.equal(uploadRes.uploaded.length, 2);

    const listed = listMediaItems(folderA, { sort: 'nameAsc' });
    assert.equal(listed.items.length, 2);
    assert.equal(listed.items[0].name, 'sample_one.png');
    assert.equal(listed.items[0].width, 1);
    assert.equal(listed.items[0].height, 1);
    assert.match(listed.items[0].thumbUrl, /^\/api\/media\/thumb\?/);

    const folders = listMediaFolders({ scenarioFolder: folderB });
    assert.equal(folders[0].name, folderB);
    const metaA = folders.find((f) => f.name === folderA);
    assert.ok(metaA);
    assert.equal(metaA.count, 2);
    assert.ok(metaA.cover);

    const moved = await moveMediaItems(folderA, folderB, ['sample_one.png']);
    assert.equal(moved.count, 1);
    assert.equal(listMediaItems(folderA).items.length, 1);
    assert.equal(listMediaItems(folderB).items.length, 1);

    const delA = await deleteMediaItems(folderA, ['sample_two.png']);
    const delB = await deleteMediaItems(folderB, ['sample_one.png']);
    assert.equal(delA.count, 1);
    assert.equal(delB.count, 1);
    assert.equal(listMediaItems(folderA).items.length, 0);
    assert.equal(listMediaItems(folderB).items.length, 0);
  });
});

describe('media gallery virtualization math', () => {
  it('computes column count and width from container width', () => {
    const geom = computeGridGeometry({ containerWidth: 500, tileSize: 120, gap: 8 });
    assert.equal(geom.cols, 3);
    assert.ok(geom.colWidth > 150 && geom.colWidth < 170);
  });

  it('clamps extreme aspect ratios while preserving normal portrait/landscape ratios', () => {
    assert.equal(clampMasonryAspectRatio(100, 1000), MIN_MASONRY_RATIO);
    assert.equal(clampMasonryAspectRatio(2000, 100), MAX_MASONRY_RATIO);
    assert.equal(clampMasonryAspectRatio(800, 1200), 800 / 1200);
    assert.equal(clampMasonryAspectRatio(1200, 900), 1200 / 900);
    assert.equal(clampMasonryAspectRatio(0, 0), 1);
  });

  it('lays out multi-date Pinterest masonry tiles and windows visible nodes on scroll', () => {
    const now = new Date(2026, 4, 10, 12, 0, 0);
    const items = [];
    for (let i = 0; i < 60; i += 1) {
      const day = i < 25 ? 10 : i < 45 ? 9 : 8;
      const isTall = i % 3 === 0;
      const isWide = i % 3 === 1;
      items.push(
        enrichMediaItem(
          {
            name: `img_${i}.png`,
            url: `/u/${i}.png`,
            width: isTall ? 600 : isWide ? 1600 : 1000,
            height: isTall ? 1000 : isWide ? 900 : 1000,
            mtime: new Date(2026, 4, day, 10).getTime(),
          },
          now,
        ),
      );
    }

    const layout = buildVirtualizedMasonryLayout(items, { cols: 4, colWidth: 120, gap: 8 });
    // 3 date headers + 60 tiles = 63 nodes
    assert.equal(layout.nodes.length, 63);
    assert.ok(layout.totalHeight > 1600);
    assert.equal(layout.indexToNode.size, 60);

    // Tall portrait tile should be taller than wide landscape tile
    const tallTile = layout.indexToNode.get(0);
    const wideTile = layout.indexToNode.get(1);
    assert.ok(tallTile.height > wideTile.height);

    const topSlice = computeVisibleMasonryNodes(layout.nodes, {
      scrollTop: 0,
      viewportHeight: 400,
      overscanPx: 100,
    });
    assert.ok(topSlice.length > 0 && topSlice.length < layout.nodes.length);

    const bottomSlice = computeVisibleMasonryNodes(layout.nodes, {
      scrollTop: layout.totalHeight - 400,
      viewportHeight: 400,
      overscanPx: 100,
    });
    assert.ok(bottomSlice.length > 0);
    assert.ok(bottomSlice.some((n) => n.type === 'tile' && n.index === 59));
  });
});

describe('media gallery modal wiring', () => {
  it('opens MediaGalleryModal with vertical height resize handles and 3-column Explorer layout', () => {
    const shell = readFileSync(new URL('../src/app/AppShell/AppShell.jsx', import.meta.url), 'utf8');
    const modal = readFileSync(new URL('../src/features/media/MediaGalleryModal.jsx', import.meta.url), 'utf8');
    const studio = readFileSync(new URL('../src/features/media/MediaGalleryStudio.jsx', import.meta.url), 'utf8');
    assert.match(shell, /if \(id === 'media' && layoutMode !== 'compact'\)/);
    assert.match(shell, /<LazyMediaGalleryModal/);
    assert.match(modal, /bb-media-height-curtain/);
    assert.match(studio, /bb-mstudio-explorer/);
    assert.match(studio, /bb-mstudio-splitter/);
    assert.match(studio, /buildVirtualizedMasonryLayout/);
    assert.match(studio, /ref=\{matrixViewportRef\}/);
  });
});
