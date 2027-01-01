const fract = (value) => value - Math.floor(value);

export const COSMOS_CLOUD_COLUMNS = 80;
export const COSMOS_CLOUD_STOPS = 24;

/** A bounded hash keeps the star field stable without per-frame randomness. */
export function cosmosCellHash(x, y) {
  return fract(fract(x * 0.1031 + y * 0.11369)
    * (fract(x * 0.13787 + y * 0.09987) + 0.37) * 19.19);
}

export function resolveCosmosStar(column, row, time, scale = 1) {
  const seed = cosmosCellHash(column + 1, row + 1);
  const size = cosmosCellHash(column + 7, row + 13);
  const cellSize = 0.055 / Math.max(0.65, Math.min(1.5, scale));
  return {
    visible: seed > 0.42,
    x: (column + 0.2 + seed * 0.6) * cellSize,
    y: (row + 0.2 + size * 0.6) * cellSize,
    radius: (0.00065 + size ** 4 * 0.0018) * scale,
    brightness: (0.35 + size * 0.65) * (0.96 + 0.04 * Math.sin(time * 0.22 + seed * 6.283185)),
    tint: seed,
  };
}

/** Diagonal galactic haze with drifting cloud texture and an unlit, winding dust lane. */
export function resolveMilkyWayField(x, y, time, scale = 1) {
  const width = 0.12 * Math.max(0.65, Math.min(1.5, scale));
  const center = 0.24 + x * 0.52 + 0.025 * Math.sin(x * 7 + time * 0.025);
  const distance = y - center;
  const texture = 0.55 + 0.22 * Math.sin(x * 27 + y * 19 + time * 0.035)
    + 0.13 * Math.cos(x * 53 - y * 31 - time * 0.022)
    + 0.10 * Math.sin(x * 91 + y * 67 + time * 0.018);
  const lane = distance - width * 0.18 * Math.sin(x * 23 + time * 0.02);
  const dust = 1 - 0.78 * Math.exp(-((lane / (width * 0.16)) ** 2));
  const envelope = Math.exp(-((distance / width) ** 2));
  const core = Math.exp(-((distance / (width * 0.42)) ** 2));
  return {
    opacity: Math.max(0, Math.min(1, (envelope * 0.38 + core * 0.24) * texture * dust)),
    tint: 0.5 + 0.3 * Math.sin(x * 5 + y * 3 + time * 0.012),
  };
}

// Mirrors the pure JS field for the GPU renderer without allocating particle objects per pixel.
export const COSMOS_GLSL = `
float cosmosCellHash(vec2 cell) {
  return fract(fract(cell.x * 0.1031 + cell.y * 0.11369)
    * (fract(cell.x * 0.13787 + cell.y * 0.09987) + 0.37) * 19.19);
}
vec2 milkyWayField(vec2 uv, float t, float sc) {
  float width = 0.12 * clamp(sc, 0.65, 1.5);
  float center = 0.24 + uv.x * 0.52 + 0.025 * sin(uv.x * 7.0 + t * 0.025);
  float distance = uv.y - center;
  float texture = 0.55 + 0.22 * sin(uv.x * 27.0 + uv.y * 19.0 + t * 0.035)
    + 0.13 * cos(uv.x * 53.0 - uv.y * 31.0 - t * 0.022)
    + 0.10 * sin(uv.x * 91.0 + uv.y * 67.0 + t * 0.018);
  float lane = distance - width * 0.18 * sin(uv.x * 23.0 + t * 0.02);
  float dust = 1.0 - 0.78 * exp(-pow(lane / (width * 0.16), 2.0));
  float envelope = exp(-pow(distance / width, 2.0));
  float core = exp(-pow(distance / (width * 0.42), 2.0));
  return vec2(clamp((envelope * 0.38 + core * 0.24) * texture * dust, 0.0, 1.0),
    0.5 + 0.3 * sin(uv.x * 5.0 + uv.y * 3.0 + t * 0.012));
}
`;