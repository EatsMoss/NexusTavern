/**
 * Pure, deterministic state machine for composer persona-switch choreography.
 *
 * Keeps the composer's `PersonaChip` anchored on the previous persona while the
 * character/chat entry transition (`ScenarioEnterStage` portrait flight or chat
 * load) is still blocking the stage, and fires the synchronized M3 callout +
 * slot-morph animation the exact moment the entry animation completes.
 */

export function normalizePersonaSnapshot(persona) {
  if (!persona || typeof persona !== 'object') return null;
  const avatar = String(persona.avatar || '').trim();
  const name = String(persona.name || '').trim();
  if (!avatar && !name) return null;
  return {
    id: avatar || `name:${name}`,
    avatar,
    name: name || 'User',
    avatarUrl: persona.avatarUrl || null,
  };
}

export function isEntryChoreographyBlocking({
  enterStageOpen = false,
  enterStagePhase = 'idle',
  switchingScenario = false,
  loadingChat = false,
  chatListOpen = false,
  timelinesOpen = false,
} = {}) {
  const isHeroFlightBlocking =
    Boolean(enterStageOpen) &&
    enterStagePhase !== 'idle' &&
    enterStagePhase !== 'lingering' &&
    enterStagePhase !== 'lingering-out';

  return Boolean(
    isHeroFlightBlocking ||
      switchingScenario ||
      loadingChat ||
      chatListOpen ||
      timelinesOpen,
  );
}

export function createInitialPersonaSwitchState() {
  return {
    bootSettled: false,
    baseline: null,
    pending: null,
    active: null,
    seq: 0,
  };
}

function areSnapshotsEqual(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.id === b.id && a.name === b.name && a.avatarUrl === b.avatarUrl;
}

export function reducePersonaSwitchChoreography(state, action) {
  if (!action || typeof action !== 'object') return state;

  switch (action.type) {
    case 'SYNC': {
      const snap = normalizePersonaSnapshot(action.persona);
      if (!snap) return state;

      const source = action.source || 'session';
      const isInitialBoot = Boolean(action.isInitialBoot);
      const entryGateOpen = Boolean(action.entryGateOpen);
      const nextBootSettled = state.bootSettled || !isInitialBoot;

      if (!state.baseline || (!state.bootSettled && isInitialBoot) || source === 'init') {
        const explicitFrom =
          !isInitialBoot && source === 'session'
            ? normalizePersonaSnapshot(action.fromPersona)
            : null;
        if (explicitFrom && explicitFrom.id !== snap.id) {
          if (!entryGateOpen) {
            return {
              ...state,
              bootSettled: true,
              baseline: explicitFrom,
              pending: { from: explicitFrom, to: snap },
              active: null,
            };
          }
          const nextKey = state.seq + 1;
          return {
            ...state,
            bootSettled: true,
            baseline: snap,
            pending: null,
            active: { key: nextKey, from: explicitFrom, to: snap },
            seq: nextKey,
          };
        }

        if (
          areSnapshotsEqual(state.baseline, snap) &&
          state.bootSettled === nextBootSettled &&
          state.pending === null
        ) {
          return state;
        }
        return {
          ...state,
          bootSettled: nextBootSettled,
          baseline: snap,
          pending: null,
        };
      }

      if (source === 'refresh') {
        if (state.baseline.id === snap.id) {
          if (areSnapshotsEqual(state.baseline, snap) && state.bootSettled === nextBootSettled) {
            return state;
          }
          return {
            ...state,
            bootSettled: nextBootSettled,
            baseline: snap,
          };
        }
        return state.bootSettled === nextBootSettled
          ? state
          : { ...state, bootSettled: nextBootSettled };
      }

      if (source === 'manual') {
        if (
          areSnapshotsEqual(state.baseline, snap) &&
          state.pending === null &&
          state.active === null &&
          state.bootSettled === nextBootSettled
        ) {
          return state;
        }
        return {
          ...state,
          bootSettled: nextBootSettled,
          baseline: snap,
          pending: null,
          active: null,
        };
      }

      const anchor = state.pending ? state.pending.from : state.baseline;

      if (snap.id === anchor.id) {
        if (
          areSnapshotsEqual(state.baseline, snap) &&
          state.pending === null &&
          state.bootSettled === nextBootSettled
        ) {
          return state;
        }
        return {
          ...state,
          bootSettled: nextBootSettled,
          baseline: snap,
          pending: null,
        };
      }

      if (!entryGateOpen) {
        if (
          state.pending &&
          areSnapshotsEqual(state.pending.from, anchor) &&
          areSnapshotsEqual(state.pending.to, snap) &&
          state.active === null &&
          state.bootSettled === nextBootSettled
        ) {
          return state;
        }
        return {
          ...state,
          bootSettled: nextBootSettled,
          pending: { from: anchor, to: snap },
          active: null,
        };
      }

      const nextKey = state.seq + 1;
      return {
        ...state,
        bootSettled: nextBootSettled,
        baseline: snap,
        pending: null,
        active: { key: nextKey, from: anchor, to: snap },
        seq: nextKey,
      };
    }

    case 'GATE_CHANGED': {
      const entryGateOpen = Boolean(action.entryGateOpen);
      const isInitialBoot = Boolean(action.isInitialBoot);
      const nextBootSettled =
        state.bootSettled || (!isInitialBoot && Boolean(state.baseline));

      if (!entryGateOpen) {
        if (state.active === null && state.bootSettled === nextBootSettled) {
          return state;
        }
        return {
          ...state,
          bootSettled: nextBootSettled,
          active: null,
        };
      }

      if (state.pending) {
        const { from, to } = state.pending;
        if (from.id !== to.id) {
          const nextKey = state.seq + 1;
          return {
            ...state,
            bootSettled: true,
            baseline: to,
            pending: null,
            active: { key: nextKey, from, to },
            seq: nextKey,
          };
        }
        return {
          ...state,
          bootSettled: nextBootSettled,
          baseline: to,
          pending: null,
        };
      }

      return state.bootSettled === nextBootSettled
        ? state
        : { ...state, bootSettled: nextBootSettled };
    }

    case 'DISMISS': {
      if (!state.active) return state;
      if (action.key && state.active.key !== action.key) {
        return state;
      }
      return {
        ...state,
        active: null,
      };
    }

    default:
      return state;
  }
}

export function resolveComposerPersonaPresentation(state, currentPersona) {
  const liveSnap = normalizePersonaSnapshot(currentPersona);

  if (state?.pending) {
    return {
      displayName: state.pending.from.name,
      displayAvatarUrl: state.pending.from.avatarUrl,
      chipTransition: null,
    };
  }

  if (state?.active) {
    const targetName =
      liveSnap && liveSnap.id === state.active.to.id
        ? liveSnap.name
        : state.active.to.name;
    const targetAvatarUrl =
      liveSnap && liveSnap.id === state.active.to.id
        ? liveSnap.avatarUrl
        : state.active.to.avatarUrl;

    return {
      displayName: targetName,
      displayAvatarUrl: targetAvatarUrl,
      chipTransition: {
        active: true,
        key: state.active.key,
        fromName: state.active.from.name,
        fromAvatarUrl: state.active.from.avatarUrl,
      },
    };
  }

  return {
    displayName: liveSnap?.name || 'User',
    displayAvatarUrl: liveSnap?.avatarUrl || null,
    chipTransition: null,
  };
}

