import React from 'react';
import { BrandLogo } from '../../atoms/BrandLogo/BrandLogo.jsx';
import { Badge } from '../../atoms/Badge/Badge.jsx';
import './SplashScreen.css';
import { APP_VERSION } from '@core/appVersion.js';

export { APP_VERSION };

/**
 * Lightweight frameless M3 Splash Screen for NexusTavern.
 * Uses ambient M3 theme colors, a 2x (`116px`) inline vector emblem that fills
 * bottom-to-top with celestial shimmer light (replacing any linear progress bar),
 * boot stage copy, and the tonal version badge underneath.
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
  actions = null,
  onBackdropClick,
  className = '',
}) {
  if (!open && !exiting) return null;

  const isDeterminate = typeof progress === 'number' && Number.isFinite(progress);
  const effectiveProgress = exiting ? 100 : isDeterminate ? progress : null;

  return (
    <div
      className={[
        'bb-splash-screen',
        exiting ? 'bb-splash-screen--exiting' : '',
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
      <div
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
