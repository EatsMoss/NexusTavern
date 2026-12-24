import { useEffect, useRef, useState } from 'react';
import { Button, SettingsGroup, animateExit } from '@ui/index.js';

export function ExitMotionShowcase() {
  const targetRef = useRef(null);
  const animationRef = useRef(null);
  const [removed, setRemoved] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => () => {
    const animation = animationRef.current;
    animationRef.current = null;
    animation?.cancel();
  }, []);
  const play = async () => {
    setBusy(true);
    const animation = animateExit(targetRef.current);
    animationRef.current = animation;
    if (animation) {
      await animation.finished.catch(() => {});
      if (animationRef.current !== animation) return;
    }
    setRemoved(true);
    setBusy(false);
    animationRef.current = null;
    animation?.cancel();
  };
  return (
    <SettingsGroup title="M3 Exit Motion" surface="plain">
      <p className="bb-caption-text">A short fade with a subtle 4 px upward exit. Reduced motion skips animation.</p>
      <div style={{ margin: '24px 0', minHeight: 100 }}>
        {!removed && <div ref={targetRef} style={{ padding: 24, borderRadius: 'var(--md-sys-shape-corner-lg)',
          background: 'var(--bb-sheet-bg)', color: 'var(--md-sys-color-on-surface)' }}>
          <strong>A fading memory</strong>
          <p>The lantern light faded gently into the night.</p>
        </div>}
      </div>
      <Button variant="b1" disabled={busy} onClick={removed ? () => setRemoved(false) : play}>
        {removed ? 'Reset preview' : 'Play exit'}
      </Button>
    </SettingsGroup>
  );
}