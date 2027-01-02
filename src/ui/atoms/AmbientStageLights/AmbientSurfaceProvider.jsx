import React, { useCallback, useEffect, useRef } from 'react';
import { AmbientSurfaceContext } from './ambientSurfaceContext.js';
import { computeAmbientBufferSize } from './ambientLightsMath.js';
import { resolveAmbientSurfaceCrop } from './ambientSurfaceMath.js';

// One scene renderer supplies transparent pixels to every workspace surface.
export function AmbientSurfaceProvider({ children }) {
  const targetsRef = useRef(new Map());
  const observerRef = useRef(null);
  const sourceRef = useRef(null);
  const geometryDirtyRef = useRef(true);
  const requestFrameRef = useRef(null);

  const bindRenderer = useCallback((requestFrame) => {
    requestFrameRef.current = requestFrame;
    return () => {
      if (requestFrameRef.current === requestFrame) requestFrameRef.current = null;
    };
  }, []);

  const register = useCallback((canvas) => {
    const context = canvas.getContext('2d', { alpha: true });
    if (!context) return () => {};
    targetsRef.current.set(canvas, { context, rect: null });
    observerRef.current?.observe(canvas);
    geometryDirtyRef.current = true;
    requestFrameRef.current?.();
    return () => {
      observerRef.current?.unobserve(canvas);
      targetsRef.current.delete(canvas);
    };
  }, []);

  const publishFrame = useCallback((source, visible, resolution = 'low') => {
    if (sourceRef.current?.canvas !== source || sourceRef.current?.resolution !== resolution) {
      sourceRef.current = { canvas: source, rect: null, resolution };
      geometryDirtyRef.current = true;
    }
    if (geometryDirtyRef.current && visible) {
      sourceRef.current.rect = source.getBoundingClientRect();
      for (const [canvas, target] of targetsRef.current) {
        target.rect = canvas.getBoundingClientRect();
        const size = computeAmbientBufferSize(target.rect.width, target.rect.height, window.devicePixelRatio || 1, resolution);
        if (canvas.width !== size.width) canvas.width = size.width;
        if (canvas.height !== size.height) canvas.height = size.height;
      }
      geometryDirtyRef.current = false;
    }
    for (const [canvas, target] of targetsRef.current) {
      target.context.clearRect(0, 0, canvas.width, canvas.height);
      if (!visible || !target.rect || !sourceRef.current.rect) continue;
      const crop = resolveAmbientSurfaceCrop(sourceRef.current.rect, target.rect, source.width, source.height);
      if (!crop) continue;
      target.context.drawImage(source, crop.sx, crop.sy, crop.sw, crop.sh,
        crop.dx * canvas.width, crop.dy * canvas.height, crop.dw * canvas.width, crop.dh * canvas.height);
    }
  }, []);

  useEffect(() => {
    const markGeometryDirty = () => {
      geometryDirtyRef.current = true;
      requestFrameRef.current?.();
    };
    const handleScroll = (event) => {
      const scrollTarget = event?.target;
      if (scrollTarget && scrollTarget !== window && scrollTarget !== document) {
        let affectsRegisteredSurface = false;
        for (const canvas of targetsRef.current.keys()) {
          if (scrollTarget.contains?.(canvas)) {
            affectsRegisteredSurface = true;
            break;
          }
        }
        if (!affectsRegisteredSurface) return;
      }
      markGeometryDirty();
    };
    const observer = new ResizeObserver(markGeometryDirty);
    observerRef.current = observer;
    for (const canvas of targetsRef.current.keys()) observer.observe(canvas);
    window.addEventListener('resize', markGeometryDirty);
    window.addEventListener('scroll', handleScroll, { capture: true, passive: true });
    return () => {
      observer.disconnect();
      observerRef.current = null;
      window.removeEventListener('resize', markGeometryDirty);
      window.removeEventListener('scroll', handleScroll, { capture: true });
    };
  }, []);

  const valueRef = useRef({ register, publishFrame, bindRenderer });
  return <AmbientSurfaceContext.Provider value={valueRef.current}>{children}</AmbientSurfaceContext.Provider>;
}