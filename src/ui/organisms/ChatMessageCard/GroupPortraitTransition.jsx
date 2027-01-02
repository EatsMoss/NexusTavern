import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { SafeImage } from '../../atoms/SafeImage/SafeImage.jsx';
import { isLowGpuEffectSuppressed } from '@core/customization/customizationDefaults.js';
import { getCustomizationRuntimeSnapshot } from '@core/customization/customizationRuntimeStore.js';
import {
  easeSplashMistProgress,
  initSplashMistGl,
  normalizeSplashExitStyle,
  normalizeSplashResolution,
  readSplashMistPalette,
  resolveSplashCanvasDimensions,
  resolveSplashExitDurationMs,
} from '../SplashScreen/splashMistShader.js';

function prefersReducedMotion() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return Boolean(window.matchMedia('(prefers-reduced-motion: reduce)')?.matches);
}

/**
 * Renders a message portrait and, when its `src` changes (e.g. group chat
 * speaker swap), animates the outgoing portrait away using the exact same
 * exit style configured for the app startup SplashScreen ('mist' | 'oil' | 'fade').
 */
export function GroupPortraitTransition({
  src,
  alt = '',
  loading = 'lazy',
  className = '',
  fallback = null,
}) {
  const prevSrcRef = useRef(src);
  const seqRef = useRef(0);
  const [transition, setTransition] = useState(null);
  const overlayRef = useRef(null);
  const imgLayerRef = useRef(null);
  const canvasRef = useRef(null);

  useEffect(() => {
    const previous = prevSrcRef.current;
    if (previous === src) return;
    prevSrcRef.current = src;
    if (!previous || !src) return;

    const cfg = getCustomizationRuntimeSnapshot();
    const style = normalizeSplashExitStyle(cfg?.splashExitStyle || 'mist');
    const resolution = normalizeSplashResolution(cfg?.splashExitResolution || 'medium');
    const lowGpu = isLowGpuEffectSuppressed(cfg, 'splashTransition');
    const reduced = Boolean(cfg?.reducedMotion) || prefersReducedMotion();
    const useShader = !lowGpu && !reduced && style !== 'fade';

    seqRef.current += 1;
    setTransition({
      id: seqRef.current,
      outgoingSrc: previous,
      style,
      resolution,
      useShader,
    });
  }, [src]);

  useLayoutEffect(() => {
    if (!transition) return undefined;

    const overlayEl = overlayRef.current;
    const layerEl = imgLayerRef.current;
    const canvasEl = canvasRef.current;
    const durationMs = resolveSplashExitDurationMs(transition.style);

    if (!transition.useShader) {
      const timer = setTimeout(() => {
        setTransition((cur) => (cur?.id === transition.id ? null : cur));
      }, durationMs + 20);
      return () => clearTimeout(timer);
    }

    const pipeline = canvasEl ? initSplashMistGl(canvasEl) : null;
    const palette = readSplashMistPalette();
    const isOil = transition.style === 'oil';

    const resolveCanvasSize = () => {
      const rect = overlayEl?.getBoundingClientRect();
      const cssW = Math.max(1, rect?.width || 64);
      const cssH = Math.max(1, rect?.height || 96);
      return resolveSplashCanvasDimensions(
        cssW,
        cssH,
        window.devicePixelRatio || 1,
        transition.resolution,
      );
    };

    const applyFrame = (rawT) => {
      const p = easeSplashMistProgress(rawT, transition.style);
      if (pipeline) {
        const { w, h } = resolveCanvasSize();
        pipeline.draw(p, w, h, palette, transition.style);
      }
      if (layerEl) {
        const front = isOil ? -0.48 + 2.1 * p : -0.32 + 1.7 * p;
        const centerT = Math.max(0, Math.min(1, (front - 0.14) / 0.62));
        const wipePct = -28 + centerT * 156;
        const fade = Math.pow(centerT, isOil ? 1.55 : 1.85);
        layerEl.style.setProperty('--bb-portrait-wipe', `${wipePct.toFixed(2)}%`);
        layerEl.style.setProperty('--bb-portrait-drift', centerT.toFixed(4));
        layerEl.style.setProperty('--bb-portrait-fade', fade.toFixed(4));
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
      } else {
        setTransition((cur) => (cur?.id === transition.id ? null : cur));
      }
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      pipeline?.dispose();
    };
  }, [transition]);

  return (
    <>
      <SafeImage
        portrait
        src={src}
        alt={alt}
        loading={loading}
        className={className}
        fallback={fallback}
      />
      {transition && (
        <span
          key={transition.id}
          ref={overlayRef}
          aria-hidden="true"
          className={[
            'bb-chat-msg-card__portrait-exit',
            transition.useShader
              ? 'bb-chat-msg-card__portrait-exit--shader'
              : 'bb-chat-msg-card__portrait-exit--fade',
          ].join(' ')}
        >
          <span ref={imgLayerRef} className="bb-chat-msg-card__portrait-exit-layer">
            <SafeImage
              portrait
              src={transition.outgoingSrc}
              alt=""
              loading="eager"
              className={className}
              fallback={fallback}
            />
          </span>
          {transition.useShader && (
            <canvas
              ref={canvasRef}
              className="bb-chat-msg-card__portrait-mist-canvas"
              aria-hidden="true"
            />
          )}
        </span>
      )}
    </>
  );
}
