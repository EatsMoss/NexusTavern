export const DESKTOP_CARD_SIZE_DEFAULT = 74;
export const DESKTOP_GRID_GAP = 6;
export const MOBILE_GRID_GAP = 8;

export function resolveGalleryGridGap(isMobile) {
  return isMobile ? MOBILE_GRID_GAP : DESKTOP_GRID_GAP;
}

export function computeGalleryColumns(width, cardSize, gap) {
  return Math.max(1, Math.floor((width + gap) / (cardSize + gap)));
}