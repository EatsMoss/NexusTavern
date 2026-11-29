/**
 * Pure geometry helpers for M3 `CornerResizeHandle` & `TimelineMinimap` resizing.
 */

export const VALID_RESIZE_CORNERS = Object.freeze([
  'top-left',
  'top-right',
  'bottom-left',
  'bottom-right',
]);

export const MINIMAP_DEFAULT_WIDTH = 204;
export const MINIMAP_MIN_WIDTH = 176;
export const MINIMAP_MAX_WIDTH = 560;

export const MINIMAP_MIN_STAGE_HEIGHT = 78;
export const MINIMAP_MAX_STAGE_HEIGHT = 420;
export const MINIMAP_CHROME_PAD_X = 14;
export const MINIMAP_CHROME_PAD_Y = 38;

export function normalizeResizeCorner(corner = 'top-left') {
  return VALID_RESIZE_CORNERS.includes(corner) ? corner : 'top-left';
}

export function clampDimension(value, min, max, fallback) {
  const safeMin = Math.max(0, Number(min) || 0);
  const safeMax = Math.max(safeMin, Number(max) || safeMin);
  const num = Number(value);
  if (!Number.isFinite(num)) {
    const fb = Number(fallback);
    const base = Number.isFinite(fb) ? fb : safeMin;
    return Math.max(safeMin, Math.min(safeMax, Math.round(base)));
  }
  return Math.max(safeMin, Math.min(safeMax, Math.round(num)));
}

/**
 * Computes next `{ width, height }` when dragging a specific corner handle by `(deltaX, deltaY)`
 * in client screen coordinates while the opposite corner stays anchored.
 * When `aspectRatio` (`width / height > 0`) is provided, locks the output box to that exact ratio
 * using diagonal vector projection so horizontal, vertical, and diagonal drags all feel natural.
 */
export function computeCornerResizedBox({
  corner = 'top-left',
  startWidth,
  startHeight,
  deltaX = 0,
  deltaY = 0,
  minWidth = 120,
  maxWidth = 800,
  minHeight = 80,
  maxHeight = 600,
  aspectRatio = null,
}) {
  const resolvedCorner = normalizeResizeCorner(corner);
  const dx = Number(deltaX) || 0;
  const dy = Number(deltaY) || 0;

  const signX = resolvedCorner.endsWith('left') ? -1 : 1;
  const signY = resolvedCorner.startsWith('top') ? -1 : 1;

  const baseW = Number(startWidth) || minWidth;
  const baseH = Number(startHeight) || minHeight;
  const rawWidth = baseW + dx * signX;
  const rawHeight = baseH + dy * signY;

  const lockedRatio = Number(aspectRatio);
  if (Number.isFinite(lockedRatio) && lockedRatio > 0) {
    const safeMinW = Math.max(1, Number(minWidth) || 1, Math.ceil((Number(minHeight) || 1) * lockedRatio));
    const safeMaxW = Math.max(
      safeMinW,
      Math.min(
        Number(maxWidth) || safeMinW,
        Math.floor((Number(maxHeight) || 9999) * lockedRatio),
      ),
    );
    const refH = baseW / lockedRatio;
    const denom = baseW * baseW + refH * refH;
    const scale =
      denom > 0 ? (rawWidth * baseW + rawHeight * refH) / denom : 1;
    const projectedW = baseW * scale;
    const clampedW = clampDimension(projectedW, safeMinW, safeMaxW, baseW);
    const clampedH = Math.max(1, Math.round(clampedW / lockedRatio));
    return { width: clampedW, height: clampedH };
  }

  return {
    width: clampDimension(rawWidth, minWidth, maxWidth, startWidth),
    height: clampDimension(rawHeight, minHeight, maxHeight, startHeight),
  };
}

/**
 * Computes default stage height from world aspect ratio when the user has not
 * set a custom height override (`customStageHeight === null`).
 */
export function computeAutoMinimapStageHeight(worldW, worldH, stageW) {
  const safeWorldW = Math.max(400, Number(worldW) || 400);
  const safeWorldH = Math.max(240, Number(worldH) || 240);
  const safeStageW = Math.max(120, Number(stageW) || MINIMAP_DEFAULT_WIDTH - MINIMAP_CHROME_PAD_X);
  const rawH = Math.round((safeWorldH / safeWorldW) * safeStageW);
  const maxAutoH = Math.max(142, Math.round(safeStageW * 0.72));
  return Math.max(MINIMAP_MIN_STAGE_HEIGHT, Math.min(maxAutoH, rawH));
}

/**
 * Clamps minimap outer width and inner SVG stage height so the minimap always fits
 * comfortably inside the current timeline viewport.
 */
export function resolveClampedMinimapDimensions({
  width = MINIMAP_DEFAULT_WIDTH,
  stageHeight = null,
  worldW = 400,
  worldH = 240,
  viewportWidth = 1280,
  viewportHeight = 800,
}) {
  const vw = Math.max(320, Number(viewportWidth) || 1280);
  const vh = Math.max(240, Number(viewportHeight) || 800);

  const dynamicMaxW = Math.min(
    MINIMAP_MAX_WIDTH,
    Math.max(MINIMAP_MIN_WIDTH, Math.floor(vw * 0.52)),
  );
  const dynamicMaxStageH = Math.min(
    MINIMAP_MAX_STAGE_HEIGHT,
    Math.max(MINIMAP_MIN_STAGE_HEIGHT, Math.floor(vh * 0.56) - MINIMAP_CHROME_PAD_Y),
  );

  const resolvedWidth = clampDimension(
    width,
    MINIMAP_MIN_WIDTH,
    dynamicMaxW,
    MINIMAP_DEFAULT_WIDTH,
  );
  const stageW = Math.max(120, resolvedWidth - MINIMAP_CHROME_PAD_X);

  const autoStageH = computeAutoMinimapStageHeight(worldW, worldH, stageW);
  const resolvedStageH =
    stageHeight === null || stageHeight === undefined
      ? clampDimension(autoStageH, MINIMAP_MIN_STAGE_HEIGHT, dynamicMaxStageH, autoStageH)
      : clampDimension(stageHeight, MINIMAP_MIN_STAGE_HEIGHT, dynamicMaxStageH, autoStageH);

  return {
    width: resolvedWidth,
    stageW,
    stageH: resolvedStageH,
    maxWidth: dynamicMaxW,
    maxStageHeight: dynamicMaxStageH,
  };
}
