/**
 * WebGL diagonal exit shaders for SplashScreen.
 * Supports two shader styles:
 *   - 'mist' (0): gentle, airy bottom-left -> top-right domain-warped mist wipe,
 *                 adapted to both dark and light M3 themes.
 *   - 'oil'  (1): cursed receding oil tide — heavy dark wave that tears into
 *                 large negative Voronoi hollows, sharp jagged claws/tendrils,
 *                 glossy petrol sheen & theme-harmonized cursed veil rim.
 * Also provides resolution scaling helpers ('low' | 'medium' | 'high' | 'native').
 */

export const SPLASH_MIST_DURATION_MS = 820;
export const SPLASH_MIST_UNMOUNT_DELAY_MS = 860;
export const SPLASH_OIL_DURATION_MS = 1080;
export const SPLASH_OIL_UNMOUNT_DELAY_MS = 1120;
export const SPLASH_REDUCED_UNMOUNT_DELAY_MS = 340;

export const SPLASH_EXIT_STYLE_OPTIONS = [
  { value: 'mist', label: 'Celestial Mist' },
  { value: 'oil', label: 'Cursed Oil Tide' },
  { value: 'fade', label: 'Simple Fade' },
];

export const SPLASH_RESOLUTION_OPTIONS = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'native', label: 'Native' },
];

export function normalizeSplashExitStyle(value, fallback = 'mist') {
  return SPLASH_EXIT_STYLE_OPTIONS.some((opt) => opt.value === value) ? value : fallback;
}

export function normalizeSplashResolution(value, fallback = 'medium') {
  return SPLASH_RESOLUTION_OPTIONS.some((opt) => opt.value === value) ? value : fallback;
}

export function resolveSplashExitDurationMs(style) {
  const norm = normalizeSplashExitStyle(style);
  if (norm === 'fade') return 320;
  if (norm === 'oil') return SPLASH_OIL_DURATION_MS;
  return SPLASH_MIST_DURATION_MS;
}

export function resolveSplashUnmountDelayMs(style, { isReducedOrLowGpu = false } = {}) {
  if (isReducedOrLowGpu) return SPLASH_REDUCED_UNMOUNT_DELAY_MS;
  const norm = normalizeSplashExitStyle(style);
  if (norm === 'fade') return SPLASH_REDUCED_UNMOUNT_DELAY_MS;
  if (norm === 'oil') return SPLASH_OIL_UNMOUNT_DELAY_MS;
  return SPLASH_MIST_UNMOUNT_DELAY_MS;
}

const RESOLUTION_SPECS = {
  low: { scale: 0.5, maxDpr: 1.25, maxDim: 1024 },
  medium: { scale: 0.72, maxDpr: 1.5, maxDim: 1600 },
  high: { scale: 1.0, maxDpr: 1.5, maxDim: 2560 },
  native: { scale: 1.0, maxDpr: 4.0, maxDim: 4096 },
};

export function resolveSplashCanvasDimensions(cssW, cssH, devicePixelRatio = 1, resolution = 'medium') {
  const spec = RESOLUTION_SPECS[normalizeSplashResolution(resolution)] || RESOLUTION_SPECS.medium;
  const safeW = Math.max(1, Number(cssW) || 1);
  const safeH = Math.max(1, Number(cssH) || 1);
  const dpr = Math.max(1, Math.min(Number(devicePixelRatio) || 1, spec.maxDpr));

  let w = Math.max(1, Math.round(safeW * dpr * spec.scale));
  let h = Math.max(1, Math.round(safeH * dpr * spec.scale));

  const largest = Math.max(w, h);
  if (largest > spec.maxDim) {
    const ratio = spec.maxDim / largest;
    w = Math.max(1, Math.round(w * ratio));
    h = Math.max(1, Math.round(h * ratio));
  }

  return { w, h };
}

const VERTEX_SHADER_SRC = `
attribute vec2 a_position;
varying vec2 v_uv;
void main() {
  v_uv = a_position * 0.5 + 0.5;
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER_SRC = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

varying vec2 v_uv;

uniform float u_progress;
uniform vec2 u_resolution;
uniform vec3 u_bg;
uniform vec3 u_onSurface;
uniform vec3 u_primary;
uniform vec3 u_tertiary;
uniform vec3 u_primaryContainer;
uniform float u_isLight;
uniform float u_variant; // 0.0 = Celestial Mist, 1.0 = Cursed Oil Tide

float ign(vec2 fragCoord) {
  vec3 magic = vec3(0.06711056, 0.00583715, 52.9829189);
  return fract(magic.z * fract(dot(fragCoord, magic.xy)));
}

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i + vec2(0.0, 0.0)), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    v += a * valueNoise(p);
    p = rot * p * 2.02 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return v;
}

// Sharp ridged turbulence for jagged, clawed, cursed-veil contours
float ridgedFbm(vec2 p) {
  float v = 0.0;
  float a = 0.52;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    float r = 1.0 - abs(valueNoise(p) * 2.0 - 1.0);
    v += a * (r * r);
    p = rot * p * 2.05 + vec2(3.1, 7.4);
    a *= 0.5;
  }
  return v;
}

// Standard Voronoi returning vec2(F1, F2 - F1):
//   F1 small      = interior of a negative void / tear (eats holes into the oil)
//   F1 large      = sharp concave vertices & spikes between holes
//   F2 - F1 small = razor-sharp stretched web filaments between torn hollows
vec2 voronoiSharp(vec2 p) {
  vec2 n = floor(p);
  vec2 f = fract(p);
  float d1 = 8.0;
  float d2 = 8.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y));
      vec2 o = 0.14 + 0.72 * hash22(n + g);
      float dist = length(g + o - f);
      if (dist < d1) {
        d2 = d1;
        d1 = dist;
      } else if (dist < d2) {
        d2 = dist;
      }
    }
  }
  return vec2(d1, d2 - d1);
}

// Deepen/saturate theme colors slightly so they stay legible on light backgrounds
vec3 richThemeTint(vec3 col, float isLight) {
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  vec3 sat = mix(vec3(lum), col, isLight > 0.5 ? 1.38 : 1.24);
  return isLight > 0.5 ? clamp(pow(max(sat, 0.0), vec3(1.22)) * 0.86, 0.0, 1.0) : clamp(sat, 0.0, 1.0);
}

// Receding cursed oil heightfield: negative Voronoi hollows eat into the veil,
// leaving sharp concave spikes, torn webs & swept-back clawed tendrils.
float cursedOilHeight(vec2 uv, float aspect, float progress, out float outRidge, out float outWeb) {
  vec2 p = vec2(uv.x * aspect, uv.y);
  float diag = (uv.x + uv.y) * 0.5;
  float perp = (uv.x - uv.y) * 0.5;

  // Anisotropic diagonal-aligned coordinates so tears stretch into sharp swept-back claws
  vec2 diagCoord = vec2((p.x + p.y) * 0.7071, (p.x - p.y) * 0.7071);
  vec2 stretched = vec2(diagCoord.x * 0.78 - progress * 0.52, diagCoord.y * 1.26);

  // Heavy tidal wave swell along the receding shoreline
  float swell =
    sin(perp * 4.8 + progress * 2.4 + 0.5) * 0.062 +
    sin(perp * 11.2 - progress * 2.1 + 1.9) * 0.024;

  // Sharp domain warp pulling violently toward top-right
  vec2 warp = vec2(
    fbm(stretched * 1.45 + vec2(1.9, 4.3)),
    fbm(stretched * 1.45 + vec2(6.4, 2.1))
  );
  vec2 wCoord = stretched + (warp - 0.5) * 0.78;

  // Large negative Voronoi tears (cell interiors carve out first -> concave sharp spikes!)
  vec2 vBig = voronoiSharp(wCoord * 2.05);
  vec2 vMed = voronoiSharp(wCoord * 3.85 - (warp - 0.5) * 0.45);

  // Sharp concave cusp height: low inside torn holes, high & pointed at cell walls/vertices
  float sharpCusps = smoothstep(0.10, 0.88, vBig.x) * 0.72 + smoothstep(0.08, 0.82, vMed.x) * 0.28;
  // Razor-thin web ribs between adjacent hollows (peaks sharply where F2 - F1 -> 0)
  float webRibs = (1.0 - smoothstep(0.0, 0.22, vBig.y)) * 0.65 + (1.0 - smoothstep(0.0, 0.20, vMed.y)) * 0.35;
  // Jagged ridged turbulence for thorny shoreline edges
  float ridge = ridgedFbm(wCoord * 2.55);

  outRidge = ridge;
  outWeb = webRibs;

  return diag + swell + (sharpCusps - 0.48) * 0.40 + (ridge - 0.45) * 0.24 + webRibs * 0.11;
}

void main() {
  vec2 uv = v_uv;
  vec2 res = max(u_resolution, vec2(1.0));
  float aspect = res.x / res.y;

  // Match CSS: radial-gradient(circle at 50% 40%, mix(bg, primary, 16%) 0%, bg 66%)
  vec2 px = uv * res;
  vec2 centerPx = vec2(res.x * 0.5, res.y * 0.6);
  float farthestCorner = length(vec2(res.x * 0.5, res.y * 0.6));
  float radialT = clamp(length(px - centerPx) / max(farthestCorner * 0.66, 1.0), 0.0, 1.0);
  vec3 centerCol = mix(u_bg, u_primary, 0.16);
  vec3 baseBg = mix(centerCol, u_bg, radialT);

  float progress = clamp(u_progress, 0.0, 1.0);
  if (progress <= 0.0001) {
    float dither0 = (ign(gl_FragCoord.xy) - 0.5) * (1.2 / 255.0);
    gl_FragColor = vec4(clamp(baseBg + vec3(dither0), 0.0, 1.0), 1.0);
    return;
  }

  float isLight = u_isLight > 0.5 ? 1.0 : 0.0;
  vec3 richPrimary = richThemeTint(u_primary, isLight);
  vec3 richTertiary = richThemeTint(u_tertiary, isLight);

  // =========================================================================
  // VARIANT 1: CURSED OIL TIDE — Negative sharp tears, clawed webs & theme ink
  // =========================================================================
  if (u_variant > 0.5) {
    float ridge = 0.0;
    float web = 0.0;
    float shore = cursedOilHeight(uv, aspect, progress, ridge, web);

    float front = mix(-0.48, 1.62, progress);
    float h = shore - front;

    // Razor-crisp liquid edge so concave spikes, claws & torn webs read sharply
    float oilAlpha = smoothstep(-0.022, 0.022, h);
    float envelope = smoothstep(0.0, 0.11, progress) * (1.0 - smoothstep(0.87, 1.0, progress));

    // Theme-adapted dark oil/ink body:
    //   Dark theme  -> deep pitch obsidian tinted subtly with theme bg & primary
    //   Light theme -> menacing dark sumi-ink derived from onSurface & primary
    vec3 oilBody = isLight > 0.5
      ? mix(u_onSurface * 0.28, richPrimary * 0.22, 0.32)
      : mix(u_bg * 0.22, richPrimary * 0.10, 0.26);

    // Heavy oil curtain rolls over the splash ahead of the tearing shoreline
    float oilCrestMask = smoothstep(0.34, 0.015, h) * oilAlpha * smoothstep(0.0, 0.09, progress);
    vec3 col = mix(baseBg, oilBody, clamp(oilCrestMask * 0.96, 0.0, 0.96));

    // Pseudo-normal for glossy wet meniscus & theme-tinted petrol iridescence
    float activeZone = smoothstep(-0.12, 0.0, h) * (1.0 - smoothstep(0.24, 0.38, h));
    if (activeZone > 0.01) {
      float eps = 0.008;
      float rDummy = 0.0;
      float wDummy = 0.0;
      float hx = cursedOilHeight(uv + vec2(eps, 0.0), aspect, progress, rDummy, wDummy) - front;
      float hy = cursedOilHeight(uv + vec2(0.0, eps), aspect, progress, rDummy, wDummy) - front;
      vec2 grad = vec2(hx - h, hy - h) / eps;
      vec3 normal = normalize(vec3(-grad * 0.26, 1.0));

      vec3 lightDir = normalize(vec3(-0.44, 0.66, 0.60));
      vec3 halfVec = normalize(lightDir + vec3(0.0, 0.0, 1.0));
      float spec = pow(max(dot(normal, halfVec), 0.0), 32.0);
      float rimFresnel = pow(1.0 - clamp(normal.z, 0.0, 1.0), 1.9);

      // Theme-harmonized petrol sheen along the sharp crests & stretched webs
      float filmPhase = h * 6.5 + dot(grad, vec2(0.28, -0.22)) + ridge * 1.2;
      vec3 petrol = 0.5 + 0.5 * cos(6.28318 * (filmPhase + vec3(0.04, 0.34, 0.64)));
      vec3 themeSlick = mix(richPrimary, richTertiary, clamp(web * 0.8 + ridge * 0.4, 0.0, 1.0));
      vec3 slickCol = mix(themeSlick, petrol * mix(themeSlick, vec3(1.0), 0.35), 0.36);

      float crestGloss = smoothstep(0.26, 0.008, h) * oilAlpha * envelope;
      col += slickCol * (rimFresnel * 0.62 + spec * 0.54) * crestGloss;
      vec3 specHighlight = isLight > 0.5 ? mix(u_bg, vec3(1.0), 0.65) : mix(u_onSurface, vec3(1.0), 0.45);
      col += specHighlight * spec * (isLight > 0.5 ? 0.46 : 0.38) * crestGloss;
    }

    // Razor-sharp cursed veil rim along torn edges & stretched filaments
    float edgeRim = 4.0 * oilAlpha * (1.0 - oilAlpha);
    float sharpArcane = (0.50 + 0.50 * clamp(web * 0.9 + ridge * 0.5, 0.0, 1.0)) * envelope;
    vec3 cursedRimCol = isLight > 0.5
      ? mix(richPrimary * 0.88, richTertiary * 0.78, smoothstep(0.25, 0.85, ridge))
      : mix(richPrimary, mix(richTertiary, u_onSurface, 0.32), smoothstep(0.25, 0.85, ridge));

    col = mix(col, cursedRimCol, clamp(edgeRim * sharpArcane * (isLight > 0.5 ? 0.76 : 0.82), 0.0, 0.86));

    // Sharp smoky cursed shadow streaks receding just behind the torn claws
    float shadowBand = smoothstep(-0.11, 0.01, h) * (1.0 - oilAlpha);
    float shadowStreaks = shadowBand * smoothstep(0.32, 0.82, ridge * 0.68 + web * 0.55) * envelope;
    float smokeAlpha = shadowStreaks * (isLight > 0.5 ? 0.36 : 0.48);
    float rimAlpha = edgeRim * sharpArcane * (isLight > 0.5 ? 0.42 : 0.38);

    float outAlpha = clamp(oilAlpha + max(smokeAlpha, rimAlpha) * (1.0 - oilAlpha), 0.0, 1.0);
    vec3 smokeCol = mix(oilBody, cursedRimCol * (isLight > 0.5 ? 0.72 : 0.62), clamp(edgeRim * 1.5, 0.0, 0.75));
    col = mix(smokeCol, col, clamp(oilAlpha + edgeRim * 0.55, 0.0, 1.0));

    float dither = (ign(gl_FragCoord.xy) - 0.5) * (1.5 / 255.0);
    col = clamp(col + vec3(dither) * step(0.004, outAlpha), 0.0, 1.0);
    gl_FragColor = vec4(col * outAlpha, outAlpha);
    return;
  }

  // =========================================================================
  // VARIANT 0: CELESTIAL MIST — Soft painterly diagonal haze wipe (theme-aware)
  // =========================================================================
  vec2 p = vec2(uv.x * aspect, uv.y);
  vec2 flow = vec2(-0.36, -0.36) * progress;

  vec2 warp = vec2(
    fbm(p * 2.0 + flow + vec2(1.7, 3.1)),
    fbm(p * 2.0 + flow * 0.82 + vec2(5.2, 1.3))
  );
  float broadMist = fbm(p * 2.9 + (warp - 0.5) * 1.15 + flow * 0.65);
  float fineWisp = fbm(p * 5.6 - (warp - 0.5) * 0.85 + flow * 1.2);
  float cloud = broadMist * 0.72 + fineWisp * 0.28;

  float diag = (uv.x + uv.y) * 0.5;
  float organicDiag = diag + (cloud - 0.5) * 0.34;

  float front = mix(-0.32, 1.38, progress);
  float softness = 0.26;
  float backdropAlpha = smoothstep(front - softness * 0.5, front + softness * 0.5, organicDiag);

  float edgeBand = 4.0 * backdropAlpha * (1.0 - backdropAlpha);
  float envelope = smoothstep(0.0, 0.14, progress) * (1.0 - smoothstep(0.84, 1.0, progress));
  float wispTexture = 0.42 + 0.58 * smoothstep(0.26, 0.78, fineWisp);
  float mistStrength = edgeBand * wispTexture * envelope;

  float trailBand = smoothstep(front - softness * 1.15, front - softness * 0.05, organicDiag)
    * (1.0 - smoothstep(front - softness * 0.05, front + softness * 0.55, organicDiag));
  float trailWisp = trailBand * smoothstep(0.36, 0.82, broadMist * 0.6 + fineWisp * 0.4) * envelope * 0.48;

  float totalMist = clamp(mistStrength + trailWisp, 0.0, 1.0);
  float mistAlpha = totalMist * (isLight > 0.5 ? 0.46 : 0.44);
  float outAlpha = clamp(backdropAlpha + mistAlpha * (1.0 - backdropAlpha), 0.0, 1.0);

  // Light theme uses rich tonal primaryContainer/primary/tertiary silk-mist so it reads clearly;
  // Dark theme uses luminous primary/tertiary/onSurface moonlight haze.
  vec3 mistCol = isLight > 0.5
    ? mix(
        mix(u_primaryContainer, richPrimary, 0.42),
        mix(u_bg, richTertiary, 0.48),
        smoothstep(0.25, 0.85, fineWisp)
      )
    : mix(
        mix(u_bg, richPrimary, 0.58),
        mix(richTertiary, u_onSurface, 0.34),
        smoothstep(0.22, 0.85, fineWisp)
      );

  vec3 col = mix(baseBg, mistCol, clamp(totalMist * (isLight > 0.5 ? 0.74 : 0.68), 0.0, 0.84));

  float dither = (ign(gl_FragCoord.xy) - 0.5) * (1.5 / 255.0);
  col = clamp(col + vec3(dither) * step(0.004, outAlpha), 0.0, 1.0);

  gl_FragColor = vec4(col * outAlpha, outAlpha);
}
`;

export function parseCssColorToUnitRgb(rawColor, fallback = [0.067, 0.067, 0.082]) {
  const value = String(rawColor || '').trim();
  if (!value) return fallback;

  if (value.startsWith('#')) {
    const hex = value.slice(1);
    if (hex.length === 3) {
      const r = parseInt(hex[0] + hex[0], 16);
      const g = parseInt(hex[1] + hex[1], 16);
      const b = parseInt(hex[2] + hex[2], 16);
      if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
        return [r / 255, g / 255, b / 255];
      }
    } else if (hex.length === 6 || hex.length === 8) {
      const num = parseInt(hex.slice(0, 6), 16);
      if (!Number.isNaN(num)) {
        return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
      }
    }
  }

  const rgbMatch = value.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
  if (rgbMatch) {
    const r = Number(rgbMatch[1]);
    const g = Number(rgbMatch[2]);
    const b = Number(rgbMatch[3]);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return [
        Math.max(0, Math.min(255, r)) / 255,
        Math.max(0, Math.min(255, g)) / 255,
        Math.max(0, Math.min(255, b)) / 255,
      ];
    }
  }

  return fallback;
}

export function readSplashMistPalette() {
  if (typeof document === 'undefined' || typeof getComputedStyle !== 'function') {
    return {
      bg: [0.067, 0.067, 0.082],
      onSurface: [0.925, 0.925, 0.957],
      primary: [0.396, 0.459, 0.702],
      tertiary: [0.51, 0.58, 0.769],
      primaryContainer: [0.169, 0.2, 0.329],
      isLight: false,
    };
  }
  const root = document.documentElement;
  const styles = getComputedStyle(root);
  const isLight = root.getAttribute('data-theme') === 'light';

  return {
    bg: parseCssColorToUnitRgb(
      styles.getPropertyValue('--md-sys-color-background'),
      isLight ? [0.965, 0.969, 0.992] : [0.067, 0.067, 0.082],
    ),
    onSurface: parseCssColorToUnitRgb(
      styles.getPropertyValue('--md-sys-color-on-surface'),
      isLight ? [0.106, 0.114, 0.169] : [0.925, 0.925, 0.957],
    ),
    primary: parseCssColorToUnitRgb(
      styles.getPropertyValue('--md-sys-color-primary'),
      isLight ? [0.322, 0.384, 0.631] : [0.396, 0.459, 0.702],
    ),
    tertiary: parseCssColorToUnitRgb(
      styles.getPropertyValue('--md-sys-color-tertiary'),
      isLight ? [0.298, 0.4, 0.62] : [0.51, 0.58, 0.769],
    ),
    primaryContainer: parseCssColorToUnitRgb(
      styles.getPropertyValue('--md-sys-color-primary-container'),
      isLight ? [0.855, 0.878, 0.976] : [0.169, 0.2, 0.329],
    ),
    isLight,
  };
}

/**
 * Smooth, airy ease for the mist breeze & heavier tide ease for oil.
 */
export function easeSplashMistProgress(t, style = 'mist') {
  const x = Math.max(0, Math.min(1, t));
  if (style === 'oil') {
    const smooth = x * x * (3 - 2 * x);
    const tail = 1 - Math.pow(1 - x, 2.5);
    return smooth * 0.55 + tail * 0.45;
  }
  return x < 0.5
    ? 2 * x * x
    : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

export function initSplashMistGl(canvas) {
  if (!canvas) return null;
  const gl = canvas.getContext('webgl', {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: 'low-power',
  });
  if (!gl) return null;

  const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }

  const program = gl.createProgram();
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
    gl.STATIC_DRAW,
  );

  const posLoc = gl.getAttribLocation(program, 'a_position');
  const uProgress = gl.getUniformLocation(program, 'u_progress');
  const uResolution = gl.getUniformLocation(program, 'u_resolution');
  const uBg = gl.getUniformLocation(program, 'u_bg');
  const uOnSurface = gl.getUniformLocation(program, 'u_onSurface');
  const uPrimary = gl.getUniformLocation(program, 'u_primary');
  const uTertiary = gl.getUniformLocation(program, 'u_tertiary');
  const uPrimaryContainer = gl.getUniformLocation(program, 'u_primaryContainer');
  const uIsLight = gl.getUniformLocation(program, 'u_isLight');
  const uVariant = gl.getUniformLocation(program, 'u_variant');

  let disposed = false;

  return {
    draw(progress, width, height, palette, variant = 'mist') {
      if (disposed) return;
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      gl.viewport(0, 0, width, height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.enableVertexAttribArray(posLoc);
      gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

      gl.uniform1f(uProgress, progress);
      gl.uniform2f(uResolution, width, height);
      gl.uniform3fv(uBg, palette.bg);
      gl.uniform3fv(uOnSurface, palette.onSurface);
      gl.uniform3fv(uPrimary, palette.primary);
      gl.uniform3fv(uTertiary, palette.tertiary);
      gl.uniform3fv(uPrimaryContainer, palette.primaryContainer);
      gl.uniform1f(uIsLight, palette.isLight ? 1.0 : 0.0);
      gl.uniform1f(uVariant, variant === 'oil' ? 1.0 : 0.0);

      gl.drawArrays(gl.TRIANGLES, 0, 6);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    },
  };
}
