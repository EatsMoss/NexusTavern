import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  fetchRegexWorkspace, saveRegexScripts, patchRegexMasterSwitch,
  saveRegexFoldersMeta, toggleRegexRuleBinding,
} from '@core/regex/regexApi.js';
import { resolveBoundRegexScripts } from '@core/regex/regexBindings.js';
import { setRegexDisplayState } from '@core/regex/regexDisplayStore.js';

export function useRegexWorkspace({
  enabled = true, activeCardAvatar = '', activePresetName = '', onNotify,
} = {}) {
  const [masterEnabled, setMasterEnabled] = useState(true);
  const [globalScripts, setGlobalScripts] = useState([]);
  const [bindings, setBindings] = useState({});
  const [foldersMeta, setFoldersMeta] = useState({});

  const syncWorkspace = useCallback(async () => {
    const res = await fetchRegexWorkspace();
    if (!res?.ok) return;
    setMasterEnabled(res.masterEnabled !== false);
    setGlobalScripts(res.globalScripts || []);
    setBindings(res.bindings || {});
    setFoldersMeta(res.foldersMeta || {});
  }, []);

  useEffect(() => {
    if (enabled) syncWorkspace().catch(() => {});
  }, [enabled, syncWorkspace]);

  const activeScripts = useMemo(() => masterEnabled
    ? resolveBoundRegexScripts(globalScripts, bindings, {
      cardAvatar: activeCardAvatar, presetName: activePresetName,
    }) : [], [masterEnabled, globalScripts, bindings, activeCardAvatar, activePresetName]);

  useEffect(() => {
    setRegexDisplayState({ masterEnabled, globalScripts: activeScripts });
  }, [masterEnabled, activeScripts]);

  const handleToggleMaster = useCallback(async (value) => {
    setMasterEnabled(value);
    try {
      await patchRegexMasterSwitch(value);
    } catch (err) {
      onNotify?.(err?.message || 'Failed to update Regex master switch', 'error');
      await syncWorkspace();
    }
  }, [onNotify, syncWorkspace]);

  const handleSaveScripts = useCallback(async (scripts) => {
    setGlobalScripts(scripts);
    try {
      await saveRegexScripts({ scripts });
    } catch (err) {
      onNotify?.(err?.message || 'Failed to save Regex rules', 'error');
      await syncWorkspace();
    }
  }, [onNotify, syncWorkspace]);

  const handleSaveFolders = useCallback(async (folders, assignments) => {
    setFoldersMeta({ global: { folders, assignments } });
    try {
      const res = await saveRegexFoldersMeta({ folders, assignments });
      setFoldersMeta(res.foldersMeta || {});
    } catch (err) {
      onNotify?.(err?.message || 'Failed to save Regex folders', 'error');
      await syncWorkspace();
    }
  }, [onNotify, syncWorkspace]);

  const handleToggleBinding = useCallback(async (scriptId, type) => {
    const target = type === 'characters' ? activeCardAvatar : activePresetName;
    if (!target) return;
    try {
      const res = await toggleRegexRuleBinding({ scriptId, type, target });
      setBindings(res.bindings || {});
    } catch (err) {
      onNotify?.(err?.message || 'Failed to update Regex binding', 'error');
    }
  }, [activeCardAvatar, activePresetName, onNotify]);

  return {
    masterEnabled, globalScripts, activeScripts, bindings,
    scopeFolders: foldersMeta.global?.folders || [],
    scopeAssignments: foldersMeta.global?.assignments || {},
    handleToggleMaster, handleSaveScripts, handleSaveFolders, handleToggleBinding,
  };
}