import React, { forwardRef } from 'react';
import { SafeImage } from '../../atoms/SafeImage/SafeImage.jsx';
import { TimelineEnterVisual } from '../../atoms/TimelineEnterVisual/TimelineEnterVisual.jsx';
import {
  resolveScenarioTimelineDescriptor,
  computePortraitFlightTransform,
} from './scenarioEnterMath.js';
import './ScenarioEnterStage.css';

export { resolveScenarioTimelineDescriptor, computePortraitFlightTransform };

const RESTING_MOVER_STYLE = {
  transform: 'translate3d(0px, 0px, 0px) scale(1)',
  borderRadius: '12px',
};

export const ScenarioEnterStage = forwardRef(function ScenarioEnterStage(
  {
    open = false,
    phase = 'entering', // 'entering' | 'arming' | 'flying' | 'reveal-underneath' | 'settling' | 'fading' | 'lingering' | 'lingering-out'
    inline = false,
    replayKey = 0,
    characterName = 'Character',
    characterAvatarUrl = null,
    characterInitials = 'CH',
    crossfadeToPersona = false,
    personaName = 'User',
    personaAvatarUrl = null,
    personaInitials = 'US',
    timelineChats = null,
    activeChatFile = '',
    timelineLoading = false,
    timelineVariant = 'main',
    chatLabel = 'Chat #1',
    branchLabel = 'Branch #1',
    flight = null,
    onFlightTransitionEnd,
    className = '',
  },
  portraitRef,
) {
  if (!open) return null;

  const isLingering = phase === 'lingering' || phase === 'lingering-out';
  const isTopExiting = phase === 'lingering-out';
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
        'bb-scenario-enter',
        inline ? 'bb-scenario-enter--inline' : '',
        isFlying ? 'is-flying' : '',
        isSettling ? 'is-settling' : '',
        isFading ? 'is-fading' : '',
        isLingering ? 'is-lingering' : '',
        isTopExiting ? 'is-top-exiting' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      role="status"
      aria-live="polite"
      aria-label={`Opening ${characterName}`}
    >
      <div className="bb-scenario-enter__backdrop" aria-hidden="true" />

      <div key={`top-${replayKey}`} className="bb-scenario-enter__top-track" aria-hidden="true">
        <div className="bb-scenario-enter__top-pill">
          <TimelineEnterVisual
            frameless
            chats={timelineChats}
            activeChatFile={activeChatFile}
            loading={timelineLoading}
            variant={timelineVariant}
            replayKey={replayKey}
          />
        </div>
      </div>

      {!isLingering && (
        <div key={`center-${replayKey}`} className="bb-scenario-enter__center">
          <div className="bb-scenario-enter__portrait-slot">
            <div className="bb-scenario-enter__halo" aria-hidden="true" />

            <div
              ref={portraitRef}
              className={[
                'bb-scenario-enter__mover',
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
              <div className="bb-scenario-enter__portrait">
                <div className="bb-scenario-enter__layer bb-scenario-enter__layer--character">
                  <SafeImage
                    src={characterAvatarUrl}
                    alt={characterName}
                    loading="eager"
                    className="bb-scenario-enter__img"
                    fallback={
                      <span className="bb-scenario-enter__initials">
                        {characterInitials || 'CH'}
                      </span>
                    }
                  />
                </div>

                {crossfadeToPersona && (
                  <div
                    className="bb-scenario-enter__layer bb-scenario-enter__layer--persona"
                    aria-hidden="true"
                  >
                    <SafeImage
                      src={personaAvatarUrl}
                      alt={personaName}
                      loading="eager"
                      className="bb-scenario-enter__img"
                      fallback={
                        <span className="bb-scenario-enter__initials">
                          {personaInitials || 'US'}
                        </span>
                      }
                    />
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="bb-scenario-enter__meta">
            <div className="bb-scenario-enter__name">{characterName}</div>

            {(chatLabel || branchLabel) && (
              <div className="bb-scenario-enter__numbers">
                {chatLabel && (
                  <span className="bb-scenario-enter__number-item">{chatLabel}</span>
                )}
                {chatLabel && branchLabel && (
                  <span className="bb-scenario-enter__number-sep" aria-hidden="true">
                    ·
                  </span>
                )}
                {branchLabel && (
                  <span className="bb-scenario-enter__number-item bb-scenario-enter__number-item--accent">
                    {branchLabel}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
});

