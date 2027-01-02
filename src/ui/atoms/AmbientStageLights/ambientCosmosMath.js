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

// Painterly cosmic nebula & pinpoint star-cluster GLSL module (WebGL1 / GLSL ES 1.00).
export const COSMOS_GLSL = `
float cosmosCellHash(vec2 cell) {
  vec3 p3 = fract(vec3(cell.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec2 cosmosCellHash2(vec2 cell) {
  vec3 p3 = fract(vec3(cell.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

float cosmosVNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(
    mix(cosmosCellHash(i), cosmosCellHash(i + vec2(1.0, 0.0)), u.x),
    mix(cosmosCellHash(i + vec2(0.0, 1.0)), cosmosCellHash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float cosmosFbm4(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    v += a * cosmosVNoise(p);
    p = rot * p * 2.04 + vec2(17.1, 31.7);
    a *= 0.5;
  }
  return v;
}

float cosmosFbm5(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 5; i++) {
    v += a * cosmosVNoise(p);
    p = rot * p * 2.03 + vec2(11.3, 27.9);
    a *= 0.5;
  }
  return v;
}

float cosmosRidgedFbm(vec2 p) {
  float v = 0.0;
  float a = 0.52;
  float w = 1.0;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    float n = 1.0 - abs(cosmosVNoise(p) * 2.0 - 1.0);
    n = n * n * w;
    w = clamp(n * 1.85, 0.25, 1.0);
    v += n * a;
    p = rot * p * 2.11 + vec2(23.4, 13.8);
    a *= 0.48;
  }
  return v;
}

// Delicate, crisp pinpoint star layer (no diffraction spikes) with natural cluster modulation.
vec3 cosmosPinpointStars(
  vec2 sp,
  float cellSize,
  float threshold,
  float maxRadius,
  float t,
  float resY,
  vec3 colA,
  vec3 colC,
  float isLight,
  float clusterMask,
  out float outAlpha
) {
  vec2 cell = floor(sp / cellSize);
  vec2 rnd = cosmosCellHash2(cell + vec2(3.7, 9.1));
  float seed = cosmosCellHash(cell + vec2(17.3, 5.9));
  float effThresh = clamp(threshold - clusterMask * 0.28, 0.14, 0.97);
  if (seed < effThresh) {
    outAlpha = 0.0;
    return vec3(0.0);
  }

  vec2 center = (cell + 0.16 + rnd * 0.68) * cellSize;
  float px = 1.0 / max(resY, 1.0);
  float mag = pow(clamp((seed - effThresh) / max(1.0 - effThresh, 0.001), 0.0, 1.0), 2.3);
  float radius = max(maxRadius * (0.42 + 0.58 * mag), px * 0.62);
  float d = length(sp - center);

  float core = exp(-pow(d / radius, 2.0));
  float microHalo = exp(-d / (radius * 2.2)) * 0.18 * mag;
  float twinkle = 0.88 + 0.12 * sin(t * (0.45 + rnd.x * 1.1) + rnd.y * 6.283185);
  float bright = (0.30 + 0.70 * mag) * twinkle;

  vec3 coolStar = mix(vec3(0.84, 0.92, 1.0), colC, 0.22);
  vec3 warmStar = vec3(1.0, 0.94, 0.84);
  vec3 starCol = mix(coolStar, warmStar, smoothstep(0.65, 0.95, rnd.x));
  if (isLight > 0.5) {
    starCol = mix(mix(vec3(0.14, 0.24, 0.58), colA * 0.55, 0.4), vec3(0.65, 0.42, 0.14), smoothstep(0.7, 0.96, rnd.x));
  }

  outAlpha = clamp((core + microHalo) * bright, 0.0, 1.0);
  return starCol * (core * 1.05 + microHalo) * bright;
}
`;