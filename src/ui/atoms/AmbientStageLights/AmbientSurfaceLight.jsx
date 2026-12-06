import React, { useContext, useEffect, useRef } from 'react';
import { AmbientSurfaceContext } from './ambientSurfaceContext.js';
import './AmbientStageLights.css';

export function AmbientSurfaceLight() {
  const scene = useContext(AmbientSurfaceContext);
  const canvasRef = useRef(null);
  useEffect(() => {
    if (!scene || !canvasRef.current) return undefined;
    return scene.register(canvasRef.current);
  }, [scene]);
  if (!scene) return null;
  return <div className="bb-ambient-surface-light" aria-hidden="true"><canvas ref={canvasRef} /></div>;
}