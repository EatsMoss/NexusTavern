import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { applyGenerationSettings, normalizeGenerationSettings, pickGenerationSettings, stripGenerationSettings, stripGlobalPresetSettings } from '@core/presets/generationSettings.js';
import { USER_MESSAGE_PROMPT_ID, writeUserMessageTemplate } from '@core/presets/userMessageTemplate.js';
import { writeExtensionPromptOverride } from '@core/presets/extensionPromptOverrides.js';
import { isDemoCardId } from '@core/cards/cardsApi.js';
import { fetchApiHubState } from '@core/api/apiHubApi.js';
import {
  readCachedPresetDraft,
  readCachedPresetDraftRecord,
  writeCachedPresetDraft,
  readCachedPreAutoSwitchPresets,
  writeCachedPreAutoSwitchPresets,
  sanitizePreAutoSwitchPresets,
} from '@core/session/sessionApi.js';
import {
  serializeOpenaiComparable,
  serializeTextgenComparable,
  buildCompactOpenaiPresetDraft,
  applyOpenaiPresetDraftToDiskPreset,
  resolveAuthoritativePresetDraft,
  evaluateCharacterPresetAutoSwitch,
  resolveCharacterPresetSwitchAction,
} from '@core/presets/presetDraftHelpers.js';
import {
  fetchPresetsOverview,
  patchGenerationSettings,
  createEmptyRpPreset,
  downloadCategoryPresetsZip,
  patchPresetAndConnectionSettings,
  fetchCategoryPresets,
  fetchPresetDetails,
  savePresetDetails,
  removePresetFile,
  renamePresetFile,
  duplicatePresetFile,
  exportPresetFile,
  importPresetFiles,
  bulkRemovePresetFiles,
  patchCategoryPresetsMeta,
  resolveCharacterBoundPreset,
} from '@core/presets/presetsApi.js';
import {
  ASSISTANT_PREFILL_PROMPT_ID,
  resolvePromptEditorTarget,
  applyEditedPromptToOrdered,
  applyEditedGroupToOrdered,
} from '@core/presets/promptGroupsModel.js';

function computeDocWithEditedPrompt(prev, updatedPrompt) {
  if (!prev || !updatedPrompt) return prev;
  if (updatedPrompt.isExtensionInject && updatedPrompt.identifier?.startsWith('plugin:')) {
    const position = Number(updatedPrompt.injection_position) === 1 ? 'depth'
      : updatedPrompt.extensionPosition === 'before-history' ? 'before-history' : 'after-history';
    return { ...prev, data: { ...prev.data,
      extension_prompt_overrides: writeExtensionPromptOverride(prev.data, updatedPrompt.identifier, {
        ...(updatedPrompt.extensionToggleOnly ? {} : {
          content: String(updatedPrompt.content ?? ''), role: updatedPrompt.role,
          name: updatedPrompt.name, position,
          depth: Math.max(0, Math.min(100, Math.round(Number(updatedPrompt.injection_depth) || 0))),
        }),
        enabled: updatedPrompt.enabled !== false,
      }),
    } };
  }
  if (updatedPrompt.identifier === USER_MESSAGE_PROMPT_ID) {
    return { ...prev, data: writeUserMessageTemplate(prev.data || {}, updatedPrompt) };
  }
  if (updatedPrompt.identifier === ASSISTANT_PREFILL_PROMPT_ID) {
    const nextContent = String(updatedPrompt.content ?? '');
    const prevContent = String(prev.data?.claude_assistant_prefill ?? '');
    const shouldAutoEnable =
      !prevContent.trim() &&
      nextContent.trim().length > 0 &&
      prev.data?.assistant_prefill_enabled === undefined;
    const nextData = {
      ...(prev.data || {}),
      claude_assistant_prefill: nextContent,
      ...(shouldAutoEnable ? { assistant_prefill_enabled: true } : {}),
    };
    if (updatedPrompt.bb_model_filter !== undefined) {
      const hasFam =
        Array.isArray(updatedPrompt.bb_model_filter?.families) &&
        updatedPrompt.bb_model_filter.families.length > 0;
      const hasMod =
        Array.isArray(updatedPrompt.bb_model_filter?.models) &&
        updatedPrompt.bb_model_filter.models.length > 0;
      if (hasFam || hasMod) {
        nextData.assistant_prefill_model_filter = updatedPrompt.bb_model_filter;
      } else {
        delete nextData.assistant_prefill_model_filter;
      }
    }
    return {
      ...prev,
      data: nextData,
    };
  }
  return {
    ...prev,
    orderedPrompts: applyEditedPromptToOrdered(prev.orderedPrompts || [], updatedPrompt),
  };
}

function computeDocWithEditedGroup(prev, updatedGroup, promptTokenContext) {
  if (!prev || !updatedGroup) return prev;
  return {
    ...prev,
    orderedPrompts: applyEditedGroupToOrdered(
      prev.orderedPrompts || [],
      updatedGroup,
      promptTokenContext,
    ),
  };
}

/**
 * Domain workspace controller for OpenAI/TextGen prompt & sampler presets,
 * `PresetVaultInspector` unsaved draft persistence (`localStorage` +
 * `session.json`), folders/stars/character bindings, and `PromptEditorSheet`
 * selection/update handlers.
 */
export function usePresetsWorkspace({
  isMobile,
  selectedCardId,
  loadingCards = false,
  ensureSessionPromise,
  queueSessionPatch,
  onHydrateApiHub,
  setTimelinesOpen,
  setSheetExpanded,
  setEditingIntroTarget,
  setCreateCharacterModalOpen,
  setPersonaModalOpen,
  setRightOpen,
  runWithWorkspaceUnsavedGuard,
  scrollToChatBottom,
  pushToast,
}) {
  const promptEditorSheetRef = useRef(null);
  const [exportingPresets, setExportingPresets] = useState(false);

  const [mainApi, setMainApi] = useState('openai');
  const [openaiPresets, setOpenaiPresets] = useState([]);
  const [textgenPresets, setTextgenPresets] = useState([]);
  const [activePresets, setActivePresets] = useState({
    openai: 'Default',
    textgen: 'Default',
  });
  const [starredPresets, setStarredPresets] = useState([]);
  const [presetCategoryMeta, setPresetCategoryMeta] = useState({
    openai: { starred: [], folders: [], presetFolders: {}, characterBindings: {} },
    textgen: { starred: [], folders: [], presetFolders: {}, characterBindings: {} },
  });
  const [presetsBootDone, setPresetsBootDone] = useState(false);
  const bootCardBaselineRecordedRef = useRef(false);
  const lastAutoPresetCardRef = useRef('');
  const preAutoSwitchPresetsRef = useRef(
    readCachedPreAutoSwitchPresets() || { openai: '', textgen: '' },
  );
  const [cleanOpenaiSnapshot, setCleanOpenaiSnapshot] = useState('');
  const [cleanTextgenSnapshot, setCleanTextgenSnapshot] = useState('');
  const [rawOpenaiDoc, setRawOpenaiDoc] = useState(null);
  const [generationSettings, setGenerationSettings] = useState(() => normalizeGenerationSettings());
  const generationSettingsRef = useRef(generationSettings);
  generationSettingsRef.current = generationSettings;
  const generationSaveQueueRef = useRef(Promise.resolve());
  const activeOpenaiDoc = useMemo(() => applyGenerationSettings(rawOpenaiDoc, generationSettings), [rawOpenaiDoc, generationSettings]);
  const handlePatchGenerationSettings = useCallback((patch) => {
    const picked = pickGenerationSettings(patch);
    if (!Object.keys(picked).length) return;
    const next = normalizeGenerationSettings({ ...generationSettingsRef.current, ...picked });
    generationSettingsRef.current = next;
    setGenerationSettings(next);
    generationSaveQueueRef.current = generationSaveQueueRef.current.catch(() => {}).then(async () => {
      try { await patchGenerationSettings(picked); }
      catch (error) { pushToast?.({ message: 'Global generation settings save failed: ' + error.message, tone: 'error' }); }
    });
  }, [pushToast]);
  const setActiveOpenaiDoc = useCallback((update) => {
    setRawOpenaiDoc((previous) => {
      const next = typeof update === 'function' ? update(applyGenerationSettings(previous, generationSettingsRef.current)) : update;
      return next ? { ...next, data: stripGenerationSettings(next.data) } : next;
    });
  }, []);
  const [activeTextgenDoc, setActiveTextgenDoc] = useState(null);
  const [presetStatusMsg, setPresetStatusMsg] = useState('');
  const [savingPreset, setSavingPreset] = useState(false);
  const [loadingPreset, setLoadingPreset] = useState(false);
  const [editingPromptSelection, setEditingPromptSelection] = useState(null);

  const presetsBootReadyRef = useRef(false);
  const lastSavedPresetDraftSigRef = useRef(null);
  const activeOpenaiDocRef = useRef(null);
  activeOpenaiDocRef.current = activeOpenaiDoc;
  const cleanOpenaiSnapshotRef = useRef('');
  cleanOpenaiSnapshotRef.current = cleanOpenaiSnapshot;
  const onHydrateApiHubRef = useRef(onHydrateApiHub);
  onHydrateApiHubRef.current = onHydrateApiHub;

  const syncOpenaiDraftPersistence = useCallback(
    (doc, cleanSnap, { immediate = false } = {}) => {
      if (!doc?.name || !cleanSnap) return;
      const currentSig = serializeOpenaiComparable(doc);
      if (currentSig !== cleanSnap) {
        if (!immediate && lastSavedPresetDraftSigRef.current === currentSig) return;
        lastSavedPresetDraftSigRef.current = currentSig;
        const compactDraft = buildCompactOpenaiPresetDraft(doc, Date.now());
        const storedDraft = writeCachedPresetDraft(compactDraft);
        queueSessionPatch({ presetDraft: storedDraft }, { immediate });
      } else if (
        lastSavedPresetDraftSigRef.current !== null ||
        readCachedPresetDraft()?.category === 'openai'
      ) {
        const clearTs = Date.now();
        lastSavedPresetDraftSigRef.current = null;
        writeCachedPresetDraft(null, { updatedAtMs: clearTs });
        queueSessionPatch({ presetDraft: null }, { immediate });
      }
    },
    [queueSessionPatch],
  );

  const updatePreAutoSwitchPreset = useCallback(
    (category, presetName) => {
      if (category !== 'openai' && category !== 'textgen') return;
      const cleanName = typeof presetName === 'string' ? presetName.trim() : '';
      if ((preAutoSwitchPresetsRef.current?.[category] || '') === cleanName) {
        return;
      }
      const nextMap = sanitizePreAutoSwitchPresets({
        ...preAutoSwitchPresetsRef.current,
        [category]: cleanName,
      });
      preAutoSwitchPresetsRef.current = nextMap;
      writeCachedPreAutoSwitchPresets(nextMap);
      queueSessionPatch({ preAutoSwitchPresets: nextMap }, { immediate: true });
    },
    [queueSessionPatch],
  );

  const loadPresetsAndVault = useCallback(async () => {
    const sessionPromise = ensureSessionPromise();
    try {
      const [overview, oaiRes, tgRes, hubRes, sessionRes] = await Promise.all([
        fetchPresetsOverview(),
        fetchCategoryPresets('openai'),
        fetchCategoryPresets('textgen').catch(() => ({ presets: [], meta: null })),
        fetchApiHubState().catch(() => null),
        sessionPromise,
      ]);

      const resolvedDraftState = resolveAuthoritativePresetDraft({
        localRecord: readCachedPresetDraftRecord(),
        serverDraft: sessionRes?.presetDraft || null,
        serverDraftUpdatedAtMs: sessionRes?.presetDraftUpdatedAtMs || 0,
      });
      const savedPresetDraft = resolvedDraftState.draft;

      if (resolvedDraftState.needsLocalSync) {
        writeCachedPresetDraft(savedPresetDraft, {
          updatedAtMs:
            savedPresetDraft?.updatedAtMs || sessionRes?.presetDraftUpdatedAtMs || Date.now(),
        });
      }
      if (resolvedDraftState.needsServerSync) {
        const compactForServer =
          savedPresetDraft?.category === 'openai'
            ? buildCompactOpenaiPresetDraft(
                {
                  name: savedPresetDraft.presetName,
                  data: savedPresetDraft.data,
                  orderedPrompts: savedPresetDraft.orderedPrompts,
                  unlinkedPrompts: savedPresetDraft.unlinkedPrompts,
                },
                savedPresetDraft.updatedAtMs,
              )
            : savedPresetDraft;
        queueSessionPatch({ presetDraft: compactForServer || null }, { immediate: true });
      }

      if (overview?.generationSettings) {
        generationSettingsRef.current = normalizeGenerationSettings(overview.generationSettings);
        setGenerationSettings(generationSettingsRef.current);
      }
      if (overview?.mainApi) setMainApi(overview.mainApi);
      if (overview?.activePresets) setActivePresets(overview.activePresets);
      if (hubRes?.ok) onHydrateApiHubRef.current?.(hubRes);

      const localPreAuto = readCachedPreAutoSwitchPresets();
      if (localPreAuto) {
        preAutoSwitchPresetsRef.current = localPreAuto;
      } else if (sessionRes?.preAutoSwitchPresets) {
        const hydratedPreAuto = sanitizePreAutoSwitchPresets(sessionRes.preAutoSwitchPresets);
        preAutoSwitchPresetsRef.current = hydratedPreAuto;
        writeCachedPreAutoSwitchPresets(hydratedPreAuto);
      }

      setOpenaiPresets(oaiRes?.presets || []);
      setTextgenPresets(tgRes?.presets || []);

      if (oaiRes?.meta || tgRes?.meta) {
        setPresetCategoryMeta((prev) => ({
          ...prev,
          openai: oaiRes?.meta || prev.openai,
          textgen: tgRes?.meta || prev.textgen,
        }));
        if (Array.isArray(oaiRes?.meta?.starred) && oaiRes.meta.starred.length > 0) {
          setStarredPresets(oaiRes.meta.starred);
        }
      }

      const oaiList = Array.isArray(oaiRes?.presets) ? oaiRes.presets : [];
      const tgList = Array.isArray(tgRes?.presets) ? tgRes.presets : [];

      const oaiName = overview?.activePresets?.openai || oaiList[0]?.name || '';
      const tgName =
        tgList.length > 0
          ? overview?.activePresets?.textgen || tgList[0]?.name || ''
          : '';

      let [oaiDoc, tgDoc] = await Promise.all([
        oaiName ? fetchPresetDetails('openai', oaiName).catch(() => null) : Promise.resolve(null),
        tgName ? fetchPresetDetails('textgen', tgName).catch(() => null) : Promise.resolve(null),
      ]);

      if (!oaiDoc?.preset && oaiList.length > 0) {
        const fallbackOaiName =
          oaiList.find((p) => p.name !== oaiName)?.name || oaiList[0]?.name || '';
        if (fallbackOaiName && fallbackOaiName !== oaiName) {
          oaiDoc = await fetchPresetDetails('openai', fallbackOaiName).catch(() => null);
          if (oaiDoc?.preset) {
            setActivePresets((prev) => ({ ...prev, openai: oaiDoc.preset.name }));
            patchPresetAndConnectionSettings({
              activePresets: { openai: oaiDoc.preset.name },
            }).catch(() => {});
          }
        }
      }

      if (oaiDoc?.preset) {
        const diskSnap = serializeOpenaiComparable(oaiDoc.preset);
        cleanOpenaiSnapshotRef.current = diskSnap;
        setCleanOpenaiSnapshot(diskSnap);

        if (
          savedPresetDraft?.category === 'openai' &&
          savedPresetDraft?.presetName === oaiDoc.preset.name
        ) {
          const restoredDoc = applyOpenaiPresetDraftToDiskPreset(
            oaiDoc.preset,
            savedPresetDraft,
          );
          lastSavedPresetDraftSigRef.current = serializeOpenaiComparable(restoredDoc);
          activeOpenaiDocRef.current = restoredDoc;
          setActiveOpenaiDoc(restoredDoc);
        } else {
          lastSavedPresetDraftSigRef.current = null;
          activeOpenaiDocRef.current = oaiDoc.preset;
          setActiveOpenaiDoc(oaiDoc.preset);
          if (savedPresetDraft?.category === 'openai') {
            writeCachedPresetDraft(null);
            queueSessionPatch({ presetDraft: null }, { immediate: true });
          }
        }
      }

      if (tgDoc?.preset) {
        setCleanTextgenSnapshot(serializeTextgenComparable(tgDoc.preset));
        if (
          savedPresetDraft?.category === 'textgen' &&
          savedPresetDraft?.presetName === tgDoc.preset.name
        ) {
          const restoredTg = {
            ...tgDoc.preset,
            data:
              savedPresetDraft.data && typeof savedPresetDraft.data === 'object'
                ? { ...tgDoc.preset.data, ...savedPresetDraft.data }
                : tgDoc.preset.data,
          };
          setActiveTextgenDoc(restoredTg);
        } else {
          setActiveTextgenDoc(tgDoc.preset);
          if (savedPresetDraft?.category === 'textgen') {
            writeCachedPresetDraft(null);
            queueSessionPatch({ presetDraft: null }, { immediate: true });
          }
        }
      }
      presetsBootReadyRef.current = true;
      setPresetsBootDone(true);
    } catch {
      // Keep fallback UI state if server is unreachable
    }
  }, [ensureSessionPromise, queueSessionPatch, setActiveOpenaiDoc]);

  useEffect(() => {
    loadPresetsAndVault();
  }, [loadPresetsAndVault]);

  const refreshCategoryListState = useCallback(async (category) => {
    const res = await fetchCategoryPresets(category);
    if (category === 'openai') setOpenaiPresets(res?.presets || []);
    else if (category === 'textgen') setTextgenPresets(res?.presets || []);
    if (res?.meta && (category === 'openai' || category === 'textgen')) {
      setPresetCategoryMeta((prev) => ({ ...prev, [category]: res.meta }));
      if (category === 'openai') setStarredPresets(res.meta.starred || []);
    }
    return res;
  }, []);

  const handleSelectPreset = useCallback(
    async (category, nextName, options = {}) => {
      if (!nextName) return;
      if (!options?.preserveAutoSwitchOrigin) {
        updatePreAutoSwitchPreset(category, '');
      }
      setActivePresets((prev) => ({ ...prev, [category]: nextName }));
      setLoadingPreset(true);
      try {
        await generationSaveQueueRef.current;
        const [docRes, settingsRes] = await Promise.all([
          fetchPresetDetails(category, nextName),
          patchPresetAndConnectionSettings({ activePresets: { [category]: nextName } }),
        ]);
        if (settingsRes?.generationSettings) {
          generationSettingsRef.current = normalizeGenerationSettings(settingsRes.generationSettings);
          setGenerationSettings(generationSettingsRef.current);
        }
        if (docRes?.preset) {
          const clearTs = Date.now();
          if (category === 'openai') {
            lastSavedPresetDraftSigRef.current = null;
            writeCachedPresetDraft(null, { updatedAtMs: clearTs });
            queueSessionPatch({ presetDraft: null }, { immediate: true });
            const nextSnap = serializeOpenaiComparable(docRes.preset);
            cleanOpenaiSnapshotRef.current = nextSnap;
            activeOpenaiDocRef.current = docRes.preset;
            setActiveOpenaiDoc(docRes.preset);
            setCleanOpenaiSnapshot(nextSnap);
          } else if (category === 'textgen') {
            lastSavedPresetDraftSigRef.current = null;
            writeCachedPresetDraft(null, { updatedAtMs: clearTs });
            queueSessionPatch({ presetDraft: null }, { immediate: true });
            setActiveTextgenDoc(docRes.preset);
            setCleanTextgenSnapshot(serializeTextgenComparable(docRes.preset));
          }
          setPresetStatusMsg(`Loaded ${nextName} (${docRes.preset.elapsedMs} ms)`);
        }
      } catch (err) {
        setPresetStatusMsg(`Error: ${err.message}`);
      } finally {
        setLoadingPreset(false);
      }
    },
    [queueSessionPatch, updatePreAutoSwitchPreset, setActiveOpenaiDoc],
  );

  const handleRevertPreset = useCallback(
    async (category = 'openai', explicitName = '') => {
      const targetName =
        explicitName ||
        (category === 'openai'
          ? activeOpenaiDocRef.current?.name || activePresets.openai
          : activePresets.textgen);
      if (!targetName) return;

      setLoadingPreset(true);
      try {
        const docRes = await fetchPresetDetails(category, targetName);
        if (!docRes?.preset) return;

        const clearTs = Date.now();
        lastSavedPresetDraftSigRef.current = null;
        writeCachedPresetDraft(null, { updatedAtMs: clearTs });
        queueSessionPatch({ presetDraft: null }, { immediate: true });

        if (category === 'openai') {
          const diskPreset = docRes.preset;
          const nextSnap = serializeOpenaiComparable(diskPreset);
          cleanOpenaiSnapshotRef.current = nextSnap;
          activeOpenaiDocRef.current = diskPreset;
          setActiveOpenaiDoc(diskPreset);
          setCleanOpenaiSnapshot(nextSnap);

          if (editingPromptSelection) {
            const freshResolved = resolvePromptEditorTarget(
              diskPreset.orderedPrompts || [],
              editingPromptSelection,
              null,
              diskPreset.data || null,
            );
            if (freshResolved?.target) {
              promptEditorSheetRef.current?.discard?.(freshResolved.target);
            } else {
              setEditingPromptSelection(null);
            }
          }
        } else if (category === 'textgen') {
          setActiveTextgenDoc(docRes.preset);
          setCleanTextgenSnapshot(serializeTextgenComparable(docRes.preset));
        }

        setPresetStatusMsg(`Reverted unsaved edits for "${targetName}"`);
      } catch (err) {
        setPresetStatusMsg(`Revert failed: ${err.message}`);
      } finally {
        setLoadingPreset(false);
      }
    },
    [activePresets, editingPromptSelection, queueSessionPatch, setActiveOpenaiDoc],
  );

  const handleSavePresetDoc = useCallback(
    async (category, doc) => {
      if (!doc || !doc.name || savingPreset) return;
      let effectiveDoc = doc;
      if (category === 'openai' && promptEditorSheetRef.current?.isDirty) {
        const applied = await promptEditorSheetRef.current.save?.();
        if (applied && typeof applied === 'object') {
          if (applied.mode === 'prompt' && applied.value) {
            effectiveDoc = computeDocWithEditedPrompt(effectiveDoc, applied.value);
          } else if (applied.mode === 'group' && applied.value) {
            effectiveDoc = computeDocWithEditedGroup(effectiveDoc, applied.value, null);
          }
        }
      }
      setSavingPreset(true);
      try {
        const res = await savePresetDetails(category, effectiveDoc.name, {
          data: category === 'openai' ? stripGlobalPresetSettings(effectiveDoc.data) : effectiveDoc.data,
          orderedPrompts: effectiveDoc.orderedPrompts,
          unlinkedPrompts: effectiveDoc.unlinkedPrompts,
        });
        if (res?.preset) {
          const clearTs = Date.now();
          if (category === 'openai') {
            lastSavedPresetDraftSigRef.current = null;
            writeCachedPresetDraft(null, { updatedAtMs: clearTs });
            queueSessionPatch({ presetDraft: null }, { immediate: true });
            const nextSnap = serializeOpenaiComparable(res.preset);
            cleanOpenaiSnapshotRef.current = nextSnap;
            activeOpenaiDocRef.current = res.preset;
            setActiveOpenaiDoc(res.preset);
            setCleanOpenaiSnapshot(nextSnap);
          } else if (category === 'textgen') {
            lastSavedPresetDraftSigRef.current = null;
            writeCachedPresetDraft(null, { updatedAtMs: clearTs });
            queueSessionPatch({ presetDraft: null }, { immediate: true });
            setActiveTextgenDoc(res.preset);
            setCleanTextgenSnapshot(serializeTextgenComparable(res.preset));
          }
          await refreshCategoryListState(category);
          setPresetStatusMsg(`Saved ${effectiveDoc.name} (${res.preset.elapsedMs} ms)`);
        }
      } catch (err) {
        setPresetStatusMsg(`Save failed: ${err.message}`);
      } finally {
        setSavingPreset(false);
      }
    },
    [savingPreset, queueSessionPatch, refreshCategoryListState, setActiveOpenaiDoc],
  );

  const handleCreateEmptyPreset = useCallback(async (name) => {
    const response = await createEmptyRpPreset(name);
    await refreshCategoryListState('openai');
    setPresetStatusMsg(`Created preset "${response.preset.name}"`);
    return response.preset;
  }, [refreshCategoryListState]);

  const handleExportAllPresets = useCallback(async () => {
    if (exportingPresets) return;
    setExportingPresets(true);
    try {
      const result = await downloadCategoryPresetsZip('openai');
      setPresetStatusMsg(`Exported ${result.count} preset(s)`);
      pushToast?.({ message: `Exported ${result.count} preset(s)`, tone: 'success' });
    } catch (err) {
      setPresetStatusMsg(`Export failed: ${err.message}`);
      pushToast?.({ message: `Export failed: ${err.message}`, tone: 'error' });
    } finally {
      setExportingPresets(false);
    }
  }, [exportingPresets, pushToast]);

  const handleSaveAsPreset = useCallback(
    async (category, newName, sourceDoc) => {
      if (!newName || !sourceDoc) return;
      setSavingPreset(true);
      try {
        const res = await savePresetDetails(category, newName, {
          data: category === 'openai' ? stripGlobalPresetSettings(sourceDoc.data) : sourceDoc.data,
          orderedPrompts: sourceDoc.orderedPrompts,
          unlinkedPrompts: sourceDoc.unlinkedPrompts,
        });
        await refreshCategoryListState(category);
        if (res?.preset) {
          await handleSelectPreset(category, res.preset.name);
          setPresetStatusMsg(`Created preset "${res.preset.name}"`);
        }
      } catch (err) {
        setPresetStatusMsg(`Save As failed: ${err.message}`);
      } finally {
        setSavingPreset(false);
      }
    },
    [refreshCategoryListState, handleSelectPreset],
  );

  const handleRenamePreset = useCallback(
    async (category, oldName, newName) => {
      if (!oldName || !newName) return;
      try {
        const res = await renamePresetFile(category, oldName, newName);
        await refreshCategoryListState(category);
        if (res?.newName) {
          if (preAutoSwitchPresetsRef.current?.[category] === oldName) {
            updatePreAutoSwitchPreset(category, res.newName);
          }
          setActivePresets((prev) => ({ ...prev, [category]: res.newName }));
          if (category === 'openai' && activeOpenaiDoc?.name === oldName) {
            setActiveOpenaiDoc((prev) => (prev ? { ...prev, name: res.newName } : prev));
          } else if (category === 'textgen' && activeTextgenDoc?.name === oldName) {
            setActiveTextgenDoc((prev) => (prev ? { ...prev, name: res.newName } : prev));
          } else {
            await handleSelectPreset(category, res.newName, { preserveAutoSwitchOrigin: true });
          }
          setPresetStatusMsg(`Renamed "${oldName}" → "${res.newName}"`);
        }
      } catch (err) {
        setPresetStatusMsg(`Rename failed: ${err.message}`);
      }
    },
    [
      activeOpenaiDoc?.name,
      activeTextgenDoc?.name,
      setActiveOpenaiDoc,
      refreshCategoryListState,
      handleSelectPreset,
      updatePreAutoSwitchPreset,
    ],
  );

  const handleDuplicatePreset = useCallback(
    async (category, sourceName) => {
      if (!sourceName) return;
      try {
        const res = await duplicatePresetFile(category, sourceName);
        await refreshCategoryListState(category);
        if (res?.newName) {
          await handleSelectPreset(category, res.newName);
          setPresetStatusMsg(`Duplicated "${sourceName}" → "${res.newName}"`);
        }
      } catch (err) {
        setPresetStatusMsg(`Duplicate failed: ${err.message}`);
      }
    },
    [refreshCategoryListState, handleSelectPreset],
  );

  const handleDeletePreset = useCallback(
    async (category, targetName) => {
      if (!targetName) return;
      try {
        await removePresetFile(category, targetName);
        if (preAutoSwitchPresetsRef.current?.[category] === targetName) {
          updatePreAutoSwitchPreset(category, '');
        }
        const listing = await refreshCategoryListState(category);
        const nextFallback = listing?.presets?.[0]?.name || '';
        if (nextFallback) await handleSelectPreset(category, nextFallback);
        setPresetStatusMsg(`Deleted "${targetName}" (backup saved)`);
      } catch (err) {
        setPresetStatusMsg(`Delete failed: ${err.message}`);
      }
    },
    [refreshCategoryListState, handleSelectPreset, updatePreAutoSwitchPreset],
  );

  const handleBulkDeletePresets = useCallback(
    async (category, names) => {
      if (!Array.isArray(names) || names.length === 0) return;
      try {
        const res = await bulkRemovePresetFiles(category, names);
        if (names.includes(preAutoSwitchPresetsRef.current?.[category])) {
          updatePreAutoSwitchPreset(category, '');
        }
        const listing = await refreshCategoryListState(category);
        if (names.includes(activePresets[category])) {
          const nextFallback = listing?.presets?.[0]?.name || '';
          if (nextFallback) await handleSelectPreset(category, nextFallback);
        }
        setPresetStatusMsg(
          `Bulk deleted ${res?.deletedCount || names.length} presets (backed up)`,
        );
      } catch (err) {
        setPresetStatusMsg(`Bulk delete failed: ${err.message}`);
      }
    },
    [activePresets, refreshCategoryListState, handleSelectPreset, updatePreAutoSwitchPreset],
  );

  const handleExportPreset = useCallback(async (category, name, includeConnection = false) => {
    if (!name) return;
    try {
      const res = await exportPresetFile(category, name, includeConnection);
      if (res?.data) {
        const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = res.fileName || `${name}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        setPresetStatusMsg(
          `Exported "${name}.json" (${includeConnection ? 'with connection' : 'clean'})`,
        );
      }
    } catch (err) {
      setPresetStatusMsg(`Export failed: ${err.message}`);
    }
  }, []);

  const handleImportPresetFiles = useCallback(
    async (category, items) => {
      if (!Array.isArray(items) || items.length === 0) return;
      try {
        const res = await importPresetFiles(category, items);
        await refreshCategoryListState(category);
        const firstImported = res?.imported?.[0]?.name;
        if (firstImported) await handleSelectPreset(category, firstImported);
        setPresetStatusMsg(`Imported ${res?.importedCount || items.length} preset(s)`);
      } catch (err) {
        setPresetStatusMsg(`Import failed: ${err.message}`);
      }
    },
    [refreshCategoryListState, handleSelectPreset],
  );

  const handlePresetMetaPatch = useCallback(async (category, patch) => {
    try {
      const res = await patchCategoryPresetsMeta(category, patch);
      if (res?.presets) {
        if (category === 'openai') setOpenaiPresets(res.presets);
        else if (category === 'textgen') setTextgenPresets(res.presets);
      }
      if (res?.meta) {
        setPresetCategoryMeta((prev) => ({ ...prev, [category]: res.meta }));
        if (category === 'openai') setStarredPresets(res.meta.starred || []);
      }
    } catch {
      // ignore
    }
  }, []);

  const isCurrentPresetDirty = useMemo(() => {
    if (activeOpenaiDoc) {
      const snap = serializeOpenaiComparable(activeOpenaiDoc);
      return Boolean(cleanOpenaiSnapshot && snap !== cleanOpenaiSnapshot);
    }
    if (mainApi !== 'openai' && activeTextgenDoc) {
      const snap = serializeTextgenComparable(activeTextgenDoc);
      return Boolean(cleanTextgenSnapshot && snap !== cleanTextgenSnapshot);
    }
    return false;
  }, [mainApi, activeOpenaiDoc, activeTextgenDoc, cleanOpenaiSnapshot, cleanTextgenSnapshot]);

  const handleBindPresetToCharacter = useCallback(
    async (avatar, presetName, category = 'openai') => {
      const cleanAvatar = String(avatar || '').trim();
      if (!cleanAvatar) return;
      const cleanPreset = presetName ? String(presetName).trim() : '';
      await handlePresetMetaPatch(category, {
        bindCharacter: {
          avatar: cleanAvatar,
          presetName: cleanPreset || null,
        },
      });
      if (
        cleanPreset &&
        cleanAvatar === selectedCardId &&
        activePresets[category] !== cleanPreset &&
        !isCurrentPresetDirty
      ) {
        const originToRemember =
          preAutoSwitchPresetsRef.current?.[category] || activePresets[category] || '';
        updatePreAutoSwitchPreset(
          category,
          originToRemember === cleanPreset ? '' : originToRemember,
        );
        await handleSelectPreset(category, cleanPreset, { preserveAutoSwitchOrigin: true });
      }
    },
    [
      selectedCardId,
      activePresets,
      isCurrentPresetDirty,
      handlePresetMetaPatch,
      handleSelectPreset,
      updatePreAutoSwitchPreset,
    ],
  );

  const handleUnbindAllCharactersFromPreset = useCallback(
    async (presetName, category = 'openai') => {
      const cleanPreset = String(presetName || '').trim();
      if (!cleanPreset) return;
      await handlePresetMetaPatch(category, {
        unbindPresetCharacters: cleanPreset,
      });
    },
    [handlePresetMetaPatch],
  );

  // Auto-activate character-bound preset when entering a bound character, and restore
  // the pre-auto-switch preset when exiting back to an unbound character
  useEffect(() => {
    const transition = evaluateCharacterPresetAutoSwitch({
      presetsBootDone,
      loadingCards,
      bootBaselineRecorded: bootCardBaselineRecordedRef.current,
      lastCardId: lastAutoPresetCardRef.current,
      selectedCardId,
      isDemoCard: Boolean(selectedCardId && isDemoCardId(selectedCardId)),
    });

    bootCardBaselineRecordedRef.current = transition.nextBootBaselineRecorded;
    lastAutoPresetCardRef.current = transition.nextLastCardId;

    if (!transition.shouldApplyBoundPreset) {
      return;
    }

    const activeCategory = mainApi === 'openai' ? 'openai' : 'textgen';
    const bindings = presetCategoryMeta[activeCategory]?.characterBindings || {};
    const boundPreset = selectedCardId
      ? resolveCharacterBoundPreset(bindings, selectedCardId)
      : '';
    const list = activeCategory === 'openai' ? openaiPresets : textgenPresets;
    const currentPreAuto = preAutoSwitchPresetsRef.current?.[activeCategory] || '';

    const action = resolveCharacterPresetSwitchAction({
      boundPreset,
      currentPreset: activePresets[activeCategory],
      preAutoSwitchPreset: currentPreAuto,
      availablePresets: list,
    });

    if (!action.targetPreset) {
      if (action.nextPreAutoSwitchPreset !== currentPreAuto) {
        updatePreAutoSwitchPreset(activeCategory, action.nextPreAutoSwitchPreset);
      }
      return;
    }

    if (isCurrentPresetDirty) {
      pushToast({
        variant: 'info',
        icon: 'sliders',
        message:
          action.mode === 'restore-previous'
            ? `Kept unsaved preset draft ("${action.targetPreset}" was not auto-restored)`
            : `Kept unsaved preset draft (bound preset "${action.targetPreset}" was not auto-applied)`,
      });
      return;
    }

    updatePreAutoSwitchPreset(activeCategory, action.nextPreAutoSwitchPreset);
    handleSelectPreset(activeCategory, action.targetPreset, {
      preserveAutoSwitchOrigin: true,
    });
  }, [
    presetsBootDone,
    loadingCards,
    selectedCardId,
    mainApi,
    presetCategoryMeta,
    openaiPresets,
    textgenPresets,
    activePresets,
    isCurrentPresetDirty,
    handleSelectPreset,
    updatePreAutoSwitchPreset,
    pushToast,
  ]);

  // Persist unsaved prompt/sampler changes for the active preset (without overwriting its .json file)
  useEffect(() => {
    if (!presetsBootReadyRef.current || !presetsBootDone) return;

    if (activeOpenaiDoc?.name && cleanOpenaiSnapshot) {
      syncOpenaiDraftPersistence(activeOpenaiDoc, cleanOpenaiSnapshot, { immediate: false });
    } else if (mainApi !== 'openai' && activeTextgenDoc?.name && cleanTextgenSnapshot) {
      const currentSig = serializeTextgenComparable(activeTextgenDoc);
      if (currentSig !== cleanTextgenSnapshot) {
        if (lastSavedPresetDraftSigRef.current === currentSig) return;
        lastSavedPresetDraftSigRef.current = currentSig;
        const draft = writeCachedPresetDraft({
          category: 'textgen',
          presetName: activeTextgenDoc.name,
          data: activeTextgenDoc.data || {},
          updatedAtMs: Date.now(),
        });
        queueSessionPatch({ presetDraft: draft });
      } else if (
        lastSavedPresetDraftSigRef.current !== null ||
        readCachedPresetDraft()?.category === 'textgen'
      ) {
        lastSavedPresetDraftSigRef.current = null;
        writeCachedPresetDraft(null);
        queueSessionPatch({ presetDraft: null });
      }
    }
  }, [
    presetsBootDone,
    mainApi,
    activeOpenaiDoc,
    cleanOpenaiSnapshot,
    activeTextgenDoc,
    cleanTextgenSnapshot,
    syncOpenaiDraftPersistence,
    queueSessionPatch,
  ]);

  // Surface completed preset events/errors as TopBar notifications
  useEffect(() => {
    const text = String(presetStatusMsg || '').trim();
    if (!text || text.endsWith('...') || /^loaded\s+/i.test(text)) return;
    const isErr = /failed|^error:/i.test(text);
    pushToast({
      variant: isErr ? 'error' : 'success',
      message: text,
    });
  }, [presetStatusMsg, pushToast]);

  const handleRefreshActivePresetScripts = useCallback((presetName, nextScripts) => {
    setActiveOpenaiDoc((prev) => {
      if (!prev || (presetName && prev.name && prev.name !== presetName)) return prev;
      const nextDoc = {
        ...prev,
        data: {
          ...(prev.data || {}),
          extensions: {
            ...(prev.data?.extensions || {}),
            regex_scripts: nextScripts,
          },
        },
      };
      setCleanOpenaiSnapshot((prevSnap) => {
        if (!prevSnap) return prevSnap;
        try {
          const parsedSnap = JSON.parse(prevSnap);
          parsedSnap.data = {
            ...(parsedSnap.data || {}),
            extensions: {
              ...(parsedSnap.data?.extensions || {}),
              regex_scripts: nextScripts,
            },
          };
          return JSON.stringify(parsedSnap);
        } catch {
          return prevSnap;
        }
      });
      return nextDoc;
    });
  }, [setActiveOpenaiDoc]);

  const handleChangeEditingPromptSelection = useCallback(
    (nextSelection, opts) => {
      const skip = Boolean(opts && typeof opts === 'object' && opts.skipGuard);
      const isSamePrompt =
        Boolean(nextSelection && editingPromptSelection) &&
        nextSelection.mode === editingPromptSelection.mode &&
        (nextSelection.mode === 'group'
          ? nextSelection.groupId === editingPromptSelection.groupId
          : (nextSelection.id ?? nextSelection.identifier) ===
            (editingPromptSelection.id ?? editingPromptSelection.identifier));
      if (isSamePrompt) return;

      runWithWorkspaceUnsavedGuard(
        () => {
          if (nextSelection) {
            setTimelinesOpen(false);
            setSheetExpanded(false);
            setEditingIntroTarget(null);
            setCreateCharacterModalOpen(false);
            setPersonaModalOpen(false);
            if (isMobile) {
              setRightOpen(false);
            }
            setEditingPromptSelection(nextSelection);
          } else {
            setEditingPromptSelection(null);
            scrollToChatBottom();
          }
        },
        { skipGuard: skip },
      );
    },
    [
      editingPromptSelection,
      isMobile,
      setTimelinesOpen,
      setSheetExpanded,
      setEditingIntroTarget,
      setCreateCharacterModalOpen,
      setPersonaModalOpen,
      setRightOpen,
      scrollToChatBottom,
      runWithWorkspaceUnsavedGuard,
    ],
  );

  const handlePatchOpenaiData = useCallback(
    (patch) => {
      if (!patch || typeof patch !== 'object') return;
      handlePatchGenerationSettings(patch);
      patch = stripGenerationSettings(patch);
      if (!Object.keys(patch).length) return;
      const baseDoc = activeOpenaiDocRef.current;
      if (!baseDoc) {
        setActiveOpenaiDoc((prev) =>
          prev ? { ...prev, data: { ...(prev.data || {}), ...patch } } : prev,
        );
        return;
      }
      const nextDoc = {
        ...baseDoc,
        data: { ...(baseDoc.data || {}), ...patch },
      };
      activeOpenaiDocRef.current = nextDoc;
      setActiveOpenaiDoc(nextDoc);
      syncOpenaiDraftPersistence(nextDoc, cleanOpenaiSnapshotRef.current, { immediate: true });
    },
    [syncOpenaiDraftPersistence, setActiveOpenaiDoc, handlePatchGenerationSettings],
  );

  const handleSaveEditedPromptInDoc = useCallback(
    (updatedPrompt) => {
      const baseDoc = activeOpenaiDocRef.current;
      if (!baseDoc) return;
      const nextDoc = computeDocWithEditedPrompt(baseDoc, updatedPrompt);
      activeOpenaiDocRef.current = nextDoc;
      setActiveOpenaiDoc(nextDoc);
      syncOpenaiDraftPersistence(nextDoc, cleanOpenaiSnapshotRef.current, { immediate: true });
    },
    [syncOpenaiDraftPersistence, setActiveOpenaiDoc],
  );

  const handleSaveEditedGroupInDoc = useCallback(
    (updatedGroup, promptTokenContext) => {
      const baseDoc = activeOpenaiDocRef.current;
      if (!baseDoc) return;
      const nextDoc = computeDocWithEditedGroup(baseDoc, updatedGroup, promptTokenContext);
      activeOpenaiDocRef.current = nextDoc;
      setActiveOpenaiDoc(nextDoc);
      syncOpenaiDraftPersistence(nextDoc, cleanOpenaiSnapshotRef.current, { immediate: true });
    },
    [syncOpenaiDraftPersistence, setActiveOpenaiDoc],
  );

  return {
    promptEditorSheetRef,
    mainApi,
    openaiPresets,
    textgenPresets,
    activePresets,
    starredPresets,
    presetCategoryMeta,
    activeOpenaiDoc,
    generationSettings,
    handlePatchGenerationSettings,
    setActiveOpenaiDoc,
    activeTextgenDoc,
    setActiveTextgenDoc,
    presetStatusMsg,
    setPresetStatusMsg,
    savingPreset,
    loadingPreset,
    isCurrentPresetDirty,
    editingPromptSelection,
    setEditingPromptSelection,
    refreshCategoryListState,
    handleSelectPreset,
    handleRevertPreset,
    handleSavePresetDoc,
    handleSaveAsPreset,
    handleCreateEmptyPreset,
    handleExportAllPresets,
    exportingPresets,
    handleRenamePreset,
    handleDuplicatePreset,
    handleDeletePreset,
    handleBulkDeletePresets,
    handleExportPreset,
    handleImportPresetFiles,
    handlePresetMetaPatch,
    handleBindPresetToCharacter,
    handleUnbindAllCharactersFromPreset,
    handleRefreshActivePresetScripts,
    loadPresetsAndVault,
    handleChangeEditingPromptSelection,
    handlePatchOpenaiData,
    handleSaveEditedPromptInDoc,
    handleSaveEditedGroupInDoc,
  };
}
