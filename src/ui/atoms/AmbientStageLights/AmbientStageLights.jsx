import React, { useContext, useEffect, useRef } from 'react';
import { AmbientSurfaceContext } from './ambientSurfaceContext.js';
import {
  DEFAULT_AMBIENT_FPS,
  computeAmbientBufferSize,
  parseCssColorToUnitRgb,
  resolveAmbientRuntimeParams,
  resolveEffectiveLightPalette,
} from './ambientLightsMath.js';
import {
  drawAmbientFallback2d,
  initAmbientGlPipeline,
} from './ambientLightsShader.js';
import './AmbientStageLights.css';

function readRootAmbientSnapshot() {
  const root = document.documentElement;
  const cs = getComputedStyle(root);
  const getVar = (name) => cs.getPropertyValue(name).trim();

  const hasBackdropImage =
    root.getAttribute('data-backdrop-mode') === 'image' &&
    Boolean(root.getAttribute('data-bg-src'));

  return {
    isLightTheme: root.getAttribute('data-theme') === 'light',
    domLowGpu: root.getAttribute('data-gpu-mode') === 'low',
    domReducedMotion: root.getAttribute('data-reduced-motion') === 'true',
    domHasBackdropImage: hasBackdropImage,
    domHasBackdropPattern: root.getAttribute('data-backdrop-mode') === 'jrpg-pattern',
    cssEnabled: getVar('--bb-ambient-enabled') || '1',
    cssStyle: getVar('--bb-ambient-style') || 'aura',
    cssIntensity: getVar('--bb-ambient-intensity') || '0.34',
    cssSpeed: getVar('--bb-ambient-speed') || '0.45',
    cssScale: getVar('--bb-ambient-scale') || '1',
    cssResolution: getVar('--bb-ambient-resolution') || 'low',
    bgRgb: parseCssColorToUnitRgb(
      getVar('--bb-ambient-base') || getVar('--md-sys-color-background') || '#111115',
      [0.067, 0.067, 0.082],
    ),
    colorARgb: parseCssColorToUnitRgb(
      getVar('--bb-ambient-color-a') || getVar('--md-sys-color-primary') || '#6575B3',
      [0.396, 0.459, 0.702],
    ),
    colorBRgb: parseCssColorToUnitRgb(
      getVar('--bb-ambient-color-b') || getVar('--md-sys-color-secondary') || '#6D6D83',
      [0.427, 0.427, 0.514],
    ),
    colorCRgb: parseCssColorToUnitRgb(
      getVar('--bb-ambient-color-c') || getVar('--md-sys-color-tertiary') || '#8294C4',
      [0.51, 0.58, 0.769],
    ),
  };
}

function buildResolvedAmbientState(p, dom) {
  const runtime = resolveAmbientRuntimeParams({
    propEnabled: p.enabled,
    propStyle: p.lightStyle,
    propIntensity: p.intensity,
    propSpeed: p.speed,
    propScale: p.scale,
    propTransparentBg: p.transparentBg,
    propResolution: p.resolution,
    cssEnabled: dom.cssEnabled,
    cssStyle: dom.cssStyle,
    cssIntensity: dom.cssIntensity,
    cssSpeed: dom.cssSpeed,
    cssScale: dom.cssScale,
    cssResolution: dom.cssResolution,
    domHasBackdropImage: dom.domHasBackdropImage,
    domHasBackdropPattern: dom.domHasBackdropPattern,
  });

  const effectiveLowGpu =
    typeof p.lowGpu === 'boolean' ? p.lowGpu : dom.domLowGpu && dom.cssEnabled !== '1';
  const isOff = !runtime.enabled || runtime.intensity <= 0.005 || effectiveLowGpu;

  const baseRgb = p.baseColor ? parseCssColorToUnitRgb(p.baseColor, dom.bgRgb) : dom.bgRgb;
  const rawA = p.colorA ? parseCssColorToUnitRgb(p.colorA, dom.colorARgb) : dom.colorARgb;
  const rawB = p.colorB ? parseCssColorToUnitRgb(p.colorB, dom.colorBRgb) : dom.colorBRgb;
  const rawC = p.colorC
    ? parseCssColorToUnitRgb(p.colorC, dom.colorCRgb)
    : p.colorA && p.colorB
      ? null
      : dom.colorCRgb;

  const palette = resolveEffectiveLightPalette({
    style: runtime.style,
    isLightTheme: dom.isLightTheme,
    baseRgb,
    colorARgb: rawA,
    colorBRgb: rawB,
    colorCRgb: rawC,
  });

  return {
    ...runtime,
    isOff,
    isLightTheme: dom.isLightTheme,
    reducedMotion: dom.domReducedMotion,
    paused: Boolean(p.paused),
    fpsLimit: Math.max(1, Math.min(60, Number(p.fpsLimit) || DEFAULT_AMBIENT_FPS)),
    palette,
  };
}


/**
 * Pure M3 Atmospheric Stage Lights Atom (`src/ui/atoms/AmbientStageLights`).
 * Controlled via props (in `TokenSandbox`) or `:root` `--bb-ambient-*` CSS tokens.
 */
export function AmbientStageLights({
  enabled,
  lightStyle,
  intensity,
  speed,
  scale,
  colorA,
  colorB,
  colorC,
  baseColor,
  transparentBg,
  resolution,
  fpsLimit = DEFAULT_AMBIENT_FPS,
  paused = false,
  lowGpu,
  className = '',
  style,
}) {
  const scene = useContext(AmbientSurfaceContext);
  const sceneRef = useRef(scene);
  sceneRef.current = scene;
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const wakeRef = useRef(null);

  const propsRef = useRef({});
  propsRef.current = {
    enabled,
    lightStyle,
    intensity,
    speed,
    scale,
    colorA,
    colorB,
    colorC,
    baseColor,
    transparentBg,
    resolution,
    fpsLimit,
    paused,
    lowGpu,
  };

  useEffect(() => {
    wakeRef.current?.();
  }, [
    enabled,
    lightStyle,
    intensity,
    speed,
    scale,
    colorA,
    colorB,
    colorC,
    baseColor,
    transparentBg,
    resolution,
    fpsLimit,
    paused,
    lowGpu,
  ]);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas || typeof window === 'undefined') return undefined;

    const pipeline = initAmbientGlPipeline(canvas);
    const ctx2d = pipeline ? null : canvas.getContext('2d', { alpha: true });
    let cachedDom = readRootAmbientSnapshot();

    const syncVisibilityClass = (isOff) => {
      container.classList.toggle('bb-ambient-lights--off', isOff);
    };

    const syncCanvasDimensions = () => {
      const cssW = Math.max(1, container.clientWidth || container.getBoundingClientRect().width || 1);
      const cssH = Math.max(1, container.clientHeight || container.getBoundingClientRect().height || 1);
      const quality = buildResolvedAmbientState(propsRef.current, cachedDom).resolution;
      const { width, height } = computeAmbientBufferSize(cssW, cssH, window.devicePixelRatio || 1, quality);
      const changed = canvas.width !== width || canvas.height !== height;
      if (changed) {
        canvas.width = width;
        canvas.height = height;
        if (pipeline) pipeline.gl.viewport(0, 0, width, height);
      }
      return changed;
    };

    let rafId = 0;
    let isVisible = true;
    let lastNow = performance.now();
    let lastDrawNow = 0;
    let elapsedSec = (lastNow * 0.00035) % 10000;

    const drawFrame = (now, precomputedState = null) => {
      const state = precomputedState || buildResolvedAmbientState(propsRef.current, cachedDom);
      syncVisibilityClass(state.isOff);
      if (state.isOff) {
        sceneRef.current?.publishFrame(canvas, false);
        return;
      }

      const dt = Math.max(0, Math.min(0.1, (now - lastNow) * 0.001));
      lastNow = now;
      lastDrawNow = now;
      if (!state.reducedMotion && !state.paused) elapsedSec += dt * state.speed;

      if (pipeline) {
        pipeline.draw(state, elapsedSec, canvas.width, canvas.height);
      } else {
        drawAmbientFallback2d(ctx2d, canvas, state, elapsedSec);
      }
      sceneRef.current?.publishFrame(canvas, true, state.resolution);
    };

    const shouldAnimate = (state) =>
      !state.isOff &&
      isVisible &&
      !document.hidden &&
      !state.paused &&
      !state.reducedMotion &&
      state.speed > 0.001;

    const stopLoop = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const renderLoop = (now) => {
      const state = buildResolvedAmbientState(propsRef.current, cachedDom);
      if (!shouldAnimate(state)) {
        syncVisibilityClass(state.isOff);
        rafId = 0;
        return;
      }
      rafId = requestAnimationFrame(renderLoop);
      if (lastDrawNow > 0 && now - lastDrawNow < 1000 / state.fpsLimit - 1.5) return;
      drawFrame(now, state);
    };

    const syncLoop = (forceRedraw = false) => {
      const state = buildResolvedAmbientState(propsRef.current, cachedDom);
      syncVisibilityClass(state.isOff);
      if (state.isOff) {
        sceneRef.current?.publishFrame(canvas, false);
        stopLoop();
        return;
      }
      syncCanvasDimensions();
      if (shouldAnimate(state)) {
        if (!rafId) {
          lastNow = performance.now();
          lastDrawNow = 0;
          if (forceRedraw) drawFrame(lastNow, state);
          rafId = requestAnimationFrame(renderLoop);
        } else if (forceRedraw) {
          drawFrame(performance.now(), state);
        }
      } else {
        stopLoop();
        if (forceRedraw && isVisible && !document.hidden) {
          lastNow = performance.now();
          drawFrame(lastNow, state);
        }
      }
    };

    syncCanvasDimensions();
    syncLoop(true);

    wakeRef.current = () => {
      cachedDom = readRootAmbientSnapshot();
      syncLoop(true);
    };
    const unbindRenderer = sceneRef.current?.bindRenderer(wakeRef.current);

    const themeMo = new MutationObserver(() => {
      cachedDom = readRootAmbientSnapshot();
      syncLoop(true);
    });
    themeMo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: [
        'style',
        'class',
        'data-theme',
        'data-gpu-mode',
        'data-reduced-motion',
        'data-backdrop-mode',
        'data-bg-src',
      ],
    });

    const ro = new ResizeObserver(() => {
      if (syncCanvasDimensions()) syncLoop(true);
    });
    ro.observe(container);

    const io = new IntersectionObserver(
      (entries) => {
        isVisible = entries[0]?.isIntersecting ?? true;
        syncLoop(true);
      },
      { threshold: 0.01 },
    );
    io.observe(container);

    const onVisibilityChange = () => syncLoop(!document.hidden);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      unbindRenderer?.();
      wakeRef.current = null;
      stopLoop();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      ro.disconnect();
      io.disconnect();
      themeMo.disconnect();
      pipeline?.dispose();
    };
  }, []);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className={['bb-ambient-lights', className].filter(Boolean).join(' ')}
      style={style}
    >
      <canvas ref={canvasRef} className="bb-ambient-lights__canvas" />
    </div>
  );
}
