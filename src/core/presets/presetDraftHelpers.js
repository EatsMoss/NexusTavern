/**
 * NexusTavern — Isomorphic Preset Draft Helpers (`localStorage` + `session.json`).
 *
 * Ensures unsaved Prompt Manager edits (prompt text edits from PromptEditorSheet,
 * prompt toggles/order/XML groups) survive both browser reloads
 * and full NexusTavern server restarts without touching the preset `.json` file on
 * disk until the user explicitly clicks Save, while supporting 1-click Revert.
 */

import { stripGenerationSettings } from './generationSettings.js';

/**
 * Strips heavy duplicate SillyTavern `prompts` and `prompt_order` arrays from the
 * `data` object of an OpenAI preset draft, since live prompt state is already stored
 * in `orderedPrompts` and `unlinkedPrompts`. Keeps draft payloads well under the
 * browser's ~64 KB `fetch(..., { keepalive: true })` unload limit.
 */
export function stripRedundantOpenaiDraftData(rawData) {
  if (!rawData || typeof rawData !== 'object' || Array.isArray(rawData)) {
    return {};
  }
  const { prompts: _prompts, prompt_order: _promptOrder, ...rest } = rawData;
  return stripGenerationSettings(rest);
}

export function ensurePromptListIdentifiers(prompts) {
  if (!Array.isArray(prompts)) return [];
  const usedIds = new Set();
  for (const p of prompts) {
    if (p && typeof p.identifier === 'string' && p.identifier.trim()) {
      usedIds.add(p.identifier.trim());
    }
  }
  let changed = false;
  const next = prompts.map((p, idx) => {
    if (!p || typeof p !== 'object') return p;
    const rawId = typeof p.identifier === 'string' ? p.identifier.trim() : '';
    if (rawId) return p;
    changed = true;
    let candidate = `pm_recovered_${idx + 1}`;
    let suffix = 1;
    while (usedIds.has(candidate)) {
      suffix += 1;
      candidate = `pm_recovered_${idx + 1}_${suffix}`;
    }
    usedIds.add(candidate);
    return {
      ...p,
      identifier: candidate,
    };
  });
  return changed ? next : prompts;
}

export function serializeOpenaiComparable(doc) {
  if (!doc) return '';
  return JSON.stringify({
    data: stripRedundantOpenaiDraftData(doc.data),
    orderedPrompts: ensurePromptListIdentifiers(doc.orderedPrompts || []),
    unlinkedPrompts: ensurePromptListIdentifiers(doc.unlinkedPrompts || []),
  });
}

export function serializeTextgenComparable(doc) {
  if (!doc) return '';
  return JSON.stringify({ data: doc.data || {} });
}

export function buildCompactOpenaiPresetDraft(doc, updatedAtMs = Date.now()) {
  if (!doc || !doc.name) return null;
  return {
    category: 'openai',
    presetName: doc.name,
    data: stripRedundantOpenaiDraftData(doc.data),
    orderedPrompts: Array.isArray(doc.orderedPrompts)
      ? ensurePromptListIdentifiers(doc.orderedPrompts)
      : [],
    unlinkedPrompts: Array.isArray(doc.unlinkedPrompts)
      ? ensurePromptListIdentifiers(doc.unlinkedPrompts)
      : [],
    updatedAtMs,
  };
}

export function applyOpenaiPresetDraftToDiskPreset(diskPreset, draft) {
  if (!diskPreset) return null;
  if (
    !draft ||
    draft.cleared ||
    draft.category !== 'openai' ||
    draft.presetName !== diskPreset.name
  ) {
    return diskPreset;
  }
  const cleanDraftData = stripRedundantOpenaiDraftData(draft.data);
  return {
    ...diskPreset,
    data: {
      ...(diskPreset.data || {}),
      ...cleanDraftData,
    },
    orderedPrompts: Array.isArray(draft.orderedPrompts)
      ? ensurePromptListIdentifiers(draft.orderedPrompts)
      : diskPreset.orderedPrompts,
    unlinkedPrompts: Array.isArray(draft.unlinkedPrompts)
      ? ensurePromptListIdentifiers(draft.unlinkedPrompts)
      : diskPreset.unlinkedPrompts,
  };
}

/**
 * Resolves the authoritative unsaved preset draft across `localStorage` (which may
 * contain either an active draft or a `{ cleared: true, updatedAtMs }` tombstone
 * written on Save/Revert) and the server's `session.json` (`presetDraft` +
 * `presetDraftUpdatedAtMs`), preventing stale drafts from resurrecting after Revert
 * while preserving drafts across full server restarts and port switches.
 */
export function resolveAuthoritativePresetDraft({
  localRecord = null,
  serverDraft = null,
  serverDraftUpdatedAtMs = 0,
} = {}) {
  const hasLocal = Boolean(localRecord && typeof localRecord === 'object');
  const localTs = hasLocal ? Number(localRecord.updatedAtMs) || 0 : 0;
  const localDraft =
    hasLocal && !localRecord.cleared && localRecord.category && localRecord.presetName
      ? localRecord
      : null;

  const validServerDraft =
    serverDraft &&
    typeof serverDraft === 'object' &&
    !serverDraft.cleared &&
    serverDraft.category &&
    serverDraft.presetName
      ? serverDraft
      : null;
  const serverTs = Math.max(
    Number(validServerDraft?.updatedAtMs) || 0,
    Number(serverDraftUpdatedAtMs) || 0,
  );

  if (hasLocal && (validServerDraft || serverTs > 0)) {
    if (localTs >= serverTs) {
      return {
        draft: localDraft,
        source: 'local',
        needsServerSync: Boolean(
          (localDraft && !validServerDraft) ||
            (!localDraft && validServerDraft) ||
            localTs > serverTs,
        ),
        needsLocalSync: false,
      };
    }
    return {
      draft: validServerDraft,
      source: 'server',
      needsServerSync: false,
      needsLocalSync: true,
    };
  }

  if (hasLocal) {
    return {
      draft: localDraft,
      source: 'local',
      needsServerSync: Boolean(localDraft),
      needsLocalSync: false,
    };
  }

  if (validServerDraft) {
    return {
      draft: validServerDraft,
      source: 'server',
      needsServerSync: false,
      needsLocalSync: true,
    };
  }

  return {
    draft: null,
    source: 'none',
    needsServerSync: false,
    needsLocalSync: false,
  };
}

/**
 * Pure state-transition evaluator for character-bound preset auto-switching.
 * Guarantees that initial page load / reload preserves the user's last selected
 * preset from `settings.json` (recording the boot card as the baseline without
 * overriding `activePresets`), while explicitly switching to another character
 * card afterwards activates that card's bound preset.
 */
export function evaluateCharacterPresetAutoSwitch({
  presetsBootDone = false,
  loadingCards = false,
  bootBaselineRecorded = false,
  lastCardId = '',
  selectedCardId = '',
  isDemoCard = false,
} = {}) {
  if (!presetsBootDone || loadingCards) {
    return {
      shouldApplyBoundPreset: false,
      nextBootBaselineRecorded: bootBaselineRecorded,
      nextLastCardId: lastCardId,
    };
  }

  const cleanSelected = String(selectedCardId || '');

  if (!bootBaselineRecorded) {
    return {
      shouldApplyBoundPreset: false,
      nextBootBaselineRecorded: true,
      nextLastCardId: cleanSelected,
    };
  }

  if (isDemoCard || cleanSelected === lastCardId) {
    return {
      shouldApplyBoundPreset: false,
      nextBootBaselineRecorded: true,
      nextLastCardId: cleanSelected === '' ? '' : cleanSelected || lastCardId,
    };
  }

  if (!cleanSelected && !lastCardId) {
    return {
      shouldApplyBoundPreset: false,
      nextBootBaselineRecorded: true,
      nextLastCardId: '',
    };
  }

  return {
    shouldApplyBoundPreset: true,
    nextBootBaselineRecorded: true,
    nextLastCardId: cleanSelected,
  };
}

/**
 * Resolves the target preset and next `preAutoSwitchPreset` origin when transitioning
 * between characters:
 * - Entering a character with a bound preset remembers `currentPreset` (unless an earlier
 *   origin is already tracked across chained bound characters) and switches to `boundPreset`.
 * - Leaving a bound character for an unbound character (or empty selection) restores
 *   `preAutoSwitchPreset` and clears the tracked origin.
 */
export function resolveCharacterPresetSwitchAction({
  boundPreset = '',
  currentPreset = '',
  preAutoSwitchPreset = '',
  availablePresets = [],
} = {}) {
  const cleanBound = String(boundPreset || '').trim();
  const cleanCurrent = String(currentPreset || '').trim();
  const cleanPreAuto = String(preAutoSwitchPreset || '').trim();

  const nameSet = new Set(
    (Array.isArray(availablePresets) ? availablePresets : [])
      .map((item) => (typeof item === 'string' ? item.trim() : String(item?.name || '').trim()))
      .filter(Boolean),
  );

  if (cleanBound) {
    if (!nameSet.has(cleanBound)) {
      return {
        targetPreset: '',
        nextPreAutoSwitchPreset: cleanPreAuto,
        mode: 'none',
      };
    }

    if (cleanBound === cleanCurrent) {
      return {
        targetPreset: '',
        nextPreAutoSwitchPreset: cleanPreAuto === cleanBound ? '' : cleanPreAuto,
        mode: 'none',
      };
    }

    const originToRemember = cleanPreAuto || cleanCurrent;
    return {
      targetPreset: cleanBound,
      nextPreAutoSwitchPreset: originToRemember === cleanBound ? '' : originToRemember,
      mode: 'apply-bound',
    };
  }

  if (!cleanPreAuto) {
    return {
      targetPreset: '',
      nextPreAutoSwitchPreset: '',
      mode: 'none',
    };
  }

  if (!nameSet.has(cleanPreAuto) || cleanPreAuto === cleanCurrent) {
    return {
      targetPreset: '',
      nextPreAutoSwitchPreset: '',
      mode: 'none',
    };
  }

  return {
    targetPreset: cleanPreAuto,
    nextPreAutoSwitchPreset: '',
    mode: 'restore-previous',
  };
}
