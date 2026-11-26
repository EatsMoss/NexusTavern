import { buildTimelineLayout } from '@core/chats/timelineForest.js';

function r2(val) {
  return Math.round(Number(val) * 100) / 100;
}

/**
 * Builds a simplified real timeline map model from a character's `.jsonl` chats:
 *  - `overviewTransform`: fits the character's entire timeline forest in the stage
 *  - `focusTransform`: smoothly pans & zooms onto the exact node of `activeChatFile`
 */
export function buildTimelineEnterMapModel({
  chats = [],
  activeChatFile = '',
  stageWidth = 680,
  stageHeight = 124,
  loading = false,
} = {}) {
  const cleanActive = String(activeChatFile || '').trim();
  const isWideStage = stageWidth >= 320;

  const nodeW = isWideStage ? 52 : 28;
  const nodeH = isWideStage ? 11 : 7;
  const gapX = isWideStage ? 38 : 18;
  const gapY = isWideStage ? 16 : 9;
  const rootGapY = isWideStage ? 26 : 15;

  if (loading && (!Array.isArray(chats) || chats.length === 0)) {
    return {
      status: 'loading',
      stageWidth,
      stageHeight,
      nodes: [],
      edges: [],
      activeNode: null,
      parentNode: null,
      overviewTransform: 'translate3d(0px, 0px, 0px) scale(1)',
      spawnStartTransform: 'translate3d(0px, 0px, 0px) scale(1)',
      focusTransform: 'translate3d(0px, 0px, 0px) scale(1)',
    };
  }

  if (!Array.isArray(chats) || chats.length === 0) {
    const cx = stageWidth / 2;
    const cy = stageHeight / 2;
    const sw = isWideStage ? 36 : 18;
    const seed = {
      id: '__intro__',
      x: cx - sw / 2,
      y: cy - nodeH / 2,
      w: sw,
      h: nodeH,
      cx,
      cy,
      isActive: true,
      isOnActivePath: true,
    };
    const fs = isWideStage ? 1.28 : 1.38;
    return {
      status: 'intro',
      stageWidth,
      stageHeight,
      nodes: [seed],
      edges: [],
      activeNode: seed,
      parentNode: null,
      overviewTransform: 'translate3d(0px, 0px, 0px) scale(1)',
      spawnStartTransform: 'translate3d(0px, 0px, 0px) scale(1)',
      focusTransform: `translate3d(${r2(cx - cx * fs)}px, ${r2(cy - cy * fs)}px, 0px) scale(${fs})`,
    };
  }

  const layout = buildTimelineLayout(chats, {
    orientation: 'horizontal',
    nodeWidth: nodeW,
    nodeHeight: nodeH,
    gapX,
    gapY,
    rootGapY,
  });

  const rawNodes = layout.nodes || [];
  const rawEdges = layout.edges || [];

  let targetRaw = cleanActive ? layout.byFile.get(cleanActive) || null : null;
  if (!targetRaw && cleanActive) {
    const lower = cleanActive.toLowerCase();
    for (const n of layout.byFile.values()) {
      if (n.fileName.toLowerCase() === lower) {
        targetRaw = n;
        break;
      }
    }
  }
  if (!targetRaw && rawNodes.length > 0) {
    targetRaw = rawNodes[0];
  }

  const activeChainFiles = new Set();
  let cursor = targetRaw;
  let guard = 0;
  while (cursor && guard < 200) {
    activeChainFiles.add(cursor.fileName);
    cursor = cursor.parentFile ? layout.byFile.get(cursor.parentFile) || null : null;
    guard += 1;
  }

  let maxMessages = 1;
  for (let i = 0; i < rawNodes.length; i += 1) {
    const count = Number(rawNodes[i].messageCount) || 1;
    if (count > maxMessages) maxMessages = count;
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const minVisualW = isWideStage ? 20 : 11;
  const mappedNodes = rawNodes.map((n) => {
    const msgRatio = Math.max(0.42, Math.min(1, (Number(n.messageCount) || 1) / maxMessages));
    const visualW = r2(Math.max(minVisualW, nodeW * msgRatio));
    const x = r2(n.x);
    const y = r2(n.y - nodeH / 2);
    const cx = r2(x + visualW / 2);
    const cy = r2(n.y);
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x + visualW);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y + nodeH);

    return {
      id: n.fileName,
      rawRightX: n.x + visualW,
      x,
      y,
      w: visualW,
      h: nodeH,
      cx,
      cy,
      isActive: Boolean(targetRaw && n.fileName === targetRaw.fileName),
      isOnActivePath: activeChainFiles.has(n.fileName),
    };
  });

  const nodeByFile = new Map(mappedNodes.map((n) => [n.id, n]));

  const mappedEdges = rawEdges.map((e) => {
    const fromNode = nodeByFile.get(e.from.fileName);
    const toNode = nodeByFile.get(e.to.fileName);
    const sx = r2(fromNode ? fromNode.rawRightX : e.from.x + nodeW);
    const sy = r2(e.from.y);
    const tx = r2(toNode ? toNode.x : e.to.x);
    const ty = r2(e.to.y);
    const mid = r2(Math.max(8, (tx - sx) * 0.5));
    return {
      id: e.id,
      fromId: e.from.fileName,
      toId: e.to.fileName,
      d: `M ${sx} ${sy} C ${r2(sx + mid)} ${sy}, ${r2(tx - mid)} ${ty}, ${tx} ${ty}`,
      isSpawnEdge: Boolean(targetRaw && e.to.fileName === targetRaw.fileName),
      isOnActivePath:
        activeChainFiles.has(e.from.fileName) && activeChainFiles.has(e.to.fileName),
    };
  });

  const contentW = Math.max(36, maxX - minX);
  const contentH = Math.max(18, maxY - minY);
  const padX = isWideStage ? 48 : 11;
  const padY = isWideStage ? 20 : 9;

  const fitScale = Math.min(
    isWideStage ? 1.12 : 1.22,
    Math.max(
      0.18,
      Math.min((stageWidth - padX * 2) / contentW, (stageHeight - padY * 2) / contentH),
    ),
  );
  const overviewScale = r2(fitScale);
  const overviewTx = r2(stageWidth / 2 - ((minX + maxX) / 2) * overviewScale);
  const overviewTy = r2(stageHeight / 2 - ((minY + maxY) / 2) * overviewScale);
  const overviewTransform = `translate3d(${overviewTx}px, ${overviewTy}px, 0px) scale(${overviewScale})`;

  const activeMapped = (targetRaw && nodeByFile.get(targetRaw.fileName)) || mappedNodes[0];
  const parentMapped =
    (targetRaw?.parentFile && nodeByFile.get(targetRaw.parentFile)) || null;

  let spawnStartTransform = overviewTransform;
  if (overviewScale < 0.72) {
    const localScale = r2(Math.max(overviewScale, isWideStage ? 0.84 : 0.88));
    const anchorX = parentMapped
      ? (parentMapped.cx + activeMapped.cx) / 2
      : activeMapped.cx;
    const anchorY = parentMapped
      ? (parentMapped.cy + activeMapped.cy) / 2
      : activeMapped.cy;
    const localTx = r2(stageWidth / 2 - anchorX * localScale);
    const localTy = r2(stageHeight / 2 - anchorY * localScale);
    spawnStartTransform = `translate3d(${localTx}px, ${localTy}px, 0px) scale(${localScale})`;
  }

  const focusScale = r2(
    Math.min(isWideStage ? 1.68 : 1.82, Math.max(overviewScale * 1.42, isWideStage ? 1.15 : 1.18)),
  );
  const focusTx = r2(stageWidth / 2 - activeMapped.cx * focusScale);
  const focusTy = r2(stageHeight / 2 - activeMapped.cy * focusScale);

  return {
    status: 'ready',
    stageWidth,
    stageHeight,
    nodes: mappedNodes,
    edges: mappedEdges,
    activeNode: activeMapped,
    parentNode: parentMapped,
    overviewTransform,
    spawnStartTransform,
    focusTransform: `translate3d(${focusTx}px, ${focusTy}px, 0px) scale(${focusScale})`,
  };
}

