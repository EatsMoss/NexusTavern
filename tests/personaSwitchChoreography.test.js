import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialPersonaSwitchState,
  isEntryChoreographyBlocking,
  reducePersonaSwitchChoreography,
  resolveComposerPersonaPresentation,
} from '../src/core/personas/personaSwitchChoreography.js';

const PERSONA_ALDEN = {
  avatar: 'alden.png',
  name: 'Alden Thorne',
  avatarUrl: '/user-data/User%20Avatars/alden.png',
};

const PERSONA_SERAPHINA = {
  avatar: 'seraphina.png',
  name: 'Seraphina Vale',
  avatarUrl: '/user-data/User%20Avatars/seraphina.png',
};

const PERSONA_KAEL = {
  avatar: 'kael.png',
  name: 'Kaelen',
  avatarUrl: '/user-data/User%20Avatars/kael.png',
};

describe('personaSwitchChoreography — M3 composer persona switch after character/chat entry', () => {
  it('blocks choreography during CharacterEnterStage flight phases and unblocks on lingering/idle', () => {
    assert.equal(
      isEntryChoreographyBlocking({ enterStageOpen: true, enterStagePhase: 'entering' }),
      true,
    );
    assert.equal(
      isEntryChoreographyBlocking({ enterStageOpen: true, enterStagePhase: 'flying' }),
      true,
    );
    assert.equal(
      isEntryChoreographyBlocking({ enterStageOpen: true, enterStagePhase: 'settling' }),
      true,
    );
    assert.equal(
      isEntryChoreographyBlocking({ enterStageOpen: true, enterStagePhase: 'lingering' }),
      false,
    );
    assert.equal(
      isEntryChoreographyBlocking({ enterStageOpen: false, enterStagePhase: 'idle' }),
      false,
    );
  });

  it('absorbs cold-boot startup persona resolution silently without firing a false switch callout', () => {
    let state = createInitialPersonaSwitchState();

    state = reducePersonaSwitchChoreography(state, {
      type: 'SYNC',
      persona: PERSONA_ALDEN,
      source: 'init',
      isInitialBoot: true,
      entryGateOpen: false,
    });
    assert.equal(state.active, null);
    assert.equal(state.pending, null);
    assert.equal(state.baseline?.id, 'alden.png');

    state = reducePersonaSwitchChoreography(state, {
      type: 'SYNC',
      persona: PERSONA_SERAPHINA,
      source: 'session',
      isInitialBoot: true,
      entryGateOpen: false,
    });
    state = reducePersonaSwitchChoreography(state, {
      type: 'GATE_CHANGED',
      entryGateOpen: true,
      isInitialBoot: false,
    });

    assert.equal(state.bootSettled, true);
    assert.equal(state.baseline?.id, 'seraphina.png');
    assert.equal(state.pending, null);
    assert.equal(state.active, null);
  });

  it('holds previous persona in composer during CharacterEnterStage and fires callout + chip morph on completion', () => {
    let state = createInitialPersonaSwitchState();
    state = reducePersonaSwitchChoreography(state, {
      type: 'SYNC',
      persona: PERSONA_ALDEN,
      source: 'init',
      isInitialBoot: false,
      entryGateOpen: true,
    });

    state = reducePersonaSwitchChoreography(state, {
      type: 'SYNC',
      persona: PERSONA_SERAPHINA,
      source: 'session',
      isInitialBoot: false,
      entryGateOpen: false,
    });

    assert.equal(state.active, null);
    assert.equal(state.pending?.from.id, 'alden.png');
    assert.equal(state.pending?.to.id, 'seraphina.png');

    const duringFlight = resolveComposerPersonaPresentation(state, PERSONA_SERAPHINA);
    assert.equal(duringFlight.displayName, 'Alden Thorne');
    assert.equal(duringFlight.chipTransition, null);

    state = reducePersonaSwitchChoreography(state, {
      type: 'GATE_CHANGED',
      entryGateOpen: true,
      isInitialBoot: false,
    });

    assert.equal(state.pending, null);
    assert.equal(state.baseline?.id, 'seraphina.png');
    assert.ok(state.active);
    assert.equal(state.active.key, 1);

    const afterLanding = resolveComposerPersonaPresentation(state, PERSONA_SERAPHINA);
    assert.equal(afterLanding.displayName, 'Seraphina Vale');
    assert.equal(afterLanding.chipTransition?.active, true);
    assert.equal(afterLanding.chipTransition?.fromName, 'Alden Thorne');

    state = reducePersonaSwitchChoreography(state, {
      type: 'DISMISS',
      key: state.active.key,
    });
    assert.equal(state.active, null);
    const steady = resolveComposerPersonaPresentation(state, PERSONA_SERAPHINA);
    assert.equal(steady.displayName, 'Seraphina Vale');
    assert.equal(steady.chipTransition, null);
  });

  it('does not trigger animation when switching to a character with the same persona or on manual picker selection', () => {
    let state = createInitialPersonaSwitchState();
    state = reducePersonaSwitchChoreography(state, {
      type: 'SYNC',
      persona: PERSONA_ALDEN,
      source: 'init',
      isInitialBoot: false,
      entryGateOpen: true,
    });

    state = reducePersonaSwitchChoreography(state, {
      type: 'SYNC',
      persona: PERSONA_ALDEN,
      source: 'session',
      isInitialBoot: false,
      entryGateOpen: false,
    });
    state = reducePersonaSwitchChoreography(state, {
      type: 'GATE_CHANGED',
      entryGateOpen: true,
      isInitialBoot: false,
    });
    assert.equal(state.active, null);

    state = reducePersonaSwitchChoreography(state, {
      type: 'SYNC',
      persona: PERSONA_KAEL,
      source: 'manual',
      isInitialBoot: false,
      entryGateOpen: true,
    });
    assert.equal(state.baseline?.id, 'kael.png');
    assert.equal(state.active, null);
    assert.equal(state.pending, null);
  });

  it('cancels pending transition cleanly if user switches back to original character before entry finishes', () => {
    let state = createInitialPersonaSwitchState();
    state = reducePersonaSwitchChoreography(state, {
      type: 'SYNC',
      persona: PERSONA_ALDEN,
      source: 'init',
      isInitialBoot: false,
      entryGateOpen: true,
    });

    state = reducePersonaSwitchChoreography(state, {
      type: 'SYNC',
      persona: PERSONA_SERAPHINA,
      source: 'session',
      isInitialBoot: false,
      entryGateOpen: false,
    });
    assert.ok(state.pending);

    state = reducePersonaSwitchChoreography(state, {
      type: 'SYNC',
      persona: PERSONA_ALDEN,
      source: 'session',
      isInitialBoot: false,
      entryGateOpen: false,
    });
    state = reducePersonaSwitchChoreography(state, {
      type: 'GATE_CHANGED',
      entryGateOpen: true,
      isInitialBoot: false,
    });

    assert.equal(state.pending, null);
    assert.equal(state.active, null);
    assert.equal(state.baseline?.id, 'alden.png');
  });

  it('preserves persona switch transition when ChatViewport mounts fresh from mobile Characters tab', () => {
    let state = createInitialPersonaSwitchState();

    // Freshly mounted ChatViewport after boot already settled in AppShell: receives explicit fromPersona
    state = reducePersonaSwitchChoreography(state, {
      type: 'SYNC',
      persona: PERSONA_SERAPHINA,
      fromPersona: PERSONA_ALDEN,
      source: 'session',
      isInitialBoot: false,
      entryGateOpen: false,
    });

    assert.equal(state.pending?.from.id, 'alden.png');
    assert.equal(state.pending?.to.id, 'seraphina.png');

    state = reducePersonaSwitchChoreography(state, {
      type: 'GATE_CHANGED',
      entryGateOpen: true,
      isInitialBoot: false,
    });

    assert.ok(state.active);
    assert.equal(state.active.from.name, 'Alden Thorne');
    assert.equal(state.active.to.name, 'Seraphina Vale');
  });
});

