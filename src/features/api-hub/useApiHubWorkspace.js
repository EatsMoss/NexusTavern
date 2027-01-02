import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  fetchApiHubState,
  patchApiHubSettings,
  selectApiHubModel,
  selectApiHubModelGroup,
  patchApiHubProvider,
  fetchProviderModelsLive,
  createCustomApiHubProvider,
  removeCustomApiHubProvider,
  revealApiHubConnectionKey,
  pingApiHubConnections,
  fetchConnectionTelemetry,
  addApiHubCustomFamily,
  deleteApiHubCustomFamily,
  createApiHubModelGroup,
  updateApiHubModelGroup,
  deleteApiHubModelGroup,
} from '@core/api/apiHubApi.js';
import { decisionApi } from '@core/api/decisionApi.js';
import { decisionState } from '@core/chats/decisionContract.js';

const API_HUB_CACHE_KEY = 'nexustavern_api_hub_cache_v1';

function readCachedApiHubState() {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(API_HUB_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && Array.isArray(parsed.connections) ? parsed : null;
  } catch {
    return null;
  }
}

function writeCachedApiHubState(state) {
  if (typeof localStorage === 'undefined' || !state || !Array.isArray(state.connections)) return;
  try {
    localStorage.setItem(API_HUB_CACHE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Domain workspace controller for the Zero-Trust API Hub (`api-hub.json` +
 * `secrets.json`), model selection, live model catalog fetching, custom
 * provider/family CRUD, connection pings, telemetry, and `ApiHubModal` state.
 */
export function useApiHubWorkspace({ onModelError } = {}) {
  const [apiHubState, setApiHubStateRaw] = useState(() => readCachedApiHubState());
  const [apiModalTab, setApiModalTab] = useState(null);
  const [decisionConnectionId, setDecisionConnectionId] = useState('');

  const setApiHubState = useCallback((nextVal) => {
    setApiHubStateRaw((prev) => {
      const resolved = typeof nextVal === 'function' ? nextVal(prev) : nextVal;
      if (resolved === prev) return prev;
      if (resolved && Array.isArray(resolved.connections)) {
        writeCachedApiHubState(resolved);
      }
      return resolved;
    });
  }, []);

  const applyHubResponse = useCallback(
    (res) => {
      if (!res) return;
      if (res.hub) {
        setApiHubState(res.hub);
      } else {
        setApiHubState(res);
      }
    },
    [setApiHubState],
  );

  // Hydrate sanitized API Hub connections & active model independently on mount
  // so mobile/tunnel clients immediately display configured proxies without waiting on presets.
  useEffect(() => {
    let cancelled = false;
    let retryTimer = null;

    const loadHub = async (attempt = 0) => {
      try {
        const res = await fetchApiHubState();
        if (!cancelled && res?.ok) {
          applyHubResponse(res);
        }
      } catch {
        if (!cancelled && attempt < 3) {
          retryTimer = setTimeout(() => loadHub(attempt + 1), 1200 * (attempt + 1));
        }
      }
    };

    loadHub(0);
    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [applyHubResponse]);

  const handleUpdateHubSettings = useCallback(async (patch) => {
    const res = await patchApiHubSettings(patch);
    applyHubResponse(res);
    return res;
  }, [applyHubResponse]);

  const handleSelectHubModel = useCallback(
    async (providerId, modelId = null) => {
      try {
        const res = await selectApiHubModel(providerId, modelId);
        applyHubResponse(res);
      } catch (err) {
        onModelError?.(`Model switch error: ${err.message}`);
      }
    },
    [applyHubResponse, onModelError],
  );

  const handleSelectHubModelGroup = useCallback(
    async (providerId, groupId) => {
      try {
        const res = await selectApiHubModelGroup(providerId, groupId);
        applyHubResponse(res);
      } catch (err) {
        onModelError?.(`Model group switch error: ${err.message}`);
      }
    },
    [applyHubResponse, onModelError],
  );

  const handleUpdateHubProvider = useCallback(
    async (providerId, patch) => {
      const res = await patchApiHubProvider(providerId, patch);
      applyHubResponse(res);
      return res;
    },
    [applyHubResponse],
  );

  const handleFetchHubModels = useCallback(
    async (providerId, pendingPatch) => {
      try {
        const res = await fetchProviderModelsLive(providerId, pendingPatch);
        applyHubResponse(res);
        return res;
      } catch (err) {
        const fresh = await fetchApiHubState().catch(() => null);
        if (fresh?.ok) applyHubResponse(fresh);
        throw err;
      }
    },
    [applyHubResponse],
  );

  const handleCreateCustomHubConn = useCallback(
    async (payload) => {
      const res = await createCustomApiHubProvider(payload);
      applyHubResponse(res);
      return res;
    },
    [applyHubResponse],
  );

  const handleDeleteCustomHubConn = useCallback(
    async (providerId) => {
      const res = await removeCustomApiHubProvider(providerId);
      applyHubResponse(res);
      return res;
    },
    [applyHubResponse],
  );

  const handleRevealHubKey = useCallback(async (connectionId, keyId = '') => {
    const res = await revealApiHubConnectionKey(connectionId, keyId);
    return res?.apiKey || '';
  }, []);

  const handlePingHubConnections = useCallback(async () => {
    const res = await pingApiHubConnections();
    applyHubResponse(res);
    return res;
  }, [applyHubResponse]);

  const handleFetchHubTelemetry = useCallback(
    async (connectionId) => {
      const res = await fetchConnectionTelemetry(connectionId);
      applyHubResponse(res);
      return res;
    },
    [applyHubResponse],
  );

  const handleAddHubCustomFamily = useCallback(
    async (payload) => {
      const res = await addApiHubCustomFamily(payload);
      applyHubResponse(res);
      return res;
    },
    [applyHubResponse],
  );

  const handleDeleteHubCustomFamily = useCallback(
    async (familyId) => {
      const res = await deleteApiHubCustomFamily(familyId);
      applyHubResponse(res);
      return res;
    },
    [applyHubResponse],
  );

  const handleClickModelBadge = useCallback((tab = 'custom_endpoint', id = '') => {
    setDecisionConnectionId(tab === 'decisions' ? id : '');
    setApiModalTab(tab);
  }, []);

  const setDecisionState = useCallback((state) => {
    setApiHubState((hub) => ({ ...hub, ...decisionState(state) }));
  }, [setApiHubState]);

  const handleSelectDecisionConnection = useCallback(async (id) => {
    setDecisionState(await decisionApi.select(id));
  }, [setDecisionState]);

  const handleCreateHubModelGroup = useCallback(
    async (connectionId, payload) => {
      const res = await createApiHubModelGroup(connectionId, payload);
      applyHubResponse(res);
      return res;
    },
    [applyHubResponse],
  );

  const handleUpdateHubModelGroup = useCallback(
    async (connectionId, groupId, patch) => {
      const res = await updateApiHubModelGroup(connectionId, groupId, patch);
      applyHubResponse(res);
      return res;
    },
    [applyHubResponse],
  );

  const handleDeleteHubModelGroup = useCallback(
    async (connectionId, groupId) => {
      const res = await deleteApiHubModelGroup(connectionId, groupId);
      applyHubResponse(res);
      return res;
    },
    [applyHubResponse],
  );

  const activeModelMeta = useMemo(() => {
    const activeHubConnObj =
      (apiHubState?.connections || []).find(
        (c) => c.id === (apiHubState?.activeConnectionId || apiHubState?.activeProviderId),
      ) || null;
    if (!activeHubConnObj) return null;
    const rawModelId = apiHubState?.activeModelId || '';
    const activeHubModelObj =
      (activeHubConnObj.models || []).find((m) => m.id === rawModelId) || null;
    return {
      groupLabel: activeHubConnObj.modelGroups?.find(
        (group) => group.id === apiHubState?.activeModelGroupId,
      )?.label || '',
      modelId: activeHubModelObj?.upstreamModelId || rawModelId || '',
      rawModelId,
      upstreamModelId: activeHubModelObj?.upstreamModelId || rawModelId || '',
      modelName: activeHubModelObj?.name || apiHubState?.activeModelName || '',
      family: activeHubModelObj?.family || '',
      protocol: activeHubModelObj?.protocol || 'openai',
      routeId: activeHubModelObj?.routeId || activeHubConnObj.activeRouteId || '',
      connectionType: activeHubConnObj.type || '',
      capabilityMode: activeHubConnObj.capabilityMode || 'auto',
      customThinkingTags: activeHubConnObj.customThinkingTags || null,
      customFamilies: Array.isArray(apiHubState?.customFamilies)
        ? apiHubState.customFamilies
        : [],
    };
  }, [apiHubState]);

  return {
    apiHubState,
    setApiHubState,
    apiModalTab,
    setApiModalTab,
    decisionConnectionId,
    setDecisionState,
    handleSelectDecisionConnection,
    selectedModelLabel: activeModelMeta?.groupLabel || (activeModelMeta?.modelId
      ? activeModelMeta.modelName || activeModelMeta.modelId : ''),
    activeModelMeta,
    applyHubResponse,
    handleSelectHubModel,
    handleSelectHubModelGroup,
    handleUpdateHubProvider,
    handleUpdateHubSettings,
    handleFetchHubModels,
    handleCreateCustomHubConn,
    handleDeleteCustomHubConn,
    handleRevealHubKey,
    handlePingHubConnections,
    handleFetchHubTelemetry,
    handleAddHubCustomFamily,
    handleDeleteHubCustomFamily,
    handleCreateHubModelGroup,
    handleUpdateHubModelGroup,
    handleDeleteHubModelGroup,
    handleClickModelBadge,
  };
}
