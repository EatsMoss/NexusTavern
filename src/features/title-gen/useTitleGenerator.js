import { useState, useEffect, useCallback, useRef } from 'react';
import {
  fetchTitleGenConfig,
  updateTitleGenConfig,
  resetTitleGenConfig,
  requestGeneratedChatTitle,
} from '@core/titleGen/titleGenApi.js';
import { normalizeTitleGenConfig } from '@core/titleGen/titleGenEngine.js';

const SAVE_DEBOUNCE_MS = 350;

export function useTitleGenerator({
  enabled = true,
  connections = [],
  activeConnectionId = '',
  activeModelId = '',
  onNotify,
} = {}) {
  const [config, setConfig] = useState(() => normalizeTitleGenConfig(null));
  const pendingPatchRef = useRef({});
  const timerRef = useRef(0);

  const syncTitleGenConfig = useCallback(async () => {
    try {
      const res = await fetchTitleGenConfig();
      if (res?.ok && res.config) {
        setConfig(normalizeTitleGenConfig(res.config));
      }
    } catch {
      // background sync fallback
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    syncTitleGenConfig();
  }, [enabled, syncTitleGenConfig]);

  useEffect(() => () => clearTimeout(timerRef.current), []);

  const flushPatch = useCallback(
    async (patchToSave) => {
      try {
        const res = await updateTitleGenConfig(patchToSave);
        if (res?.config) setConfig(normalizeTitleGenConfig(res.config));
      } catch (err) {
        onNotify?.(err?.message || 'Failed to save Title Generator settings', 'error');
        syncTitleGenConfig();
      }
    },
    [onNotify, syncTitleGenConfig],
  );

  const handlePatchConfig = useCallback(
    (patch = {}, { immediate = false } = {}) => {
      if (!patch || typeof patch !== 'object') return;
      setConfig((prev) => normalizeTitleGenConfig({ ...prev, ...patch }));
      pendingPatchRef.current = { ...pendingPatchRef.current, ...patch };
      clearTimeout(timerRef.current);

      if (immediate) {
        const payload = pendingPatchRef.current;
        pendingPatchRef.current = {};
        flushPatch(payload);
      } else {
        timerRef.current = setTimeout(() => {
          const payload = pendingPatchRef.current;
          pendingPatchRef.current = {};
          flushPatch(payload);
        }, SAVE_DEBOUNCE_MS);
      }
    },
    [flushPatch],
  );

  const handleToggleEnabled = useCallback(
    (nextEnabled) => handlePatchConfig({ enabled: Boolean(nextEnabled) }, { immediate: true }),
    [handlePatchConfig],
  );

  const handleToggleCustomModel = useCallback(
    (nextUseCustom) => {
      const flag = Boolean(nextUseCustom);
      let nextConnId = config.customConnectionId;
      let nextModelId = config.customModelId;

      if (flag && Array.isArray(connections) && connections.length > 0) {
        const pickedConn =
          connections.find((c) => c.id === nextConnId) ||
          connections.find((c) => c.id === activeConnectionId) ||
          connections[0];
        if (pickedConn) {
          nextConnId = pickedConn.id;
          const models = Array.isArray(pickedConn.models) ? pickedConn.models : [];
          const validModel =
            models.find((m) => m.id === nextModelId) ||
            models.find((m) => m.id === pickedConn.lastUsedModelId) ||
            models.find((m) => m.id === activeModelId) ||
            models[0] ||
            null;
          nextModelId = validModel?.id || nextModelId || activeModelId || '';
        }
      }

      handlePatchConfig(
        { useCustomModel: flag, customConnectionId: nextConnId, customModelId: nextModelId },
        { immediate: true },
      );
    },
    [
      config.customConnectionId,
      config.customModelId,
      connections,
      activeConnectionId,
      activeModelId,
      handlePatchConfig,
    ],
  );

  const handleSelectCustomTarget = useCallback(
    (connId, modelId = null) => {
      const targetConnId = String(connId || '').trim();
      if (!targetConnId) return;

      let resolvedModelId = modelId ? String(modelId).trim() : '';
      if (!resolvedModelId && Array.isArray(connections)) {
        const conn = connections.find((c) => c.id === targetConnId);
        const models = Array.isArray(conn?.models) ? conn.models : [];
        const keepCurrent =
          config.customModelId && models.find((m) => m.id === config.customModelId);
        const fromLastUsed =
          conn?.lastUsedModelId && models.find((m) => m.id === conn.lastUsedModelId);
        resolvedModelId = keepCurrent?.id || fromLastUsed?.id || models[0]?.id || '';
      }

      handlePatchConfig(
        { customConnectionId: targetConnId, customModelId: resolvedModelId },
        { immediate: true },
      );
    },
    [connections, config.customModelId, handlePatchConfig],
  );

  const handleResetDefaults = useCallback(async () => {
    try {
      const res = await resetTitleGenConfig();
      if (res?.config) setConfig(normalizeTitleGenConfig(res.config));
      onNotify?.('Restored default Title Generator prompt', 'info');
    } catch (err) {
      onNotify?.(err?.message || 'Failed to restore default prompt', 'error');
    }
  }, [onNotify]);

  const handleImportConfig = useCallback(
    (importedCfg) => {
      handlePatchConfig(normalizeTitleGenConfig(importedCfg), { immediate: true });
      onNotify?.('Imported Title Generator configuration', 'success');
    },
    [handlePatchConfig, onNotify],
  );

  const generateTitle = useCallback(
    async ({ avatar, file, kind = 'branch', previousTitle = '', isGroup = false }) => {
      const res = await requestGeneratedChatTitle({
        avatar,
        file,
        kind,
        previousTitle,
        isGroup,
      });
      return res?.title || '';
    },
    [],
  );

  return {
    config,
    enabled: config.enabled,
    useCustomModel: config.useCustomModel,
    customConnectionId: config.customConnectionId,
    customModelId: config.customModelId,
    handlePatchConfig,
    handleToggleEnabled,
    handleToggleCustomModel,
    handleSelectCustomTarget,
    handleResetDefaults,
    handleImportConfig,
    generateTitle,
    syncTitleGenConfig,
  };
}
