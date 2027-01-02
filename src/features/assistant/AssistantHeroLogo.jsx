import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BRAND_LOGO_PATH_D } from '@ui/atoms/BrandLogo/BrandLogo.jsx';
import './AssistantHeroLogo.css';

const VERTEX_SHADER_SRC = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER_SRC = `
precision mediump float;
varying vec2 v_uv;

uniform float u_time;
uniform vec2 u_pointer;
uniform vec3 u_colA;
uniform vec3 u_colB;
uniform vec3 u_colC;
uniform sampler2D u_heightMap;
uniform float u_volumetric;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = rot * p * 2.02 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return v;
}

vec3 prismPalette(float t) {
  vec3 a = vec3(0.68, 0.66, 0.78);
  vec3 b = vec3(0.32, 0.30, 0.34);
  vec3 c = vec3(1.0, 1.0, 1.0);
  vec3 d = vec3(0.08, 0.33, 0.62);
  return a + b * cos(6.28318 * (c * t + d));
}

float sampleHeight(vec2 uv) {
  // Flip Y because 2D canvas origin is top-left while WebGL UV origin is bottom-left
  return texture2D(u_heightMap, vec2(uv.x, 1.0 - uv.y)).r;
}

void main() {
  vec2 uv = v_uv;
  float t = u_time * 0.28;

  // Compute 3D beveled surface normal from precomputed heightmap
  vec3 normal = vec3(0.0, 0.0, 1.0);
  float height = 1.0;
  if (u_volumetric > 0.5) {
    float eps = 0.012;
    height = sampleHeight(uv);
    float hL = sampleHeight(uv - vec2(eps, 0.0));
    float hR = sampleHeight(uv + vec2(eps, 0.0));
    float hD = sampleHeight(uv - vec2(0.0, eps));
    float hU = sampleHeight(uv + vec2(0.0, eps));
    vec2 grad = vec2(hL - hR, hD - hU) * 3.8;
    normal = normalize(vec3(grad.x, grad.y, 0.62));
  }

  // Refract UVs slightly along the beveled crystal normal
  vec2 refrUv = uv + normal.xy * (0.045 * u_volumetric);

  // Domain-warped liquid pearl flow
  vec2 p = (refrUv - 0.5) * 2.4;
  vec2 ptrOffset = (u_pointer - 0.5) * 0.45;
  vec2 q = vec2(
    fbm(p + vec2(0.0, t * 0.6) - ptrOffset * 0.6),
    fbm(p + vec2(4.2, -t * 0.5) + ptrOffset * 0.4)
  );
  float f = fbm(p + 2.1 * q + vec2(t * 0.35, -t * 0.25));

  // Theme-harmonized liquid base
  vec3 base = mix(u_colA, u_colB, smoothstep(0.18, 0.82, f));
  base = mix(base, u_colC, smoothstep(0.42, 0.92, q.x * 0.65 + q.y * 0.35) * 0.55);

  // Iridescent prismatic interference shifted by surface normal angle
  float angleShift = dot(uv - 0.5, normalize(vec2(0.7, 0.72) + ptrOffset)) + dot(normal.xy, vec2(0.55, -0.45));
  float iridescence = sin((f * 4.5 + angleShift * 3.4 - t * 1.1) * 3.14159) * 0.5 + 0.5;
  vec3 opal = prismPalette(f * 0.85 + angleShift * 0.55 + t * 0.22);
  vec3 col = mix(base, opal, 0.38 + 0.22 * iridescence);

  if (u_volumetric > 0.5) {
    // 3D Blinn-Phong lighting with interactive cursor key light + soft rim light
    vec3 lightDir = normalize(vec3((u_pointer - 0.5) * 2.2, 1.35));
    vec3 viewDir = vec3(0.0, 0.0, 1.0);
    vec3 halfVec = normalize(lightDir + viewDir);

    float diffuse = max(dot(normal, lightDir), 0.0);
    float specBroad = pow(max(dot(normal, halfVec), 0.0), 16.0);
    float specTight = pow(max(dot(normal, halfVec), 0.0), 64.0);

    // Secondary cool fill light from bottom-left for jewel depth
    vec3 fillDir = normalize(vec3(-0.7, -0.6, 0.8));
    float fillDiff = max(dot(normal, fillDir), 0.0);

    // Fresnel edge luminance on beveled slopes
    float fresnel = pow(1.0 - max(dot(normal, viewDir), 0.0), 2.4);

    // Shade sculpted volume (darker in bevel crevices, luminous on raised facets)
    float bevelShade = mix(0.62, 1.14, diffuse * 0.75 + fillDiff * 0.25);
    col *= bevelShade * mix(0.78, 1.06, smoothstep(0.05, 0.85, height));

    // Add prismatic Fresnel rim + crisp specular glints
    col += mix(opal, vec3(1.0), 0.55) * fresnel * 0.52;
    col += vec3(0.96, 0.97, 1.0) * (specBroad * 0.36 + specTight * 0.82);
  } else {
    // Flat cursor specular highlight
    float ptrDist = length(uv - u_pointer);
    float spec = exp(-ptrDist * ptrDist * 5.2);
    float sharpSpec = exp(-ptrDist * ptrDist * 22.0);
    col += vec3(0.95, 0.96, 1.0) * (spec * 0.34 + sharpSpec * 0.42);
  }

  // Periodic diagonal crystalline sheen wave
  float sweepPos = fract(u_time * 0.14) * 2.6 - 0.8;
  float sweepDiag = (uv.x * 0.75 + uv.y * 0.65) - sweepPos;
  float sweep = exp(-sweepDiag * sweepDiag * 42.0) * 0.34;
  col += mix(opal, vec3(1.0), 0.65) * sweep;

  // Breathing celestial core glow around the central 4-point star
  vec2 starCenter = vec2(0.50, 0.52);
  float starDist = length(uv - starCenter);
  float breathe = 0.82 + 0.18 * sin(u_time * 1.85);
  float coreGlow = exp(-starDist * starDist * 14.0) * 0.52 * breathe;
  col += mix(vec3(1.0, 0.97, 0.92), u_colC, 0.25) * coreGlow;

  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

function parseCssColorToVec3(raw, fallback) {
  if (!raw || typeof document === 'undefined') return fallback;
  const trimmed = String(raw).trim();
  const hexMatch = trimmed.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hexMatch) {
    let hex = hexMatch[1];
    if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('');
    return [
      parseInt(hex.slice(0, 2), 16) / 255,
      parseInt(hex.slice(2, 4), 16) / 255,
      parseInt(hex.slice(4, 6), 16) / 255,
    ];
  }
  const rgbMatch = trimmed.match(/rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)/i);
  if (rgbMatch) {
    return [
      Math.min(1, Math.max(0, Number(rgbMatch[1]) / 255)),
      Math.min(1, Math.max(0, Number(rgbMatch[2]) / 255)),
      Math.min(1, Math.max(0, Number(rgbMatch[3]) / 255)),
    ];
  }
  return fallback;
}

function readThemePalette() {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return {
      colA: [0.46, 0.53, 0.92],
      colB: [0.68, 0.52, 0.94],
      colC: [0.88, 0.92, 1.0],
    };
  }
  const style = window.getComputedStyle(document.documentElement);
  const colA = parseCssColorToVec3(style.getPropertyValue('--md-sys-color-primary'), [0.46, 0.53, 0.92]);
  const colB = parseCssColorToVec3(style.getPropertyValue('--md-sys-color-tertiary'), [0.68, 0.52, 0.94]);
  const colC = parseCssColorToVec3(style.getPropertyValue('--md-sys-color-primary-container'), [0.85, 0.9, 1.0]);
  return { colA, colB, colC };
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

/**
 * Generates a smooth multi-radius blurred bevel heightmap from BRAND_LOGO_PATH_D
 * on an offscreen 2D canvas so the WebGL shader can compute true 3D facet normals.
 */
function buildBevelHeightmapCanvas(dim = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = dim;
  canvas.height = dim;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, dim, dim);

  const path = new Path2D(BRAND_LOGO_PATH_D);
  const scale = dim / 726;

  // Layer progressive blurs to approximate a smooth rounded crystal bevel profile
  const passes = [
    { blur: dim * 0.055, alpha: 0.45 },
    { blur: dim * 0.028, alpha: 0.42 },
    { blur: dim * 0.012, alpha: 0.35 },
    { blur: 0, alpha: 0.25 },
  ];

  for (const pass of passes) {
    ctx.save();
    ctx.filter = pass.blur > 0 ? `blur(${pass.blur.toFixed(1)}px)` : 'none';
    ctx.globalAlpha = pass.alpha;
    ctx.fillStyle = '#ffffff';
    ctx.translate(0, dim);
    ctx.scale(scale * 0.1, -scale * 0.1);
    ctx.fill(path);
    ctx.restore();
  }

  return canvas;
}

const SPARKLES = [
  { x: '16%', y: '18%', size: 8, delay: '0s', duration: '3.6s' },
  { x: '86%', y: '22%', size: 10, delay: '1.1s', duration: '4.1s' },
  { x: '12%', y: '78%', size: 7, delay: '2.0s', duration: '3.4s' },
  { x: '88%', y: '74%', size: 8, delay: '0.6s', duration: '3.9s' },
];

const EXTRUSION_LAYERS = [1, 2, 3, 4, 5, 6];

export function AssistantHeroLogo({ size = 116, lowGpu = false, volumetric = true }) {
  const wrapRef = useRef(null);
  const stageRef = useRef(null);
  const shadowRef = useRef(null);
  const canvasRef = useRef(null);
  const [webglReady, setWebglReady] = useState(false);

  const maskDataUri = useMemo(() => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 726 726"><path d="${BRAND_LOGO_PATH_D}" transform="translate(0,726) scale(0.1,-0.1)" fill="#ffffff"/></svg>`;
    return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  }, []);

  useEffect(() => {
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const isLowGpuDom =
      typeof document !== 'undefined' &&
      document.documentElement.getAttribute('data-gpu-mode') === 'low';

    if (lowGpu || reducedMotion || isLowGpuDom) {
      setWebglReady(false);
      return undefined;
    }

    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const gl = canvas.getContext('webgl', {
      alpha: true,
      antialias: true,
      premultipliedAlpha: true,
      powerPreference: 'default',
    });
    if (!gl) {
      setWebglReady(false);
      return undefined;
    }

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
    if (!vs || !fs) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      setWebglReady(false);
      return undefined;
    }

    const program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      setWebglReady(false);
      return undefined;
    }

    gl.useProgram(program);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW,
    );

    const aPos = gl.getAttribLocation(program, 'a_pos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    // Upload bevel heightmap texture
    const heightTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, heightTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const heightCanvas = buildBevelHeightmapCanvas(256);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, heightCanvas);

    const uTime = gl.getUniformLocation(program, 'u_time');
    const uPointer = gl.getUniformLocation(program, 'u_pointer');
    const uColA = gl.getUniformLocation(program, 'u_colA');
    const uColB = gl.getUniformLocation(program, 'u_colB');
    const uColC = gl.getUniformLocation(program, 'u_colC');
    const uHeightMap = gl.getUniformLocation(program, 'u_heightMap');
    const uVolumetric = gl.getUniformLocation(program, 'u_volumetric');
    gl.uniform1i(uHeightMap, 0);

    let palette = readThemePalette();
    const syncPalette = () => {
      palette = readThemePalette();
    };
    const themeObserver = new MutationObserver(syncPalette);
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'style', 'class'],
    });

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const px = Math.max(128, Math.round(size * dpr));
    canvas.width = px;
    canvas.height = px;
    gl.viewport(0, 0, px, px);

    const targetPtr = { x: 0.5, y: 0.45 };
    const currentPtr = { x: 0.5, y: 0.45 };

    const handlePointerMove = (e) => {
      const rect = wrapRef.current?.getBoundingClientRect();
      if (!rect) return;
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = (e.clientX - cx) / Math.max(rect.width * 2.4, 240);
      const dy = (e.clientY - cy) / Math.max(rect.height * 2.4, 240);
      targetPtr.x = Math.max(0.05, Math.min(0.95, 0.5 + dx * 0.5));
      targetPtr.y = Math.max(0.05, Math.min(0.95, 0.5 - dy * 0.5));
    };

    const handlePointerLeave = () => {
      targetPtr.x = 0.5;
      targetPtr.y = 0.45;
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerleave', handlePointerLeave, { passive: true });

    setWebglReady(true);

    let rafId = 0;
    const startMs = performance.now();

    const renderFrame = (now) => {
      if (!document.hidden) {
        currentPtr.x += (targetPtr.x - currentPtr.x) * 0.08;
        currentPtr.y += (targetPtr.y - currentPtr.y) * 0.08;

        const elapsed = (now - startMs) * 0.001;
        gl.uniform1f(uTime, elapsed);
        gl.uniform2f(uPointer, currentPtr.x, currentPtr.y);
        gl.uniform3fv(uColA, palette.colA);
        gl.uniform3fv(uColB, palette.colB);
        gl.uniform3fv(uColC, palette.colC);
        gl.uniform1f(uVolumetric, volumetric ? 1.0 : 0.0);
        gl.drawArrays(gl.TRIANGLES, 0, 6);

        if (volumetric && stageRef.current) {
          // Gentle autonomous float + interactive 3D tilt following cursor
          const idleY = Math.sin(elapsed * 1.15) * 3.5;
          const idleRotY = Math.sin(elapsed * 0.72) * 5.0;
          const idleRotX = Math.cos(elapsed * 0.6) * 3.0;
          const tiltY = (currentPtr.x - 0.5) * 28 + idleRotY;
          const tiltX = (currentPtr.y - 0.5) * 24 + idleRotX;
          stageRef.current.style.transform = `translate3d(0, ${idleY.toFixed(2)}px, 0) rotateX(${tiltX.toFixed(2)}deg) rotateY(${tiltY.toFixed(2)}deg)`;
          if (shadowRef.current) {
            const shadowX = -(currentPtr.x - 0.5) * 14;
            const shadowScale = 1 - idleY * 0.015;
            shadowRef.current.style.transform = `translate3d(${shadowX.toFixed(2)}px, 0, 0) scale(${shadowScale.toFixed(3)})`;
          }
        }
      }
      rafId = window.requestAnimationFrame(renderFrame);
    };
    rafId = window.requestAnimationFrame(renderFrame);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerleave', handlePointerLeave);
      themeObserver.disconnect();
      gl.deleteTexture(heightTex);
      gl.deleteBuffer(buf);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
  }, [size, lowGpu, volumetric]);

  const show3d = volumetric && !lowGpu;

  return (
    <div
      ref={wrapRef}
      className={`bb-assistant-prism-logo${show3d ? ' is-volumetric' : ''}`}
      style={{ width: size, height: size }}
      aria-label="NexusTavern"
      role="img"
    >
      <div className="bb-assistant-prism-logo__aura" aria-hidden="true" />

      <div ref={stageRef} className="bb-assistant-prism-logo__stage">
        {/* 3D Extruded crystal thickness layers behind the main prism face */}
        {show3d &&
          EXTRUSION_LAYERS.map((layerIdx) => (
            <div
              key={layerIdx}
              className="bb-assistant-prism-logo__extrusion"
              aria-hidden="true"
              style={{
                WebkitMaskImage: maskDataUri,
                maskImage: maskDataUri,
                transform: `translateZ(${-layerIdx * 1.65}px)`,
                opacity: Math.max(0.22, 0.72 - layerIdx * 0.08),
              }}
            />
          ))}

        <div
          className="bb-assistant-prism-logo__masked"
          style={{
            WebkitMaskImage: maskDataUri,
            maskImage: maskDataUri,
          }}
        >
          <div className={`bb-assistant-prism-logo__fallback${webglReady ? ' is-hidden' : ''}`} />
          <canvas
            ref={canvasRef}
            className={`bb-assistant-prism-logo__canvas${webglReady ? ' is-ready' : ''}`}
            aria-hidden="true"
          />
        </div>

        {/* Crisp crystalline edge specular rim */}
        <svg
          className="bb-assistant-prism-logo__rim"
          viewBox="0 0 726 726"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="bb-prism-rim-grad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.82" />
              <stop offset="48%" stopColor="var(--md-sys-color-primary)" stopOpacity="0.24" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="0.6" />
            </linearGradient>
          </defs>
          <path
            d={BRAND_LOGO_PATH_D}
            transform="translate(0,726) scale(0.1,-0.1)"
            fill="none"
            stroke="url(#bb-prism-rim-grad)"
            strokeWidth="40"
            strokeLinejoin="round"
          />
        </svg>
      </div>

      {/* Floating ambient shadow underneath the 3D relic */}
      {show3d && <div ref={shadowRef} className="bb-assistant-prism-logo__shadow" aria-hidden="true" />}

      {/* Delicate floating starlight sparkles */}
      {!lowGpu &&
        SPARKLES.map((sp, i) => (
          <svg
            key={i}
            className="bb-assistant-prism-logo__sparkle"
            viewBox="-24 -24 48 48"
            style={{
              left: sp.x,
              top: sp.y,
              width: sp.size,
              height: sp.size,
              animationDelay: sp.delay,
              animationDuration: sp.duration,
            }}
            aria-hidden="true"
          >
            <path
              d="M0 -22 C2.5 -6 6 -2.5 22 0 C6 2.5 2.5 6 0 22 C-2.5 6 -6 2.5 -22 0 C-6 -2.5 -2.5 -6 0 -22 Z"
              fill="currentColor"
            />
          </svg>
        ))}
    </div>
  );
}
