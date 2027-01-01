import React, { useLayoutEffect, useRef, useState } from 'react';
import { ProgressIndicator } from '../../atoms/ProgressIndicator/ProgressIndicator.jsx';
import { TypingDots } from '../../atoms/TypingDots/TypingDots.jsx';
import './ImageGenerationFrame.css';

/** A shared media surface; execution and attachment rendering belong to its caller. */
export function ImageGenerationFrame({
  generating = false,
  progress = null,
  aspectRatio = 1,
  limitHeight = true,
  mediaKey = '',
  controls,
  leadingControls,
  children,
  className = '',
}) {
  const [naturalRatio, setNaturalRatio] = useState(null);
  const [loadedMediaKey, setLoadedMediaKey] = useState(null);
  const mediaRef = useRef(null);
  const [media, setMedia] = useState({ key: mediaKey, content: children, previous: null });
  if (media.key !== mediaKey) {
    setMedia({ key: mediaKey, content: children, previous: media.content });
  }
  function markLoaded(image) {
    if (image?.tagName === 'IMG' && image.naturalWidth > 0 && image.naturalHeight > 0) {
      setNaturalRatio(image.naturalWidth / image.naturalHeight);
      setLoadedMediaKey(mediaKey);
      setMedia((current) => ({ ...current, content: children }));
    }
  }
  useLayoutEffect(() => {
    const image = mediaRef.current?.querySelector('img');
    if (image?.complete && image.naturalWidth > 0 && image.naturalHeight > 0) {
      setNaturalRatio(image.naturalWidth / image.naturalHeight);
      setLoadedMediaKey(mediaKey);
    }
  }, [mediaKey]);
  const ratio = typeof aspectRatio === 'number' && Number.isFinite(aspectRatio) && aspectRatio > 0
    ? aspectRatio : 1;
  return (
    <div
      className={['bb-image-generation-frame', generating ? 'is-generating' : '', !limitHeight ? 'is-height-unlocked' : '', mediaKey ? 'has-media-transition' : '', mediaKey && loadedMediaKey === mediaKey ? 'is-media-ready' : '', className].filter(Boolean).join(' ')}
      style={{ '--bb-image-generation-ratio': naturalRatio || ratio }}
      aria-busy={generating}
    >
      <div className="bb-image-generation-frame__media">
        {media.previous && <div className="bb-image-generation-frame__previous" aria-hidden="true" inert>
          {media.previous}
        </div>}
        <div key={mediaKey} ref={mediaRef} className="bb-image-generation-frame__current"
          onLoadCapture={(event) => markLoaded(event.target)}
          onAnimationEnd={(event) => {
            if (event.target === event.currentTarget) setMedia((current) => ({ ...current, content: children, previous: null }));
          }}>{children}</div>
      </div>
      {generating && <>
        <div className="bb-image-generation-frame__shade">
          <TypingDots label="Generating image…" className="bb-image-generation-frame__status" />
        </div>
        {typeof progress === 'number' && Number.isFinite(progress) && <ProgressIndicator variant="linear" size="sm" overlay="bottom"
          value={progress} ariaLabel="Image generation progress" />}
      </>}
      {!generating && (controls || leadingControls) && <div className="bb-image-generation-frame__controls">
        {leadingControls && <div className="bb-image-generation-frame__leading-controls">{leadingControls}</div>}
        {controls}
      </div>}
    </div>
  );
}