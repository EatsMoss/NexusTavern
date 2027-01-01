import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BrandLogo } from '../../atoms/BrandLogo/BrandLogo.jsx';
import { Badge } from '../../atoms/Badge/Badge.jsx';
import './SplashScreen.css';
import { APP_VERSION } from '@core/appVersion.js';
import {
  SPLASH_EXIT_STYLE_OPTIONS,
  SPLASH_RESOLUTION_OPTIONS,
  easeSplashMistProgress,
  initSplashMistGl,
  normalizeSplashExitStyle,
  normalizeSplashResolution,
  readSplashMistPalette,
  resolveSplashCanvasDimensions,
  resolveSplashExitDurationMs,
} from './splashMistShader.js';

export { APP_VERSION, SPLASH_EXIT_STYLE_OPTIONS, SPLASH_RESOLUTION_OPTIONS };

function prefersReducedMotion() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return Boolean(window.matchMedia('(prefers-reduced-motion: reduce)')?.matches);
}

/**
 * Lightweight frameless M3 Splash Screen for NexusTavern.
 * Uses ambient M3 theme colors, a 2x (`145px`) inline vector emblem that fills
 * bottom-to-top with celestial shimmer light, boot stage copy, and the tonal
 * version badge underneath. On exit, supports diagonal WebGL shader transitions
 * ('mist' | 'oil') with configurable render resolution, or a classic 'fade'.
 */
export function SplashScreen({
  open = true,
  exiting = false,
  inline = false,
  title = 'NexusTavern',
  statusText = '',
  stepLabel = '',
  versionBadge = APP_VERSION,
  progress = null, // number 0..100 or null for indeterminate celestial wave
  lowGpu = false,
  exitStyle = 'mist', // 'mist' | 'oil' | 'fade'
  exitResolution = 'medium', // 'low' | 'medium' | 'high' | 'native'
  actions = null,
  onBackdropClick,
  className = '',
}) {
  const rootRef = useRef(null);
  const centerRef = useRef(null);
  const canvasRef = useRef(null);
  const glPipelineRef = useRef(null);
  const [webglReady, setWebglReady] = useState(false);

  const normalizedStyle = normalizeSplashExitStyle(exitStyle);
  const normalizedResolution = normalizeSplashResolution(exitResolution);
  const reducedMotion = prefersReducedMotion();
  const shaderEnabled = !inline && !lowGpu && !reducedMotion && normalizedStyle !== 'fade';
  const shouldKeepMistGl = (open || exiting) && shaderEnabled;

  // Pre-warm the WebGL shader while the splash is visible so frame 0 of exit has no stutter.
  useEffect(() => {
    if (!shouldKeepMistGl) return undefined;
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const pipeline = initSplashMistGl(canvas);
    if (!pipeline) {
      setWebglReady(false);
      return undefined;
    }

    glPipelineRef.current = pipeline;
    setWebglReady(true);

    return () => {
      glPipelineRef.current = null;
      setWebglReady(false);
      pipeline.dispose();
    };
  }, [shouldKeepMistGl]);

  // Drive the diagonal bottom-left -> top-right shader exit synchronously.
  useLayoutEffect(() => {
    const rootEl = rootRef.current;
    const centerEl = centerRef.current;

    if (!exiting || !shaderEnabled || !rootEl) {
      if (rootEl) {
        rootEl.style.removeProperty('--bb-splash-css-wipe');
      }
      if (centerEl) {
        centerEl.style.removeProperty('--bb-splash-wipe');
        centerEl.style.removeProperty('--bb-splash-drift');
        centerEl.style.removeProperty('--bb-splash-fade');
      }
      return undefined;
    }

    const pipeline = glPipelineRef.current;
    const palette = readSplashMistPalette();
    const durationMs = resolveSplashExitDurationMs(normalizedStyle);
    const isOil = normalizedStyle === 'oil';

    const resolveCanvasSize = () => {
      const rect = rootEl.getBoundingClientRect();
      const cssW = Math.max(1, rect.width || window.innerWidth || 1);
      const cssH = Math.max(1, rect.height || window.innerHeight || 1);
      return resolveSplashCanvasDimensions(
        cssW,
        cssH,
        window.devicePixelRatio || 1,
        normalizedResolution,
      );
    };

    const applyFrame = (rawT) => {
      const p = easeSplashMistProgress(rawT, normalizedStyle);

      if (pipeline) {
        const { w, h } = resolveCanvasSize();
        pipeline.draw(p, w, h, palette, normalizedStyle);
      } else {
        const cssWipe = -28 + p * 156;
        rootEl.style.setProperty('--bb-splash-css-wipe', `${cssWipe.toFixed(2)}%`);
      }

      if (centerEl) {
        const front = isOil ? -0.48 + 2.1 * p : -0.32 + 1.7 * p;
        const centerT = Math.max(0, Math.min(1, (front - 0.22) / 0.56));
        const wipePct = -28 + centerT * 156;
        const fade = Math.pow(centerT, isOil ? 1.55 : 1.85);
        centerEl.style.setProperty('--bb-splash-wipe', `${wipePct.toFixed(2)}%`);
        centerEl.style.setProperty('--bb-splash-drift', centerT.toFixed(4));
        centerEl.style.setProperty('--bb-splash-fade', fade.toFixed(4));
      }
    };

    applyFrame(0);

    let rafId = 0;
    const startNow = performance.now();

    const tick = (now) => {
      const rawT = Math.max(0, Math.min(1, (now - startNow) / durationMs));
      applyFrame(rawT);
      if (rawT < 1) {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [exiting, shaderEnabled, normalizedStyle, normalizedResolution]);

  if (!open && !exiting) return null;

  const isDeterminate = typeof progress === 'number' && Number.isFinite(progress);
  const effectiveProgress = exiting ? 100 : isDeterminate ? progress : null;
  const isMistWebglExiting = Boolean(exiting && shaderEnabled && webglReady);
  const isMistCssExiting = Boolean(exiting && shaderEnabled && !webglReady);
  const isSimpleExiting = Boolean(exiting && !shaderEnabled);

  return (
    <div
      ref={rootRef}
      className={[
        'bb-splash-screen',
        isSimpleExiting ? 'bb-splash-screen--exiting' : '',
        isMistWebglExiting ? 'bb-splash-screen--mist-webgl-exiting' : '',
        isMistCssExiting ? 'bb-splash-screen--mist-css-exiting' : '',
        inline ? 'bb-splash-screen--inline' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      role="status"
      aria-live="polite"
      aria-label={stepLabel ? `${title} — ${stepLabel}` : title}
      onClick={onBackdropClick}
    >
      {shaderEnabled && (
        <canvas
          ref={canvasRef}
          className="bb-splash-screen__mist-canvas"
          aria-hidden="true"
        />
      )}

      <div
        ref={centerRef}
        className="bb-splash-screen__center"
        onClick={onBackdropClick ? (e) => e.stopPropagation() : undefined}
      >
        <div className="bb-splash-screen__brand">
          <BrandLogo
            size={145}
            shimmerFill
            progress={effectiveProgress}
            initialProgress={inline ? null : 6}
            lowGpu={lowGpu}
            title={title}
            className="bb-splash-screen__logo"
          />

          <div className="bb-splash-screen__titles">
            <div className="bb-splash-screen__title">{title}</div>
            {statusText && <p className="bb-splash-screen__subtitle">{statusText}</p>}
          </div>
        </div>

        {stepLabel && <div className="bb-splash-screen__step-meta">{stepLabel}</div>}

        {versionBadge && (
          <Badge variant="tonal" size="sm" mono className="bb-splash-screen__version">
            {versionBadge}
          </Badge>
        )}

        {actions && <div className="bb-splash-screen__actions">{actions}</div>}
      </div>
    </div>
  );
}
