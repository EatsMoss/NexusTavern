import React, { forwardRef } from 'react';
import { SafeImage } from '../../atoms/SafeImage/SafeImage.jsx';
import {
  resolveCharacterTimelineDescriptor,
  computePortraitFlightTransform,
} from './characterEnterMath.js';
import './CharacterEnterStage.css';

export { resolveCharacterTimelineDescriptor, computePortraitFlightTransform };

const RESTING_MOVER_STYLE = {
  transform: 'translate3d(0px, 0px, 0px) scale(1)',
  borderRadius: '12px',
};

export const CharacterEnterStage = forwardRef(function CharacterEnterStage(
  {
    open = false,
    phase = 'entering', // 'entering' | 'arming' | 'flying' | 'reveal-underneath' | 'settling' | 'fading'
    inline = false,
    replayKey = 0,
    characterName = 'Character',
    characterAvatarUrl = null,
    characterInitials = 'CH',
    crossfadeToPersona = false,
    personaName = 'User',
    personaAvatarUrl = null,
    personaInitials = 'US',
    flight = null,
    onFlightTransitionEnd,
    className = '',
  },
  portraitRef,
) {
  if (!open) return null;

  const isArming = phase === 'arming' && Boolean(flight);
  const isFlying =
    (phase === 'flying' || phase === 'reveal-underneath' || phase === 'settling') &&
    Boolean(flight);
  const isSettling = phase === 'settling' && Boolean(flight);
  const isFading = phase === 'fading' || (phase === 'flying' && !flight);

  const moverStyle = isFlying
    ? {
        transform: flight.toTransform,
        borderRadius: flight.toBorderRadius || '12px',
        clipPath: flight.needsAspectCrop ? flight.toClipPath : undefined,
      }
    : isArming
      ? {
          transform: flight.fromTransform,
          borderRadius: flight.fromBorderRadius || '12px',
          clipPath: flight.needsAspectCrop ? flight.fromClipPath : undefined,
        }
      : RESTING_MOVER_STYLE;

  return (
    <div
      className={[
        'bb-char-enter',
        inline ? 'bb-char-enter--inline' : '',
        isFlying ? 'is-flying' : '',
        isSettling ? 'is-settling' : '',
        isFading ? 'is-fading' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      role="status"
      aria-live="polite"
      aria-label={`Opening ${characterName}`}
    >
      <div className="bb-char-enter__backdrop" aria-hidden="true" />

      <div key={`center-${replayKey}`} className="bb-char-enter__center">
        <div className="bb-char-enter__portrait-slot">
          <div className="bb-char-enter__halo" aria-hidden="true" />

          <div
            ref={portraitRef}
            className={[
              'bb-char-enter__mover',
              isArming || isFlying ? 'is-armed' : '',
              isFlying ? 'is-flying' : '',
              isSettling ? 'is-settling' : '',
              crossfadeToPersona ? 'has-persona-crossfade' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            style={moverStyle}
            onTransitionEnd={(e) => {
              if (e.target !== e.currentTarget) return;
              if (e.propertyName !== 'transform') return;
              onFlightTransitionEnd?.();
            }}
          >
            <div className="bb-char-enter__portrait">
              <div className="bb-char-enter__layer bb-char-enter__layer--character">
                <SafeImage portrait
                  src={characterAvatarUrl}
                  alt={characterName}
                  loading="eager"
                  className="bb-char-enter__img"
                  fallback={
                    <span className="bb-char-enter__initials">
                      {characterInitials || 'CH'}
                    </span>
                  }
                />
              </div>

              {crossfadeToPersona && (
                <div
                  className="bb-char-enter__layer bb-char-enter__layer--persona"
                  aria-hidden="true"
                >
                  <SafeImage portrait
                    src={personaAvatarUrl}
                    alt={personaName}
                    loading="eager"
                    className="bb-char-enter__img"
                    fallback={
                      <span className="bb-char-enter__initials">
                        {personaInitials || 'US'}
                      </span>
                    }
                  />
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="bb-char-enter__meta">
          <div className="bb-char-enter__name">{characterName}</div>
        </div>
      </div>
    </div>
  );
});

