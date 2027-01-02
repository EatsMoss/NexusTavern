import { useState, useEffect, useRef, useCallback } from 'react';
import {
  fetchAutoTitleState,
  updateAutoTitleState,
  resetAutoTitleState,
} from '@core/chats/autoTitleApi.js';
import { normalizeAutoTitleConfig } from '@core/chats/chatAutoTitle.js';

const SAVE_DEBOUNCE_MS = 350;

export function useAutoTitle({ enabled = true, onNotify } = {}) {
  const [config, setConfig] = useState(() => normalizeAutoTitleConfig(null));
  const pendingPatchRef = useRef({});
  const debounceTimerRef = useRef(null);

  const syncConfig = useCallback(async () => {
    try {
      const res = await fetchAutoTitleState();
      if (res?.ok && res.config) {
        setConfig(normalizeAutoTitleConfig(res.config));
      }
    } catch {
      // background sync fallback
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    syncConfig();
  }, [enabled, syncConfig]);

  const flushPendingPatch = useCallback(async () => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    const patch = pendingPatchRef.current;
    pendingPatchRef.current = {};
    if (!patch || Object.keys(patch).length === 0) return;

    try {
      const res = await updateAutoTitleState(patch);
      if (res?.config) {
        setConfig(normalizeAutoTitleConfig(res.config));
      }
    } catch (err) {
      onNotify?.(err?.message || 'Failed to save Chat Auto-Title settings', 'error');
      syncConfig();
    }
  }, [onNotify, syncConfig]);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  const handlePatchConfig = useCallback(
    (patch = {}, { immediate = false } = {}) => {
      if (!patch || typeof patch !== 'object') return;
      setConfig((prev) => normalizeAutoTitleConfig({ ...prev, ...patch }));
      pendingPatchRef.current = { ...pendingPatchRef.current, ...patch };

      if (immediate) {
        flushPendingPatch();
        return;
      }

      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = setTimeout(() => {
        flushPendingPatch();
      }, SAVE_DEBOUNCE_MS);
    },
    [flushPendingPatch],
  );

  const handleResetDefaults = useCallback(async () => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    pendingPatchRef.current = {};
    try {
      const res = await resetAutoTitleState();
      if (res?.config) {
        setConfig(normalizeAutoTitleConfig(res.config));
        onNotify?.('Restored default Chat Auto-Title settings & prompts', 'info');
      }
    } catch (err) {
      onNotify?.(err?.message || 'Failed to reset Chat Auto-Title defaults', 'error');
      syncConfig();
    }
  }, [onNotify, syncConfig]);

  const handleImportConfig = useCallback(
    async (importedConfig) => {
      const normalized = normalizeAutoTitleConfig(importedConfig);
      setConfig(normalized);
      pendingPatchRef.current = {};
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      try {
        const res = await updateAutoTitleState(normalized);
        if (res?.config) {
          setConfig(normalizeAutoTitleConfig(res.config));
        }
        onNotify?.('Imported Chat Auto-Title configuration', 'info');
      } catch (err) {
        onNotify?.(err?.message || 'Failed to import Chat Auto-Title configuration', 'error');
        syncConfig();
      }
    },
    [onNotify, syncConfig],
  );

  return {
    config,
    syncConfig,
    handlePatchConfig,
    handleResetDefaults,
    handleImportConfig,
  };
}
