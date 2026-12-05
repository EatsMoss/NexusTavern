import React, { useEffect, useMemo, useState } from 'react';
import './StageBackdrop.css';

const frozenGifCache = new Map();

function readRootBackdropAttrs() {
  if (typeof document === 'undefined') {
    return { mode: 'solid', src: '', fit: 'cover', isGif: false, gifAnimated: true };
  }
  const root = document.documentElement;
  return {
    mode: root.getAttribute('data-backdrop-mode') || 'solid',
    src: root.getAttribute('data-bg-src') || '',
    fit: root.getAttribute('data-bg-fit') || 'cover',
    isGif: root.getAttribute('data-bg-is-gif') === 'true',
    gifAnimated: root.getAttribute('data-bg-gif-animated') !== 'false',
  };
}

export function StageBackdrop({
  mode: propMode,
  src: propSrc,
  posX,
  posY,
  zoom,
  blurPx,
  isGif: propIsGif,
  gifAnimated: propGifAnimated,
  solidColor,
  overlayColor,
  overlayOpacity,
  overlayBlendMode,
  gradientCss,
  gradientOpacity,
  gradientBlendMode,
  dimOpacity,
  className = '',
  style,
}) {
  const isControlledByProps = propMode !== undefined || propSrc !== undefined;
  const [domState, setDomState] = useState(readRootBackdropAttrs);

  useEffect(() => {
    if (isControlledByProps || typeof document === 'undefined') return undefined;
    const sync = () => {
      const next = readRootBackdropAttrs();
      setDomState((prev) =>
        prev.mode === next.mode &&
        prev.src === next.src &&
        prev.fit === next.fit &&
        prev.isGif === next.isGif &&
        prev.gifAnimated === next.gifAnimated
          ? prev
          : next,
      );
    };
    sync();
    const mo = new MutationObserver(sync);
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: [
        'data-backdrop-mode',
        'data-bg-src',
        'data-bg-fit',
        'data-bg-is-gif',
        'data-bg-gif-animated',
      ],
    });
    return () => mo.disconnect();
  }, [isControlledByProps]);

  const effectiveMode = propMode ?? domState.mode;
  const effectiveSrc = propSrc ?? domState.src;
  const effectiveIsGif =
    propIsGif !== undefined
      ? Boolean(propIsGif)
      : domState.isGif || /\.gif(?:$|\?)/i.test(effectiveSrc);
  const effectiveGifAnimated =
    propGifAnimated !== undefined ? Boolean(propGifAnimated) : domState.gifAnimated;
  const shouldFreezeGif = Boolean(
    effectiveMode === 'image' && effectiveSrc && effectiveIsGif && !effectiveGifAnimated,
  );
  const [frozenEntry, setFrozenEntry] = useState({ source: '', dataUrl: '' });

  useEffect(() => {
    if (!shouldFreezeGif || !effectiveSrc || typeof document === 'undefined') return undefined;
    const cached = frozenGifCache.get(effectiveSrc);
    if (cached) {
      setFrozenEntry({ source: effectiveSrc, dataUrl: cached });
      return undefined;
    }

    let cancelled = false;
    const img = new Image();
    if (/^https?:/i.test(effectiveSrc)) img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (cancelled) return;
      try {
        const w = Math.max(1, img.naturalWidth || img.width || 1);
        const h = Math.max(1, img.naturalHeight || img.height || 1);
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, w, h);
          const url = canvas.toDataURL('image/png');
          if (frozenGifCache.size > 24) {
            frozenGifCache.delete(frozenGifCache.keys().next().value);
          }
          frozenGifCache.set(effectiveSrc, url);
          setFrozenEntry({ source: effectiveSrc, dataUrl: url });
        }
      } catch {
        // Keep original src if tainted canvas prevents readback
      }
    };
    img.src = effectiveSrc;
    return () => {
      cancelled = true;
    };
  }, [shouldFreezeGif, effectiveSrc]);

  const displaySrc =
    shouldFreezeGif && frozenEntry.source === effectiveSrc && frozenEntry.dataUrl
      ? frozenEntry.dataUrl
      : effectiveSrc;

  const scopedStyle = useMemo(() => {
    const vars = {};
    if (solidColor) vars['--bb-stage-solid-bg'] = solidColor;
    if (posX !== undefined) vars['--bb-bg-pos-x'] = `${posX}%`;
    if (posY !== undefined) vars['--bb-bg-pos-y'] = `${posY}%`;
    if (zoom !== undefined) vars['--bb-bg-zoom'] = String(zoom);
    if (blurPx !== undefined) {
      const cleanBlur = Math.max(0, Math.round(Number(blurPx) || 0));
      vars['--bb-bg-blur'] = `${cleanBlur}px`;
      vars['--bb-bg-blur-filter'] = cleanBlur > 0 ? `blur(${cleanBlur}px)` : 'none';
    }
    if (overlayColor !== undefined) vars['--bb-bg-overlay-color'] = overlayColor;
    if (overlayOpacity !== undefined) {
      const clamped = Math.max(0, Math.min(100, Number(overlayOpacity) || 0));
      vars['--bb-bg-overlay-opacity'] = String(Number((clamped / 100).toFixed(3)));
    }
    if (overlayBlendMode !== undefined) vars['--bb-bg-overlay-blend'] = overlayBlendMode;
    if (gradientCss !== undefined) vars['--bb-bg-gradient-image'] = gradientCss || 'none';
    if (gradientOpacity !== undefined) {
      const clampedGrad = Math.max(0, Math.min(100, Number(gradientOpacity) || 0));
      vars['--bb-bg-gradient-opacity'] = String(Number((clampedGrad / 100).toFixed(3)));
    }
    if (gradientBlendMode !== undefined) vars['--bb-bg-gradient-blend'] = gradientBlendMode;
    return style ? { ...vars, ...style } : vars;
  }, [
    solidColor,
    posX,
    posY,
    zoom,
    blurPx,
    overlayColor,
    overlayOpacity,
    overlayBlendMode,
    gradientCss,
    gradientOpacity,
    gradientBlendMode,
    style,
  ]);

  const showImageLayer = effectiveMode === 'image' && Boolean(displaySrc);
  const localDimAlpha =
    dimOpacity !== undefined
      ? Number((Math.max(0, Math.min(95, Number(dimOpacity) || 0)) / 100).toFixed(2))
      : null;

  return (
    <div
      aria-hidden="true"
      className={['bb-stage-backdrop', showImageLayer ? 'has-image' : '', className]
        .filter(Boolean)
        .join(' ')}
      style={scopedStyle}
    >
      {showImageLayer && (
        <>
          <div className="bb-stage-backdrop__media">
            <img
              src={displaySrc}
              alt=""
              decoding="async"
              draggable={false}
              className="bb-stage-backdrop__img"
            />
          </div>
          <div className="bb-stage-backdrop__overlay" />
          <div className="bb-stage-backdrop__gradient" />
        </>
      )}

      {effectiveMode === 'jrpg-pattern' && <div className="bb-stage-backdrop__pattern" />}

      {localDimAlpha !== null && localDimAlpha > 0 && (
        <div className="bb-stage-backdrop__dim" style={{ opacity: localDimAlpha }} />
      )}
    </div>
  );
}

