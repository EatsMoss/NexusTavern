import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Button,
  SegmentedGroup,
  FolderCard,
  PearlescentShader,
  ChatMessageCard,
  PersonaChip,
  CharacterEnterStage,
  ToastStack,
  useToastQueue,
  resolveCharacterTimelineDescriptor,
  computePortraitFlightTransform,
} from '@ui/index.js';

const DEMO_CHAR_PORTRAIT =
  "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 240 360'><defs><linearGradient id='bg' x1='0' y1='0' x2='1' y2='1'><stop offset='0%' stop-color='%232b3354'/><stop offset='100%' stop-color='%236575b3'/></linearGradient></defs><rect width='240' height='360' fill='url(%23bg)'/><circle cx='120' cy='102' r='44' fill='%23ececf4' opacity='0.92'/><path d='M48 316c18-88 52-132 72-132s54 44 72 132' fill='%23ececf4' opacity='0.86'/></svg>";

const DEMO_PERSONA_PORTRAIT =
  "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 240 360'><defs><linearGradient id='p' x1='0' y1='0' x2='1' y2='1'><stop offset='0%' stop-color='%233d2e4f'/><stop offset='100%' stop-color='%238c6bb1'/></linearGradient></defs><rect width='240' height='360' fill='url(%23p)'/><circle cx='120' cy='102' r='42' fill='%23f5eefc' opacity='0.92'/><path d='M52 316c16-84 48-128 68-128s52 44 68 128' fill='%23f5eefc' opacity='0.86'/></svg>";

const DEMO_PREV_PERSONA_PORTRAIT =
  "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 240 360'><defs><linearGradient id='pv' x1='0' y1='0' x2='1' y2='1'><stop offset='0%' stop-color='%234a352a'/><stop offset='100%' stop-color='%23a67356'/></linearGradient></defs><rect width='240' height='360' fill='url(%23pv)'/><circle cx='120' cy='102' r='42' fill='%23fff2e8' opacity='0.92'/><path d='M52 316c16-84 48-128 68-128s52 44 68 128' fill='%23fff2e8' opacity='0.86'/></svg>";

const TIMELINE_MODES = [
  { value: 'main', label: 'Main Timeline' },
  { value: 'branch', label: 'Branch #3' },
  { value: 'intro', label: 'Intro #1' },
];

const LAST_SPEAKER_MODES = [
  { value: 'character', label: 'Last Msg: Character' },
  { value: 'persona', label: 'Last Msg: Persona (Crossfade)' },
];

const PERSONA_SWITCH_MODES = [
  { value: 'changed', label: 'Persona Changed' },
  { value: 'unchanged', label: 'Same Persona' },
];

export function CharacterEnterShowcase() {
  const [timelineMode, setTimelineMode] = useState('branch');
  const [lastSpeaker, setLastSpeaker] = useState('character');
  const [personaSwitchMode, setPersonaSwitchMode] = useState('changed');
  const [stageState, setStageState] = useState('entering');
  const [replayKey, setReplayKey] = useState(1);
  const [flight, setFlight] = useState(null);
  const [composerPersonaAnim, setComposerPersonaAnim] = useState({
    phase: 'settled', // 'holding-prev' | 'animating' | 'settled'
    key: 0,
  });

  const stageWrapRef = useRef(null);
  const heroPortraitRef = useRef(null);
  const timersRef = useRef([]);
  const {
    toasts: stageToasts,
    pushToast: pushStageToast,
    dismissToast: dismissStageToast,
  } = useToastQueue();

  const clearTimers = useCallback(() => {
    timersRef.current.forEach((id) => clearTimeout(id));
    timersRef.current = [];
  }, []);

  useEffect(() => () => clearTimers(), [clearTimers]);

  const finishFlightIntoTopHold = useCallback(() => {
    clearTimers();
    setStageState('settling');
    timersRef.current.push(
      setTimeout(() => {
        setStageState('idle');
        setFlight(null);
        if (personaSwitchMode === 'changed') {
          setComposerPersonaAnim((prev) => ({
            phase: 'animating',
            collapsing: false,
            key: prev.key + 1,
          }));
          timersRef.current.push(
            setTimeout(() => {
              setComposerPersonaAnim((prev) => ({ ...prev, collapsing: true }));
              timersRef.current.push(
                setTimeout(() => {
                  setComposerPersonaAnim((prev) => ({
                    ...prev,
                    phase: 'settled',
                    collapsing: false,
                  }));
                }, 320),
              );
            }, 2850),
          );
        } else {
          setComposerPersonaAnim((prev) => ({
            ...prev,
            phase: 'settled',
            collapsing: false,
          }));
        }
      }, 145),
    );
  }, [clearTimers, personaSwitchMode]);

  const measureAndFly = useCallback(() => {
    const srcEl = heroPortraitRef.current;
    const wrapEl = stageWrapRef.current;
    if (!srcEl || !wrapEl) {
      setStageState('idle');
      return;
    }

    const desktopAvatar = wrapEl.querySelector('.bb-chat-msg-card__avatar');
    const inlineAvatar = wrapEl.querySelector('.bb-chat-msg-card__inline-avatar');
    let targetEl = null;
    let targetRadius = 7;

    if (desktopAvatar && desktopAvatar.getBoundingClientRect().width > 0) {
      targetEl = desktopAvatar;
      targetRadius = 7;
    } else if (inlineAvatar && inlineAvatar.getBoundingClientRect().width > 0) {
      targetEl = inlineAvatar;
      targetRadius = 9;
    }

    const computed = targetEl
      ? computePortraitFlightTransform(
          srcEl.getBoundingClientRect(),
          targetEl.getBoundingClientRect(),
          { sourceRadiusPx: 12, targetRadiusPx: targetRadius },
        )
      : null;

    if (!computed) {
      setStageState('idle');
      return;
    }

    setFlight(computed);
    setStageState('arming');

    requestAnimationFrame(() => {
      heroPortraitRef.current?.getBoundingClientRect();
      setStageState('flying');
      timersRef.current.push(
        setTimeout(() => {
          finishFlightIntoTopHold();
        }, 600),
      );
    });
  }, [finishFlightIntoTopHold]);

  const descriptor = resolveCharacterTimelineDescriptor({
    activeChatFile:
      timelineMode === 'branch'
        ? 'Moonlit Archive - Branch #3.jsonl'
        : timelineMode === 'main'
          ? 'Moonlit Archive.jsonl'
          : '',
    chatNumber: timelineMode === 'branch' ? 2 : 1,
    isBranchChild: timelineMode === 'branch',
    activeIntroIdx: 0,
  });

  const triggerPlay = useCallback(
    (holdOnly = false) => {
      clearTimers();
      setFlight(null);
      setReplayKey((k) => k + 1);
      setStageState('entering');
      setComposerPersonaAnim((prev) => ({
        ...prev,
        phase: personaSwitchMode === 'changed' ? 'holding-prev' : 'settled',
      }));

      pushStageToast({
        variant: 'info',
        visual: 'timeline-enter',
        timelineVariant: descriptor.variant,
        activeChatFile:
          timelineMode === 'branch'
            ? 'Root - Branch #3.jsonl'
            : timelineMode === 'main'
              ? 'Root.jsonl'
              : '',
        pinTop: true,
        resetCount: true,
        dedupeKey: 'showcase-character-enter-timeline',
        badge: descriptor.chatLabel,
        title: descriptor.branchLabel,
        message: 'Elowen Vane',
        durationMs: 4200,
      });

      if (!holdOnly) {
        timersRef.current.push(
          setTimeout(() => {
            measureAndFly();
          }, 780),
        );
      }
    },
    [
      clearTimers,
      measureAndFly,
      personaSwitchMode,
      pushStageToast,
      descriptor.variant,
      descriptor.chatLabel,
      descriptor.branchLabel,
      timelineMode,
    ],
  );

  const isPersonaLast = lastSpeaker === 'persona';
  const hideTargetPortrait =
    stageState === 'entering' || stageState === 'arming' || stageState === 'flying';

  const demoMessage = isPersonaLast
    ? {
        id: 'demo-user-last',
        index: 23,
        sender: 'Aiden',
        isUser: true,
        time: '21:14',
        tokens: 34,
        text: `*I step beneath the arched lantern light and set the brass astrolabe upon the desk.* "Did the third timeline seal hold?"`,
        swipes: [],
        swipeId: 0,
        swipeCount: 1,
      }
    : {
        id: 'demo-char-last',
        index: 23,
        sender: 'Elowen Vane',
        isUser: false,
        time: '21:15',
        tokens: 68,
        durationMs: 1420,
        model: 'claude-3-7-sonnet',
        text: `*Her fingertips trace the silver engraving along the astrolabe's rim as a soft indigo glow answers from the vellum.* "Every thread held. Welcome back to the third branch."`,
        swipes: ['a', 'b'],
        swipeId: 1,
        swipeCount: 2,
      };

  return (
    <FolderCard
      title="CharacterEnterStage — Character Selection & Timeline Entry Choreography"
      subtitle="Centered 2:3 hero portrait FLIP flight + character name (timeline & branch badge now live in the top Toast stack)"
      icon="sparkles"
      defaultOpen
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingTop: 6 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <SegmentedGroup
            size="sm"
            options={TIMELINE_MODES}
            value={timelineMode}
            onChange={(val) => {
              setTimelineMode(val);
              setReplayKey((k) => k + 1);
            }}
          />
          <SegmentedGroup
            size="sm"
            options={LAST_SPEAKER_MODES}
            value={lastSpeaker}
            onChange={setLastSpeaker}
          />
          <SegmentedGroup
            size="sm"
            options={PERSONA_SWITCH_MODES}
            value={personaSwitchMode}
            onChange={setPersonaSwitchMode}
          />
          <Button
            variant="b1"
            size="sm"
            emphasis="filled"
            icon="play"
            onClick={() => triggerPlay(false)}
          >
            Play Full Transition
          </Button>
          <Button
            variant="b1"
            size="sm"
            emphasis="outlined"
            icon="eye"
            onClick={() => (stageState === 'entering' ? measureAndFly() : triggerPlay(true))}
          >
            {stageState === 'entering' ? 'Fly to Last Message' : 'Inspect Center Stage'}
          </Button>
        </div>

        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            borderRadius: 'var(--md-sys-shape-corner-lg, 20px)',
            border: '1px solid var(--bb-page-border-subtle)',
            background: 'var(--md-sys-color-background)',
            padding: '14px 16px',
            boxSizing: 'border-box',
          }}
        >
          <div
            ref={stageWrapRef}
            style={{
              position: 'relative',
              minHeight: 380,
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'flex-end',
              padding: '12px 0 4px',
              boxSizing: 'border-box',
            }}
          >
            <style>{`
              .bb-demo-hide-target-avatar .bb-chat-msg-card__avatar,
              .bb-demo-hide-target-avatar .bb-chat-msg-card__inline-avatar {
                opacity: 0 !important;
                animation: none !important;
              }
            `}</style>

            <div
              style={{
                position: 'absolute',
                top: 8,
                left: 0,
                right: 0,
                zIndex: 30,
                display: 'flex',
                justifyContent: 'center',
                pointerEvents: 'none',
              }}
            >
              <ToastStack toasts={stageToasts} onDismiss={dismissStageToast} inline />
            </div>

            <div
              className={hideTargetPortrait ? 'bb-demo-hide-target-avatar' : ''}
              style={{ width: '100%', maxWidth: 740, margin: '0 auto' }}
            >
              <PearlescentShader variant="last-message" intensity={0.34} speed={0.28}>
                <ChatMessageCard
                  message={demoMessage}
                  isLast
                  userName="Aiden"
                  userAvatarUrl={DEMO_PERSONA_PORTRAIT}
                  charName="Elowen Vane"
                  charAvatarUrl={DEMO_CHAR_PORTRAIT}
                  charInitials="EV"
                />
              </PearlescentShader>
            </div>

            <CharacterEnterStage
              ref={heroPortraitRef}
              open={stageState !== 'idle'}
              phase={stageState === 'idle' ? 'entering' : stageState}
              replayKey={replayKey}
              characterName="Elowen Vane"
              characterAvatarUrl={DEMO_CHAR_PORTRAIT}
              characterInitials="EV"
              crossfadeToPersona={isPersonaLast}
              personaName="Aiden"
              personaAvatarUrl={DEMO_PERSONA_PORTRAIT}
              personaInitials="AI"
              flight={flight}
              onFlightTransitionEnd={finishFlightIntoTopHold}
            />
          </div>

          <div
            style={{
              position: 'relative',
              width: '100%',
              maxWidth: 740,
              margin: '0 auto',
              padding: '8px 12px 6px',
              borderRadius: 'var(--md-sys-shape-corner-sm, 11px)',
              border: '1px solid var(--bb-field-border-idle, var(--bb-page-border-subtle))',
              background: 'var(--bb-page-card-bg, var(--md-sys-color-surface-container))',
              boxShadow: 'var(--md-sys-elevation-1)',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              boxSizing: 'border-box',
            }}
          >
            <div
              style={{
                fontFamily: 'var(--bb-font-body)',
                fontSize: 'var(--bb-body-size, 14px)',
                color: 'var(--md-sys-color-on-surface-muted)',
                padding: '3px 2px',
              }}
            >
              Message Elowen Vane…
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <span
                style={{
                  fontFamily: 'var(--bb-font-body)',
                  fontSize: 'calc(12px * var(--bb-font-scale, 1))',
                  color: 'var(--md-sys-color-on-surface-muted)',
                }}
              >
                claude-3-7-sonnet
              </span>

              <PersonaChip
                name={
                  composerPersonaAnim.phase === 'holding-prev' ? 'Alden Thorne' : 'Aiden'
                }
                avatarUrl={
                  composerPersonaAnim.phase === 'holding-prev'
                    ? DEMO_PREV_PERSONA_PORTRAIT
                    : DEMO_PERSONA_PORTRAIT
                }
                switchTransition={
                  composerPersonaAnim.phase === 'animating'
                    ? {
                        active: true,
                        collapsing: Boolean(composerPersonaAnim.collapsing),
                        key: composerPersonaAnim.key,
                        fromName: 'Alden Thorne',
                        fromAvatarUrl: DEMO_PREV_PERSONA_PORTRAIT,
                      }
                    : null
                }
                onClick={() =>
                  setComposerPersonaAnim((prev) => ({
                    phase: 'animating',
                    collapsing: false,
                    key: prev.key + 1,
                  }))
                }
              />
            </div>
          </div>
        </div>
      </div>
    </FolderCard>
  );
}

