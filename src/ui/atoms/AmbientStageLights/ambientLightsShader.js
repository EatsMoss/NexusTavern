import { DUST_MOTE_COUNT, resolveDustMote, mixUnitRgb, PSP_WAVE_PROFILES, resolvePspWaveHeight, resolvePspWaveRibbonOpacity, styleToShaderIndex } from './ambientLightsMath.js';
import { COSMOS_CLOUD_COLUMNS, COSMOS_CLOUD_STOPS, COSMOS_GLSL, resolveCosmosStar, resolveMilkyWayField } from './ambientCosmosMath.js';

const glslFloat = (value) => Number(value).toFixed(6);
// Generate shader constants from the same profiles used by the 2D renderer.
const PSP_WAVE_HEIGHT_GLSL = `
float pspWaveHeight(float x, float t, float index, float waveScale) {
${PSP_WAVE_PROFILES.map((p, index) => `
  ${index === 0 ? 'if' : 'else if'} (index < ${glslFloat(index + 0.5)}) {
    return ${glslFloat(p.base)}
      + sin(x * ${glslFloat(p.frequency)} + t * ${glslFloat(p.speed)} + ${glslFloat(p.phase)}) * ${glslFloat(p.amplitude)} * waveScale
      + sin(x * ${glslFloat(p.secondaryFrequency)} + t * ${glslFloat(p.secondarySpeed)} + ${glslFloat(p.phase * 0.73)}) * ${glslFloat(p.secondaryAmplitude)} * waveScale;
  }`).join('\n')}
  return 0.5;
}
`;

export const AMBIENT_VERTEX_SHADER_SRC = `
attribute vec2 a_position;
varying vec2 v_uv;
void main() {
  v_uv = a_position * 0.5 + 0.5;
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

export const AMBIENT_FRAGMENT_SHADER_SRC = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;

uniform float u_time;
uniform vec2 u_resolution;
uniform vec3 u_bg;
uniform vec3 u_colorA;
uniform vec3 u_colorB;
uniform vec3 u_colorC;
uniform float u_intensity;
uniform float u_scale;
uniform float u_style; // 0 = aura, 1 = bokeh, 2 = fireflies, 3 = waves, 4 = dust, 5 = cosmos
uniform float u_isLight;
uniform float u_transparentBg;

${PSP_WAVE_HEIGHT_GLSL}
${COSMOS_GLSL}

// Interleaved Gradient Noise eliminates 8-bit color banding in deep dark gradients
float ign(vec2 fragCoord) {
  vec3 magic = vec3(0.06711056, 0.00583715, 52.9829189);
  return fract(magic.z * fract(dot(fragCoord, magic.xy)));
}

vec3 filmicGlow(vec3 x) {
  vec3 a = max(x, vec3(0.0));
  return (a * (2.25 * a + 0.58)) / (a * (2.05 * a + 1.42) + 0.34);
}

vec3 lightRichTint(vec3 col, float depth) {
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  vec3 sat = mix(vec3(lum), col, 1.52);
  vec3 deep = pow(clamp(sat, 0.0, 1.0), vec3(1.0 + depth * 0.85)) * (1.0 - depth * 0.24);
  return clamp(deep, 0.0, 1.0);
}

float softOrb(vec2 p, vec2 center, float radius, float softness) {
  float d = length(p - center) / max(radius, 0.001);
  return exp(-d * d * softness);
}

float bokehDisc(vec2 p, vec2 center, float radius) {
  float d = length(p - center) / max(radius, 0.001);
  float body = 1.0 - smoothstep(0.52, 1.08, d);
  float rim = smoothstep(0.36, 0.84, d) * (1.0 - smoothstep(0.84, 1.12, d));
  float halo = exp(-d * d * 1.45) * 0.42;
  return body * 0.58 + rim * 0.34 + halo;
}

// Volumetric cathedral sunbeam field for Dust Motes (Tyndall scattering)
float dustSunbeamField(vec2 p, float t, float sc) {
  vec2 r = mat2(0.866, 0.50, -0.50, 0.866) * p;
  float sweep = r.x * (2.6 / clamp(sc, 0.7, 1.5)) + sin(t * 0.08) * 0.25;
  float ray1 = exp(-pow((sweep + 0.55) / 0.36, 2.0));
  float ray2 = exp(-pow((sweep - 0.12) / 0.44, 2.0));
  float ray3 = exp(-pow((sweep - 0.88) / 0.32, 2.0));
  float fineStreaks = 0.55 + 0.45 * cosmosFbm4(vec2(r.x * 5.2 + t * 0.03, r.y * 0.65 - t * 0.015));
  float topAtten = smoothstep(-0.68, 0.58, p.y - p.x * 0.22);
  return (ray1 * 0.75 + ray2 * 0.95 + ray3 * 0.65) * fineStreaks * (0.35 + 0.65 * topAtten);
}

void main() {
  vec2 uv = v_uv;
  float aspect = u_resolution.x / max(u_resolution.y, 1.0);
  vec2 p = vec2((uv.x - 0.5) * aspect, uv.y - 0.5);
  float sc = max(u_scale, 0.45);
  float t = u_time;

  vec3 accumLight = vec3(0.0);

  // =========================================================================
  // 5: MILKY WAY (COSMOS) — Painterly Deep-Space Nebula & Pinpoint Starfield
  // =========================================================================
  if (u_style > 4.5) {
    float isLight = u_isLight > 0.5 ? 1.0 : 0.0;
    float darkInt = pow(clamp(u_intensity, 0.0, 1.0), 0.85);
    float lightInt = pow(clamp(u_intensity, 0.0, 1.0), 0.64);
    vec3 colA = isLight > 0.5 ? lightRichTint(u_colorA, 0.45) : u_colorA;
    vec3 colB = isLight > 0.5 ? lightRichTint(u_colorB, 0.48) : u_colorB;
    vec3 colC = isLight > 0.5 ? lightRichTint(u_colorC, 0.36) : u_colorC;

    vec2 np = p / clamp(sc, 0.65, 1.55);
    vec2 drift = vec2(t * 0.004, -t * 0.0022);

    // Smooth, painterly 2-stage domain-warped FBM (wispy matte-painting clouds)
    vec2 q = vec2(
      cosmosFbm4(np * 1.35 + drift),
      cosmosFbm4(np * 1.35 + vec2(5.2, 1.3) - drift * 0.65)
    );
    vec2 r = vec2(
      cosmosFbm4(np * 1.95 + q * 1.35 + vec2(1.7, 9.2) + drift * 0.45),
      cosmosFbm4(np * 1.95 + q * 1.35 + vec2(8.3, 2.8) - drift * 0.35)
    );
    float gasMain = cosmosFbm5(np * 2.05 + r * 1.15);
    float gasDetail = cosmosFbm5(np * 3.4 - r * 0.95 + drift * 0.25);
    float gasWisps = cosmosRidgedFbm(np * 2.9 + r * 1.05 - drift * 0.25);

    // Asymmetric composition: deep midnight-void left -> luminous cobalt/cyan nebula right
    vec2 heartPos = vec2(0.41 * aspect, 0.21);
    float rightHeart = exp(-dot((p - heartPos) / vec2(0.50 * aspect, 0.44), (p - heartPos) / vec2(0.50 * aspect, 0.44)) * 1.25);
    float rightCore = exp(-dot((p - vec2(0.43 * aspect, 0.19)) / vec2(0.18 * aspect, 0.20), (p - vec2(0.43 * aspect, 0.19)) / vec2(0.18 * aspect, 0.20)) * 2.1);
    float rightCornerGlow = exp(-dot((p - vec2(0.52 * aspect, -0.47)) / vec2(0.18 * aspect, 0.22), (p - vec2(0.52 * aspect, -0.47)) / vec2(0.18 * aspect, 0.22)) * 2.2);
    float topLeftWhisper = exp(-dot((p - vec2(-0.46 * aspect, 0.39)) / vec2(0.18 * aspect, 0.16), (p - vec2(-0.46 * aspect, 0.39)) / vec2(0.18 * aspect, 0.16)) * 2.6);

    // Rich diagonal light gradient: dark obsidian-navy lower-left to royal cobalt upper-right
    float rightSweep = smoothstep(0.05, 0.88, uv.x * 0.78 + uv.y * 0.34);
    float midWash = pow(clamp(rightSweep * (0.38 + 0.62 * gasMain), 0.0, 1.0), 1.25);

    // Layered backlit wispy gas curtains in the upper-right nebula heart
    float curtain1 = smoothstep(0.38, 0.68, gasMain * 0.65 + gasDetail * 0.35 + rightHeart * 0.18);
    float curtain2 = smoothstep(0.48, 0.76, gasDetail + rightCore * 0.28);
    float curtainRim = clamp(curtain1 * (1.0 - curtain1) * 4.0, 0.0, 1.0) * rightHeart;

    // Sweeping dark smoky molecular cloud across lower-left / center-bottom
    vec2 darkCenter = vec2(-0.12 * aspect, -0.20);
    float darkZone = exp(-dot((p - darkCenter) / vec2(0.52 * aspect, 0.42), (p - darkCenter) / vec2(0.52 * aspect, 0.42)) * 1.1);
    float darkSmoke = smoothstep(0.30, 0.70, gasMain * 0.68 + q.y * 0.36) * darkZone;
    // Delicate feathery silver-slate backlit smoke rims along the dark cloud's edge
    float smokeRim = clamp(darkSmoke * (1.0 - darkSmoke) * 4.0, 0.0, 1.0) * (0.35 + 0.65 * gasWisps);
    // Subtle dark silhouette pockets drifting across the bright upper-right nebula
    float rightSilhouette = smoothstep(0.56, 0.80, cosmosFbm4(np * 3.6 + q * 1.25 + vec2(4.1, 2.3))) * rightHeart * 0.56;

    // Deep saturated cosmic sapphire/cobalt/cerulean palette harmonized with theme
    vec3 deepAbyss = isLight > 0.5
      ? mix(vec3(0.12, 0.18, 0.42), colA, 0.38)
      : mix(vec3(0.03, 0.06, 0.16), colA * 0.28, 0.38);
    vec3 royalCobalt = isLight > 0.5
      ? mix(vec3(0.12, 0.30, 0.68), colA, 0.36)
      : mix(vec3(0.07, 0.22, 0.58), colA * 0.85, 0.35);
    vec3 brightCerulean = isLight > 0.5
      ? mix(vec3(0.10, 0.48, 0.84), colC, 0.32)
      : mix(vec3(0.16, 0.56, 0.96), colC, 0.32);
    vec3 cyanHighlight = isLight > 0.5
      ? mix(vec3(0.16, 0.60, 0.88), colC, 0.25)
      : vec3(0.42, 0.84, 1.00);
    vec3 smokeSilver = isLight > 0.5
      ? mix(vec3(0.24, 0.28, 0.44), colB, 0.38)
      : mix(vec3(0.32, 0.36, 0.48), colB * 0.72, 0.32);
    vec3 warmDustWhisper = isLight > 0.5
      ? vec3(0.58, 0.42, 0.34)
      : vec3(0.46, 0.36, 0.34);

    vec3 nebulaCol = mix(deepAbyss, royalCobalt, clamp(midWash * 1.45, 0.0, 1.0));
    nebulaCol = mix(nebulaCol, brightCerulean, clamp(rightHeart * curtain1 * 0.82, 0.0, 0.95));
    nebulaCol = mix(nebulaCol, cyanHighlight, clamp(rightCore * curtain2 * 0.78 + curtainRim * 0.35, 0.0, 0.92));
    nebulaCol += mix(brightCerulean, cyanHighlight, 0.55) * rightCornerGlow * (0.75 + 0.25 * gasWisps);
    nebulaCol += smokeSilver * smokeRim * 0.46;
    nebulaCol += warmDustWhisper * topLeftWhisper * 0.26;
    // Soft glowing starlight core nestled inside the upper-right nebula heart
    float heartStar = exp(-length(p - vec2(0.42 * aspect, 0.19)) / 0.024) * 0.65;
    nebulaCol += mix(cyanHighlight, vec3(0.95, 0.99, 1.0), isLight > 0.5 ? 0.25 : 0.78) * heartStar;

    // Carve dark foreground molecular smoke & silhouette pockets for deep contrast
    float smokeOcc = clamp(darkSmoke * 0.78 + rightSilhouette, 0.0, 0.86);
    float nebulaStrength = clamp(
      (0.10 + midWash * 0.68 + rightHeart * (0.34 + 0.52 * curtain1) + rightCornerGlow * 0.72 + smokeRim * 0.34 + topLeftWhisper * 0.20),
      0.0, 1.45
    ) * (1.0 - smokeOcc * (isLight > 0.5 ? 0.48 : 0.80));

    // Clustered ultra-fine pinpoint starfield (delicate, crisp, zero spiky stars)
    vec2 sp = uv * vec2(aspect, 1.0);
    float clusterField = smoothstep(0.30, 0.78, cosmosFbm4(np * 2.5 + vec2(3.3, 6.1)));
    float starVis = 1.0 - darkSmoke * 0.72;

    float aFine = 0.0;
    vec3 sFine = cosmosPinpointStars(
      sp, 0.017 / clamp(sc, 0.75, 1.35), 0.76, 0.00072, t * 0.35, u_resolution.y,
      colA, colC, isLight, clusterField, aFine
    ) * starVis;
    aFine *= starVis;

    float aMed = 0.0;
    vec3 sMed = cosmosPinpointStars(
      sp + vec2(2.17, 1.43), 0.040 / clamp(sc, 0.75, 1.35), 0.70, 0.0012, t * 0.55, u_resolution.y,
      colA, colC, isLight, clusterField * 0.75, aMed
    ) * (0.32 + 0.68 * starVis);
    aMed *= (0.32 + 0.68 * starVis);

    vec3 totalStars = sFine * 0.88 + sMed * 1.15;
    float starAlpha = clamp(aFine * 0.72 + aMed * 0.92, 0.0, 1.0);
    float dither = (ign(gl_FragCoord.xy) - 0.5) * (1.5 / 255.0);

    if (isLight > 0.5) {
      float cloudAlpha = clamp(nebulaStrength * 0.54 * lightInt, 0.0, 0.66);
      float sAlpha = clamp(starAlpha * (0.56 + 0.44 * lightInt), 0.0, 0.90);
      float outAlpha = clamp(cloudAlpha + sAlpha * (1.0 - cloudAlpha * 0.58), 0.0, 0.88);
      vec3 sTone = clamp(totalStars / max(max(totalStars.r, max(totalStars.g, totalStars.b)), 0.001), 0.0, 1.0);
      vec3 blended = mix(clamp(nebulaCol, 0.0, 1.0), sTone, clamp(sAlpha / max(outAlpha, 0.001), 0.0, 1.0));
      if (u_transparentBg > 0.5) {
        gl_FragColor = vec4(clamp(blended * outAlpha + vec3(dither) * step(0.003, outAlpha), 0.0, 1.0), outAlpha);
      } else {
        gl_FragColor = vec4(clamp(mix(u_bg, blended, outAlpha) + vec3(dither), 0.0, 1.0), 1.0);
      }
      return;
    }

    vec3 cosmosLight = (nebulaCol * nebulaStrength * 0.92 + totalStars * 1.05) * (0.34 + 0.96 * darkInt);
    vec3 mapped = filmicGlow(cosmosLight);
    if (u_transparentBg > 0.5) {
      float peak = max(mapped.r, max(mapped.g, mapped.b));
      float outAlpha = clamp(peak * 0.88 + nebulaStrength * 0.14 * darkInt, 0.0, 0.94);
      gl_FragColor = vec4(clamp(mapped + vec3(dither) * step(0.002, peak), 0.0, 1.0), outAlpha);
    } else {
      vec3 finalCol = 1.0 - (1.0 - u_bg) * (1.0 - clamp(mapped, 0.0, 0.96));
      gl_FragColor = vec4(clamp(finalCol + vec3(dither), 0.0, 1.0), 1.0);
    }
    return;
  }

  // =========================================================================
  // 4: DUST MOTES — Volumetric Tyndall Sunbeams & 3D Parallax Glinting Motes
  // =========================================================================
  if (u_style > 3.5) {
    float isLight = u_isLight > 0.5 ? 1.0 : 0.0;
    float darkIntensity = pow(clamp(u_intensity, 0.0, 1.0), 0.82);
    float lightIntensity = pow(clamp(u_intensity, 0.0, 1.0), 0.62);
    vec3 colA = isLight > 0.5 ? lightRichTint(u_colorA, 0.45) : u_colorA;
    vec3 colB = isLight > 0.5 ? lightRichTint(u_colorB, 0.48) : u_colorB;
    vec3 colC = isLight > 0.5 ? lightRichTint(u_colorC, 0.36) : u_colorC;

    float beamField = dustSunbeamField(p, t, sc);
    vec3 sunTint = isLight > 0.5
      ? mix(colA, vec3(0.74, 0.48, 0.16), 0.58)
      : mix(mix(colA, colC, 0.55), vec3(1.0, 0.92, 0.74), 0.42);

    vec3 dustAccum = sunTint * beamField * (isLight > 0.5 ? 0.44 : 0.28);
    float dustAlphaAccum = beamField * (isLight > 0.5 ? 0.36 : 0.18);

    float px = 1.0 / max(u_resolution.y, 1.0);

    for (int i = 0; i < ${DUST_MOTE_COUNT}; i++) {
      float fi = float(i);
      float seed = fi * 2.399963;
      float depth = fract(fi * 0.618034 + 0.23);

      vec2 centerUv = vec2(
        0.03 + 0.94 * fract(fi * 0.754877 + 0.13)
          + (0.035 + depth * 0.042) * sin(t * (0.042 + depth * 0.035) + seed)
          + 0.014 * sin(t * 0.13 + seed * 1.7),
        0.03 + 0.94 * fract(fi * 0.569841 + 0.37)
          + (0.042 + depth * 0.048) * cos(t * (0.034 + depth * 0.028) + seed * 1.3)
      );
      vec2 moteP = vec2((centerUv.x - 0.5) * aspect, centerUv.y - 0.5);
      float d = length(p - moteP);

      float isBokehMote = smoothstep(0.74, 1.0, depth);
      float radius = max((0.0016 + depth * 0.0028 + isBokehMote * 0.0078) * sc, px * 0.95);
      if (d > radius * 4.5) continue;

      float beamLit = dustSunbeamField(moteP, t, sc);
      float glint = 0.62 + 0.38 * sin(t * (0.85 + depth * 0.95) + seed * 3.1);
      float catchLight = clamp(beamLit * 1.55 * glint, 0.0, 1.5);

      float body = 1.0 - smoothstep(radius * mix(0.15, 0.05, isBokehMote), radius, d);
      float halo = exp(-pow(d / (radius * 2.5), 2.0)) * (0.18 + catchLight * 0.68);

      float moteEnergy = (body * (0.42 + 0.52 * depth + 0.78 * catchLight) + halo) * (1.0 - isBokehMote * 0.38);
      vec3 baseTint = mix(colA, colB, fract(fi * 0.381966));
      vec3 litTint = isLight > 0.5
        ? mix(baseTint, vec3(0.72, 0.40, 0.08), clamp(0.28 + catchLight * 0.62, 0.0, 0.88))
        : mix(baseTint, vec3(1.0, 0.93, 0.74), clamp(0.20 + catchLight * 0.72, 0.0, 0.90));

      dustAccum += litTint * moteEnergy * (isLight > 0.5 ? 0.95 : 0.85);
      dustAlphaAccum = max(dustAlphaAccum, clamp(moteEnergy * (isLight > 0.5 ? 0.82 : 0.72), 0.0, 0.94));
    }

    float dither = (ign(gl_FragCoord.xy) - 0.5) * (1.5 / 255.0);
    if (isLight > 0.5) {
      float outAlpha = clamp(dustAlphaAccum * (0.64 + 0.48 * lightIntensity), 0.0, 0.78);
      float peak = max(dustAccum.r, max(dustAccum.g, dustAccum.b));
      vec3 pigment = peak > 0.001 ? clamp(dustAccum / peak, 0.0, 1.0) : sunTint;
      pigment = mix(pigment, lightRichTint(pigment, 0.42), 0.62);
      if (u_transparentBg > 0.5) {
        gl_FragColor = vec4(clamp(pigment * outAlpha + vec3(dither) * step(0.003, outAlpha), 0.0, 1.0), outAlpha);
      } else {
        gl_FragColor = vec4(clamp(mix(u_bg, pigment, outAlpha) + vec3(dither), 0.0, 1.0), 1.0);
      }
      return;
    }

    vec3 mapped = filmicGlow(dustAccum * (0.48 + 0.95 * darkIntensity));
    if (u_transparentBg > 0.5) {
      float peak = max(mapped.r, max(mapped.g, mapped.b));
      float outAlpha = clamp(peak * 0.80, 0.0, 0.86);
      gl_FragColor = vec4(clamp(mapped + vec3(dither) * step(0.002, peak), 0.0, 1.0), outAlpha);
    } else {
      vec3 finalCol = 1.0 - (1.0 - u_bg) * (1.0 - clamp(mapped, 0.0, 0.90));
      gl_FragColor = vec4(clamp(finalCol + vec3(dither), 0.0, 1.0), 1.0);
    }
    return;
  }

  if (u_style < 0.5) {
    // 0: VELVET AURA — Slow enveloping peripheral ribbons & deep atmospheric pools
    vec2 c1 = vec2(
      -0.42 * aspect + 0.18 * aspect * sin(t * 0.31 + 0.4),
      0.24 + 0.18 * cos(t * 0.23 + 1.1)
    );
    vec2 c2 = vec2(
      0.44 * aspect + 0.17 * aspect * cos(t * 0.27 + 2.2),
      -0.22 + 0.20 * sin(t * 0.21 + 0.7)
    );
    vec2 c3 = vec2(
      0.14 * aspect * sin(t * 0.19 + 3.6),
      0.36 * cos(t * 0.16 + 1.9)
    );
    vec2 c4 = vec2(
      -0.34 * aspect * cos(t * 0.24 + 4.4),
      -0.34 + 0.12 * sin(t * 0.29 + 2.8)
    );

    vec2 warp = vec2(
      sin(p.y * 2.6 + t * 0.28) * 0.07,
      cos(p.x * 2.2 - t * 0.24) * 0.07
    );
    vec2 pw = p + warp;

    float g1 = softOrb(pw, c1, 0.62 * sc, 1.55);
    float g2 = softOrb(pw, c2, 0.66 * sc, 1.45);
    float g3 = softOrb(pw, c3, 0.54 * sc, 1.85);
    float g4 = softOrb(pw, c4, 0.50 * sc, 1.75);

    vec3 tint1 = mix(u_colorA, u_colorC, 0.5 + 0.5 * sin(t * 0.37));
    vec3 tint2 = mix(u_colorB, u_colorA, 0.5 + 0.5 * cos(t * 0.31 + 1.4));
    vec3 tint3 = mix(u_colorC, u_colorB, 0.5 + 0.5 * sin(t * 0.26 + 2.9));

    accumLight += tint1 * g1 * 0.72;
    accumLight += tint2 * g2 * 0.70;
    accumLight += tint3 * g3 * 0.44;
    accumLight += mix(tint1, tint2, 0.5) * g4 * 0.48;

    float centerCalm = 0.80 + 0.20 * smoothstep(0.06, 0.52, abs(p.x) / max(aspect * 0.5, 0.5));
    accumLight *= centerCalm;
  } else if (u_style < 1.5) {
    // 1: SOFT BOKEH — Multi-depth out-of-focus chamber lights drifting & shifting hue
    vec2 bgA = vec2(-0.36 * aspect * cos(t * 0.18), 0.22 * sin(t * 0.15 + 0.8));
    vec2 bgB = vec2(0.38 * aspect * sin(t * 0.16 + 1.7), -0.24 * cos(t * 0.19));
    accumLight += u_colorA * softOrb(p, bgA, 0.64 * sc, 1.85) * 0.38;
    accumLight += u_colorB * softOrb(p, bgB, 0.60 * sc, 1.85) * 0.36;

    for (int i = 0; i < 6; i++) {
      float fi = float(i);
      float seed = fi * 1.61803 + 0.73;
      float freqX = 0.17 + mod(fi * 0.043, 0.11);
      float freqY = 0.14 + mod(fi * 0.037, 0.09);

      vec2 center = vec2(
        sin(t * freqX + seed * 2.4) * 0.44 * aspect,
        cos(t * freqY + seed * 3.1) * 0.38
      );

      float breathe = 0.66 + 0.34 * sin(t * (0.42 + fi * 0.06) + seed * 4.2);
      float radius = (0.14 + 0.045 * mod(fi, 3.0)) * sc * (0.90 + 0.12 * breathe);
      float disc = bokehDisc(p, center, radius);

      float huePhase = 0.5 + 0.5 * sin(t * 0.29 + fi * 1.15);
      vec3 orbColor = mix(u_colorA, u_colorB, huePhase);
      orbColor = mix(orbColor, u_colorC, 0.32 * (0.5 + 0.5 * cos(t * 0.22 + seed)));

      accumLight += orbColor * disc * breathe * 0.44;
    }
  } else if (u_style < 2.5) {
    // 2: FIREFLIES — Quiet nocturnal fireflies wandering & pulsing asynchronously in the dark
    vec2 mistA = vec2(-0.34 * aspect * cos(t * 0.14), -0.22 + 0.14 * sin(t * 0.12));
    vec2 mistB = vec2(0.36 * aspect * sin(t * 0.13 + 1.9), 0.20 * cos(t * 0.15));
    accumLight += u_colorA * softOrb(p, mistA, 0.62 * sc, 2.1) * 0.20;
    accumLight += u_colorB * softOrb(p, mistB, 0.58 * sc, 2.1) * 0.18;

    for (int i = 0; i < 14; i++) {
      float fi = float(i);
      float seed = fi * 2.39996 + 1.17;
      float depthLayer = mod(fi, 3.0);

      float xBase = sin(t * (0.11 + 0.017 * mod(fi, 5.0)) + seed * 1.9) * 0.47 * aspect;
      float xFlutter = sin(t * (0.46 + 0.05 * depthLayer) + seed * 3.7) * 0.045 * aspect;
      float yDrift = fract(seed * 0.37 + t * (0.024 + 0.008 * mod(fi, 4.0))) - 0.5;
      float edgeFade = smoothstep(0.50, 0.36, abs(yDrift));
      float yFlutter = cos(t * (0.39 + 0.06 * mod(fi, 3.0)) + seed * 2.9) * 0.055;

      vec2 pos = vec2(xBase + xFlutter, yDrift * 0.96 + yFlutter);

      float wave = 0.5 + 0.5 * sin(t * (0.68 + 0.09 * mod(fi, 4.0)) + seed * 5.3);
      float pulse = (0.08 + 0.92 * pow(wave, 2.8)) * edgeFade;

      float sizeMul = (depthLayer < 0.5 ? 1.25 : (depthLayer < 1.5 ? 0.92 : 0.66)) * sc;
      float d = length(p - pos);
      float coreR = 0.014 * sizeMul;
      float haloR = 0.082 * sizeMul;

      float core = exp(-(d * d) / max(coreR * coreR, 0.00002));
      float halo = exp(-(d * d) / max(haloR * haloR, 0.0002));

      float huePhase = 0.5 + 0.5 * sin(t * 0.27 + fi * 1.31);
      vec3 baseTint = mix(u_colorA, u_colorB, huePhase);
      vec3 glowTint = mix(baseTint, u_colorC, 0.55 + 0.35 * (0.5 + 0.5 * cos(seed * 2.1 + t * 0.2)));
      vec3 coreTint = mix(glowTint, vec3(1.0, 0.96, 0.86), 0.38);

      accumLight += (coreTint * core * 0.88 + glowTint * halo * 0.36) * pulse;
    }
  }

  if (u_style > 2.5) {
    // 3: PSP WAVES — Thin sweeping XMB arcs over a quiet themed gradient.
    float gradientPhase = clamp(uv.y + 0.12 * sin(uv.x * 2.4 + t * 0.08), 0.0, 1.0);
    vec3 gradientTint = mix(u_colorA, u_colorB, gradientPhase);
    accumLight = gradientTint * (0.18 + 0.16 * gradientPhase);
    for (int i = 0; i < 4; i++) {
      float fi = float(i);
      float x = uv.x * 3.0 - 1.5;
      float waveScale = clamp(sc, 0.65, 1.35);
      float center = pspWaveHeight(x, t, fi, waveScale);
      float distanceToWave = abs(uv.y - center);
      float thickness = max(0.0018 * sc, 0.8 / u_resolution.y);
      float line = exp(-pow(distanceToWave / thickness, 2.0));
      float halo = exp(-pow(distanceToWave / (0.018 * sc), 2.0));
      float side = fi < 2.0 ? 1.0 : -1.0;
      float ribbonDistance = (uv.y - center) * side;
      float ribbonWidth = (0.09 + fi * 0.004) * clamp(sc, 0.65, 1.1);
      float ribbon = step(0.0, ribbonDistance)
        * (1.0 - smoothstep(0.0, ribbonWidth, ribbonDistance));
      vec3 tint = mix(mix(u_colorA, u_colorB, fi / 3.0), u_colorC, 0.35);
      tint = mix(tint, vec3(1.0), 0.26);
      accumLight += tint * (line * 0.70 + halo * 0.12 + ribbon * 0.32);
    }
  }

  float gain = u_intensity * (u_isLight > 0.5 ? 0.48 : 0.62);
  vec3 glow = accumLight * gain;
  glow = glow / (1.0 + glow * 0.85);

  if (u_transparentBg > 0.5) {
    if (u_isLight > 0.5) {
      float lum = clamp(max(glow.r, max(glow.g, glow.b)), 0.0, 0.65);
      vec3 normTint = glow / max(lum, 0.0001);
      float outAlpha = lum * 0.72;
      gl_FragColor = vec4(clamp(normTint * outAlpha, 0.0, 1.0), outAlpha);
    } else {
      vec3 g = clamp(glow, 0.0, 0.88);
      float peak = max(g.r, max(g.g, g.b));
      float outAlpha = clamp(peak * 0.56, 0.0, 0.76);
      float dither = (ign(gl_FragCoord.xy) - 0.5) * (1.5 / 255.0) * step(0.002, peak);
      gl_FragColor = vec4(clamp(g + vec3(dither), 0.0, 1.0), outAlpha);
    }
    return;
  }

  vec3 finalCol;
  if (u_isLight > 0.5) {
    float lum = clamp(max(glow.r, max(glow.g, glow.b)), 0.0, 0.55);
    vec3 normTint = glow / max(lum, 0.0001);
    vec3 targetTone = mix(u_bg, normTint, 0.45);
    finalCol = mix(u_bg, targetTone, lum);
  } else {
    finalCol = 1.0 - (1.0 - u_bg) * (1.0 - clamp(glow, 0.0, 0.78));
  }

  float dither = (ign(gl_FragCoord.xy) - 0.5) * (1.5 / 255.0);
  finalCol = clamp(finalCol + vec3(dither), 0.0, 1.0);

  gl_FragColor = vec4(finalCol, 1.0);
}
`;

function compileGlShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

export function initAmbientGlPipeline(canvas) {
  const gl = canvas.getContext('webgl', {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: 'low-power',
  });
  if (!gl) return null;

  const vs = compileGlShader(gl, gl.VERTEX_SHADER, AMBIENT_VERTEX_SHADER_SRC);
  const fs = compileGlShader(gl, gl.FRAGMENT_SHADER, AMBIENT_FRAGMENT_SHADER_SRC);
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

  const uniforms = {
    pos: gl.getAttribLocation(program, 'a_position'),
    uTime: gl.getUniformLocation(program, 'u_time'),
    uRes: gl.getUniformLocation(program, 'u_resolution'),
    uBg: gl.getUniformLocation(program, 'u_bg'),
    uColorA: gl.getUniformLocation(program, 'u_colorA'),
    uColorB: gl.getUniformLocation(program, 'u_colorB'),
    uColorC: gl.getUniformLocation(program, 'u_colorC'),
    uIntensity: gl.getUniformLocation(program, 'u_intensity'),
    uScale: gl.getUniformLocation(program, 'u_scale'),
    uStyle: gl.getUniformLocation(program, 'u_style'),
    uIsLight: gl.getUniformLocation(program, 'u_isLight'),
    uTransparentBg: gl.getUniformLocation(program, 'u_transparentBg'),
  };

  return {
    gl,
    program,
    buffer,
    uniforms,
    draw(state, elapsedSec, width, height) {
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.enableVertexAttribArray(uniforms.pos);
      gl.vertexAttribPointer(uniforms.pos, 2, gl.FLOAT, false, 0, 0);

      gl.uniform1f(uniforms.uTime, elapsedSec);
      gl.uniform2f(uniforms.uRes, width, height);
      gl.uniform3fv(uniforms.uBg, state.palette.baseRgb);
      gl.uniform3fv(uniforms.uColorA, state.palette.colorARgb);
      gl.uniform3fv(uniforms.uColorB, state.palette.colorBRgb);
      gl.uniform3fv(uniforms.uColorC, state.palette.colorCRgb);
      gl.uniform1f(uniforms.uIntensity, state.intensity);
      gl.uniform1f(uniforms.uScale, state.scale);
      gl.uniform1f(uniforms.uStyle, styleToShaderIndex(state.style));
      gl.uniform1f(uniforms.uIsLight, state.isLightTheme ? 1.0 : 0.0);
      gl.uniform1f(uniforms.uTransparentBg, state.transparentBg ? 1.0 : 0.0);

      gl.drawArrays(gl.TRIANGLES, 0, 6);
    },
    dispose() {
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    },
  };
}

function unitRgbToCssRgba(rgb, alpha) {
  const r = Math.round(Math.max(0, Math.min(1, rgb[0])) * 255);
  const g = Math.round(Math.max(0, Math.min(1, rgb[1])) * 255);
  const b = Math.round(Math.max(0, Math.min(1, rgb[2])) * 255);
  return `rgba(${r}, ${g}, ${b}, ${Number(alpha.toFixed(3))})`;
}

export function drawAmbientFallback2d(ctx2d, canvas, state, t) {
  if (!ctx2d) return;
  const w = canvas.width;
  const h = canvas.height;
  const { baseRgb, colorARgb, colorBRgb, colorCRgb } = state.palette;

  ctx2d.globalCompositeOperation = 'source-over';
  if (state.transparentBg) {
    ctx2d.clearRect(0, 0, w, h);
  } else {
    ctx2d.fillStyle = unitRgbToCssRgba(baseRgb, 1);
    ctx2d.fillRect(0, 0, w, h);
  }

  ctx2d.globalCompositeOperation = state.isLightTheme ? 'source-over' : 'lighter';
  const maxDim = Math.max(w, h);
  const effectiveIntensity = state.isLightTheme
    ? Math.pow(Math.max(0, Math.min(1, state.intensity)), 0.65)
    : state.intensity;
  const alphaBase = state.intensity * (state.isLightTheme ? 0.22 : 0.34);

  if (state.style === 'cosmos') {
    ctx2d.globalCompositeOperation = 'source-over';
    // Sample the same cloud field into bounded vertical gradients, avoiding pixel buffers.
    for (let column = 0; column < COSMOS_CLOUD_COLUMNS; column++) {
      const x = (column + 0.5) / COSMOS_CLOUD_COLUMNS;
      const gradient = ctx2d.createLinearGradient(0, h, 0, 0);
      for (let stop = 0; stop <= COSMOS_CLOUD_STOPS; stop++) {
        const y = stop / COSMOS_CLOUD_STOPS;
        const cloud = resolveMilkyWayField(x, y, t, state.scale);
        gradient.addColorStop(y, unitRgbToCssRgba(mixUnitRgb(colorARgb, colorBRgb, cloud.tint), cloud.opacity * effectiveIntensity));
      }
      ctx2d.fillStyle = gradient;
      ctx2d.fillRect(column * w / COSMOS_CLOUD_COLUMNS, 0, w / COSMOS_CLOUD_COLUMNS, h);
    }
    const cellSize = 0.055 / Math.max(0.65, Math.min(1.5, state.scale));
    const columns = Math.ceil(w / h / cellSize);
    const rows = Math.ceil(1 / cellSize);
    for (let column = 0; column < columns; column++) {
      for (let row = 0; row < rows; row++) {
        const star = resolveCosmosStar(column, row, t, state.scale);
        if (!star.visible) continue;
        const x = star.x * h;
        const y = (1 - star.y) * h;
        const radius = Math.max(star.radius * h, 0.55);
        const tint = state.isLightTheme
          ? mixUnitRgb(mixUnitRgb(colorARgb, colorBRgb, star.tint), [0.14, 0.18, 0.38], 0.32)
          : mixUnitRgb(mixUnitRgb(colorARgb, colorBRgb, star.tint), [1, 1, 1], 0.65);
        const gradient = ctx2d.createRadialGradient(x, y, 0, x, y, radius);
        gradient.addColorStop(0, unitRgbToCssRgba(tint, star.brightness * effectiveIntensity));
        gradient.addColorStop(1, unitRgbToCssRgba(tint, 0));
        ctx2d.fillStyle = gradient;
        ctx2d.fillRect(x - radius, y - radius, radius * 2, radius * 2);
      }
    }
    return;
  }

  if (state.style === 'dust') {
    ctx2d.globalCompositeOperation = 'source-over';
    for (let index = 0; index < DUST_MOTE_COUNT; index++) {
      const mote = resolveDustMote(index, t, state.scale);
      const x = mote.x * w;
      const y = (1 - mote.y) * h;
      const radius = Math.max(mote.radius * h, 0.45);
      const tint = mixUnitRgb(colorARgb, colorBRgb, mote.tint);
      const gradient = ctx2d.createRadialGradient(x, y, 0, x, y, radius);
      gradient.addColorStop(0, unitRgbToCssRgba(tint, mote.opacity * effectiveIntensity));
      gradient.addColorStop(0.15, unitRgbToCssRgba(tint, mote.opacity * effectiveIntensity));
      gradient.addColorStop(1, unitRgbToCssRgba(tint, 0));
      ctx2d.fillStyle = gradient;
      ctx2d.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    }
    return;
  }

  if (state.style === 'psp') {
    const gradient = ctx2d.createLinearGradient(0, h, w * 0.12 * Math.sin(t * 0.08), 0);
    gradient.addColorStop(0, unitRgbToCssRgba(colorARgb, alphaBase * 0.18));
    gradient.addColorStop(1, unitRgbToCssRgba(colorBRgb, alphaBase * 0.34));
    ctx2d.fillStyle = gradient;
    ctx2d.fillRect(0, 0, w, h);
    for (let index = 0; index < 4; index++) {
      const tint = mixUnitRgb(mixUnitRgb(mixUnitRgb(colorARgb, colorBRgb, index / 3), colorCRgb, 0.35), [1, 1, 1], 0.26);
      // Narrow filled strips follow the curve, keeping the fade on one side only.
      const side = index < 2 ? 1 : -1;
      const ribbonWidth = (0.09 + index * 0.004) * Math.max(0.65, Math.min(1.1, state.scale));
      for (let strip = 0; strip < 16; strip++) {
        const near = ribbonWidth * strip / 16 * side;
        const far = ribbonWidth * (strip + 1) / 16 * side;
        const opacity = resolvePspWaveRibbonOpacity((near + far) / 2, index, state.scale);
        ctx2d.beginPath();
        for (let step = 0; step <= 80; step++) {
          const x = step / 80;
          const y = (1 - resolvePspWaveHeight(x, t, index, state.scale) - near) * h;
          if (step === 0) ctx2d.moveTo(x * w, y);
          else ctx2d.lineTo(x * w, y);
        }
        for (let step = 80; step >= 0; step--) {
          const x = step / 80;
          ctx2d.lineTo(x * w, (1 - resolvePspWaveHeight(x, t, index, state.scale) - far) * h);
        }
        ctx2d.closePath();
        ctx2d.fillStyle = unitRgbToCssRgba(tint, alphaBase * 0.32 * opacity);
        ctx2d.fill();
      }
      ctx2d.beginPath();
      for (let step = 0; step <= 80; step++) {
        const x = step / 80;
        const y = (1 - resolvePspWaveHeight(x, t, index, state.scale)) * h;
        if (step === 0) ctx2d.moveTo(x * w, y);
        else ctx2d.lineTo(x * w, y);
      }
      ctx2d.strokeStyle = unitRgbToCssRgba(tint, alphaBase * 0.12);
      ctx2d.lineWidth = Math.max(2, h * 0.018 * state.scale);
      ctx2d.stroke();
      ctx2d.strokeStyle = unitRgbToCssRgba(tint, alphaBase * 0.70);
      ctx2d.lineWidth = Math.max(1, h * 0.0036 * state.scale);
      ctx2d.stroke();
    }
    ctx2d.globalCompositeOperation = 'source-over';
    return;
  }

  const orbs = [
    {
      x: w * (0.22 + 0.14 * Math.sin(t * 0.31 + 0.4)),
      y: h * (0.30 + 0.16 * Math.cos(t * 0.23 + 1.1)),
      r: maxDim * 0.48 * state.scale,
      rgb: mixUnitRgb(colorARgb, colorCRgb, 0.5 + 0.5 * Math.sin(t * 0.35)),
    },
    {
      x: w * (0.78 + 0.14 * Math.cos(t * 0.27 + 2.2)),
      y: h * (0.72 + 0.16 * Math.sin(t * 0.21 + 0.7)),
      r: maxDim * 0.50 * state.scale,
      rgb: mixUnitRgb(colorBRgb, colorARgb, 0.5 + 0.5 * Math.cos(t * 0.29 + 1.4)),
    },
    {
      x: w * (0.50 + 0.20 * Math.sin(t * 0.19 + 3.6)),
      y: h * (0.20 + 0.22 * Math.cos(t * 0.16 + 1.9)),
      r: maxDim * 0.40 * state.scale,
      rgb: colorCRgb,
    },
  ];

  for (const orb of orbs) {
    const grad = ctx2d.createRadialGradient(orb.x, orb.y, 0, orb.x, orb.y, Math.max(4, orb.r));
    grad.addColorStop(0, unitRgbToCssRgba(orb.rgb, alphaBase));
    grad.addColorStop(0.55, unitRgbToCssRgba(orb.rgb, alphaBase * 0.38));
    grad.addColorStop(1, unitRgbToCssRgba(orb.rgb, 0));
    ctx2d.fillStyle = grad;
    ctx2d.fillRect(0, 0, w, h);
  }
}
