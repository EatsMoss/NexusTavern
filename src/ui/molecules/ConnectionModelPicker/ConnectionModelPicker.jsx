import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useViewport } from '@core/hooks/useViewport.js';
import { decisionProviders } from '@core/api/decisionContract.js';
import { useMobileBackIntercept } from '@core/hooks/backNavigationStack.js';
import { Icon } from '@ui/atoms/Icon/Icon.jsx';
import { Badge } from '@ui/atoms/Badge/Badge.jsx';
import { Button } from '@ui/atoms/Button/Button.jsx';
import { Tooltip } from '@ui/atoms/Tooltip/Tooltip.jsx';
import { Input, SearchInput } from '@ui/atoms/Input/Input.jsx';
import { OverlayScrollArea } from '@ui/atoms/OverlayScrollArea/OverlayScrollArea.jsx';
import { ChipScrollStrip } from '@ui/molecules/ChipScrollStrip/ChipScrollStrip.jsx';
import { useBottomSheetDrag } from '@ui/organisms/BottomSheet/useBottomSheetDrag.js';
import './ConnectionModelPicker.css';

function formatTokensShort(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return null;
  if (n >= 1000000) return `${Number((n / 1000000).toFixed(1))}M`;
  if (n >= 1000) return `${Math.round(n / 1000)}K`;
  return String(n);
}

/**
 * Formats proxy-locked context badge (`LOCKED/MAX`, e.g. `200K/1M` or `128K`).
 * Returns `null` when the proxy does not report a locked context limit.
 */
export function formatContextBadge(lockedContextLength, maxContextLength = null) {
  const lockedStr = formatTokensShort(lockedContextLength);
  if (!lockedStr) return null;
  const lockedNum = Number(lockedContextLength);
  const maxNum = Number(maxContextLength);
  if (Number.isFinite(maxNum) && maxNum > lockedNum) {
    const maxStr = formatTokensShort(maxNum);
    if (maxStr && maxStr !== lockedStr) {
      return `${lockedStr}/${maxStr}`;
    }
  }
  return lockedStr;
}

const FAMILY_LABELS = {
  claude: 'Claude',
  gemini: 'Gemini',
  deepseek: 'DeepSeek',
  gpt: 'GPT',
  grok: 'Grok',
  mistral: 'Mistral',
  llama: 'Llama',
  qwen: 'Qwen',
};

const ROUTE_ACRONYM_MAP = {
  gcp: 'GCP',
  aws: 'AWS',
  ai: 'AI',
  oai: 'OAI',
  openai: 'OpenAI',
  openrouter: 'OpenRouter',
  deepseek: 'DeepSeek',
  xai: 'xAI',
  glm: 'GLM',
  zai: 'Z.AI',
  nvidia: 'NVIDIA',
  groq: 'Groq',
  qwen: 'Qwen',
};

const KNOWN_ROUTE_LABELS = {
  anthropic: 'Anthropic',
  'gcp/claude': 'GCP Claude',
  'aws/claude': 'AWS Claude',
  aws: 'AWS Bedrock',
  'google-ai': 'Google AI',
  'gcp/gemini': 'GCP Gemini',
  'vertex-ai': 'Vertex AI',
  vertex: 'Vertex Gemini',
  openai: 'OpenAI',
  'azure/openai': 'Azure OpenAI',
  openrouter: 'OpenRouter',
  deepseek: 'DeepSeek',
  xai: 'xAI (Grok)',
  mistral: 'Mistral',
  'mistral-ai': 'Mistral AI',
  glm: 'GLM (Z.AI)',
  zai: 'Z.AI (GLM)',
  moonshot: 'Moonshot (Kimi)',
  qwen: 'Qwen',
  groq: 'Groq',
  nvidia: 'NVIDIA',
  cohere: 'Cohere',
};

export function normalizePickerRouteId(rawPath = '') {
  let raw = String(rawPath || '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) {
    try {
      raw = new URL(raw).pathname || '';
    } catch {
      // keep raw
    }
  }
  raw = raw
    .replace(/[?#].*$/, '')
    .replace(/\/(?:v1|v1beta)\/(?:chat\/completions|completions|messages|models)(?:\/.*)?$/i, '')
    .replace(/\/(?:chat\/completions|completions|messages|models)(?:\/.*)?$/i, '')
    .replace(/\/(?:v1|v1beta)$/i, '')
    .replace(/^\/+|\/+$/g, '')
    .replace(/^proxy\//i, '')
    .replace(/^\/+|\/+$/g, '')
    .toLowerCase();
  return raw === 'proxy' ? '' : raw;
}

export function formatPickerRouteLabel(routeId = '') {
  const clean = normalizePickerRouteId(routeId);
  if (!clean) return '';
  if (KNOWN_ROUTE_LABELS[clean]) return KNOWN_ROUTE_LABELS[clean];
  return clean
    .split(/[/_-]+/)
    .filter(Boolean)
    .map((part) => ROUTE_ACRONYM_MAP[part] || part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function formatConnTypeLabel(type) {
  if (type === 'custom_endpoint') return 'Custom Endpoint';
  if (type === 'rp_proxy') return 'RP Proxy';
  if (type === 'oai_proxy') return 'OAI-Comp';
  if (type === 'official_api') return 'Official API';
  return 'Connection';
}

function getConnDotState(conn) {
  if (!conn) return 'is-warn';
  if (conn.health?.state === 'offline') return 'is-dead';
  if (conn.hasKey && conn.aliveKeysCount === 0) return 'is-dead';
  if (conn.health?.state === 'degraded') return 'is-warn';
  if (conn.health?.state === 'online' || conn.isConfigured) return 'is-ok';
  return 'is-warn';
}

async function copyTextToClipboard(text) {
  const val = String(text || '');
  if (!val) return false;
  if (navigator?.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(val);
      return true;
    } catch {
      // Fallback below for non-HTTPS LAN mobile contexts
    }
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = val;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function ConnectionModelPicker({
  connections = [],
  decisionConnections = [],
  activeDecisionConnectionId = '',
  showDecisionConnections = false,
  onSelectDecisionConnection,
  customFamilies = [],
  activeConnectionId = '',
  activeModelId = '',
  activeModelName = '',
  placement = 'top',
  fullWidth = false,
  showConnectionName = false,
  openPane: controlledOpenPane,
  onOpenPaneChange,
  hideTrigger = false,
  onSelectConnection,
  onUpdateConnection,
  onFetchConnectionModels,
  onDeleteConnection,
  onRevealConnectionKey,
  onPingConnections,
  onFetchTelemetry,
  onAddCustomFamily,
  onDeleteCustomFamily,
  onOpenAddConnection,
  className = '',
}) {
  const { isMobile } = useViewport();
  // 'provider' | 'model' | null
  const [uncontrolledOpenPane, setUncontrolledOpenPane] = useState(null);
  const isControlled = controlledOpenPane !== undefined;
  const openPane = isControlled ? controlledOpenPane : uncontrolledOpenPane;
  const setOpenPane = useCallback(
    (nextVal) => {
      const resolved = typeof nextVal === 'function' ? nextVal(openPane) : nextVal;
      if (!isControlled) {
        setUncontrolledOpenPane(resolved);
      }
      onOpenPaneChange?.(resolved);
    },
    [isControlled, openPane, onOpenPaneChange],
  );
  const lastPaneRef = useRef('provider');
  if (openPane) {
    lastPaneRef.current = openPane;
  }
  const [modelQuery, setModelQuery] = useState('');
  const [familyFilter, setFamilyFilter] = useState('all'); // 'all' | 'starred' | `route:${id}` | family | custom.id
  const [addingFamily, setAddingFamily] = useState(false);
  const [newFamilyDraft, setNewFamilyDraft] = useState('');
  const [newRoutePathDraft, setNewRoutePathDraft] = useState('');
  const [newRouteLabelDraft, setNewRouteLabelDraft] = useState('');
  const [localFamilies, setLocalFamilies] = useState([]);
  const [localRoutesByConn, setLocalRoutesByConn] = useState({});

  // Inline provider / keychain state (no modal needed!)
  const [expandedKeysConnId, setExpandedKeysConnId] = useState(null);
  const [newBackupKeyDraft, setNewBackupKeyDraft] = useState('');
  const [replacingKeyId, setReplacingKeyId] = useState(null);
  const [replaceKeyDraft, setReplaceKeyDraft] = useState('');
  const [confirmDeleteConnId, setConfirmDeleteConnId] = useState(null);

  // Inline custom model adder in Model Popover
  const [addingCustomModel, setAddingCustomModel] = useState(false);
  const [customModelDraft, setCustomModelDraft] = useState('');

  // Busy & inline feedback
  const [busyConnId, setBusyConnId] = useState(null);
  const [feedback, setFeedback] = useState(null); // { type: 'ok' | 'error', text: string }
  const [copiedToken, setCopiedToken] = useState('');

  const flashCopied = (token) => {
    setCopiedToken(token);
    setTimeout(() => {
      setCopiedToken((prev) => (prev === token ? '' : prev));
    }, 1600);
  };

  const handleCopyUrl = async (conn) => {
    if (!conn?.baseUrl) return;
    const ok = await copyTextToClipboard(conn.baseUrl);
    if (ok) flashCopied(`url:${conn.id}`);
  };

  const handleCopyKey = async (connId, keyId = '') => {
    const token = keyId ? `key:${keyId}` : `activekey:${connId}`;
    try {
      if (onRevealConnectionKey) {
        const rawKey = await onRevealConnectionKey(connId, keyId);
        if (rawKey) {
          const ok = await copyTextToClipboard(rawKey);
          if (ok) flashCopied(token);
        }
      } else {
        // UI-Kit demo fallback
        const conn = connections.find((c) => c.id === connId);
        const k = keyId ? conn?.keys?.find((x) => x.id === keyId) : conn?.keys?.[0];
        if (k?.masked) {
          await copyTextToClipboard(k.masked);
          flashCopied(token);
        }
      }
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Could not copy key' });
    }
  };

  const wrapRef = useRef(null);
  const sheetRef = useRef(null);
  const searchRef = useRef(null);
  const closePane = useCallback(() => setOpenPane(null), [setOpenPane]);
  const {
    rendered: paneRendered,
    isClosing: paneClosing,
    dragOffsetY: paneDragY,
    closeStartY: paneCloseStartY,
    isDragging: paneDragging,
    scrimProgress: paneScrimProgress,
    dragZoneHandlers: paneDragZoneHandlers,
    sheetTouchHandlers: paneTouchHandlers,
  } = useBottomSheetDrag({
    open: Boolean(openPane),
    onClose: closePane,
    sheetRef,
    enabled: isMobile,
  });
  const activeRenderedPane = openPane || (paneRendered ? lastPaneRef.current : null);

  useMobileBackIntercept(Boolean(openPane && isMobile), () => {
    closePane();
  });
  const [popoverPos, setPopoverPos] = useState({
    left: 12,
    bottom: 64,
    top: null,
    maxHeight: null,
    width: 420,
  });

  const updatePosition = useCallback(() => {
    if (!wrapRef.current || typeof window === 'undefined') return;
    if (window.innerWidth <= 767) return;
    const rect = wrapRef.current.getBoundingClientRect();
    const width = Math.min(420, window.innerWidth - 24);
    let left = rect.left;
    if (left + width > window.innerWidth - 12) {
      left = window.innerWidth - width - 12;
    }
    if (left < 12) left = 12;

    if (placement === 'bottom') {
      const spaceBelow = window.innerHeight - rect.bottom - 16;
      if (spaceBelow >= 240) {
        setPopoverPos({
          left: Math.round(left),
          top: Math.round(rect.bottom + 8),
          bottom: null,
          maxHeight: Math.min(500, Math.round(spaceBelow)),
          width,
        });
        return;
      }
    }

    const bottom = Math.max(12, window.innerHeight - rect.top + 10);
    setPopoverPos({
      left: Math.round(left),
      bottom: Math.round(bottom),
      top: null,
      maxHeight: null,
      width,
    });
  }, [placement]);

  const activeConn = useMemo(
    () => connections.find((c) => c.id === activeConnectionId) || connections[0] || null,
    [connections, activeConnectionId],
  );

  const activeModelObj = useMemo(() => {
    if (!activeConn) return null;
    return (activeConn.models || []).find((m) => m.id === activeModelId) || null;
  }, [activeConn, activeModelId]);

  useEffect(() => {
    if (!openPane) {
      setModelQuery('');
      setFamilyFilter('all');
      setConfirmDeleteConnId(null);
      setReplacingKeyId(null);
      setReplaceKeyDraft('');
      setNewBackupKeyDraft('');
      setAddingCustomModel(false);
      setCustomModelDraft('');
      setAddingFamily(false);
      setNewFamilyDraft('');
      setNewRoutePathDraft('');
      setNewRouteLabelDraft('');
      setFeedback(null);
      return undefined;
    }

    updatePosition();

    const onPointerDown = (e) => {
      if (isMobile) return;
      const t = e.target;
      if (wrapRef.current?.contains(t)) return;
      if (sheetRef.current?.contains(t)) return;
      setOpenPane(null);
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpenPane(null);
      }
    };
    window.addEventListener('resize', updatePosition);
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);

    if (openPane === 'model' && window.innerWidth > 640) {
      requestAnimationFrame(() => searchRef.current?.focus());
    }
    return () => {
      window.removeEventListener('resize', updatePosition);
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [openPane, updatePosition, isMobile, setOpenPane]);

  useEffect(() => {
    if (!activeConn?.id) return;
    if (openPane === 'provider' && onPingConnections) {
      Promise.resolve(onPingConnections()).catch(() => null);
    } else if (openPane === 'model' && onFetchTelemetry) {
      Promise.resolve(onFetchTelemetry(activeConn.id)).catch(() => null);
    }
  }, [openPane, activeConn?.id, onPingConnections, onFetchTelemetry]);


  const isRpProxyConn = useMemo(() => {
    if (!activeConn || activeConn.type === 'official_api') return false;
    if (activeConn.endpointMode === 'rp_proxy' || activeConn.type === 'rp_proxy') return true;
    if (Array.isArray(activeConn.discoveredRoutes) && activeConn.discoveredRoutes.length > 0) {
      return true;
    }
    if (Array.isArray(activeConn.customRoutes) && activeConn.customRoutes.length > 0) {
      return true;
    }
    return (activeConn.models || []).some((m) => Boolean(m?.routeId));
  }, [activeConn]);

  const availableRoutes = useMemo(() => {
    if (!isRpProxyConn || !activeConn) return [];
    const routesMetaMap = new Map();
    for (const r of activeConn.routes || []) {
      if (r?.id) routesMetaMap.set(String(r.id).toLowerCase(), r);
    }
    const localExtra = localRoutesByConn[activeConn.id] || [];
    for (const lr of localExtra) {
      if (lr?.id) routesMetaMap.set(String(lr.id).toLowerCase(), lr);
    }

    const customIdsSet = new Set([
      ...(activeConn.customRoutes || []).map((r) => String(r?.id || '').toLowerCase()),
      ...localExtra.map((r) => String(r?.id || '').toLowerCase()),
    ]);

    const countsByRoute = new Map();
    for (const m of activeConn.models || []) {
      const rId = String(m?.routeId || '').trim().toLowerCase();
      if (!rId) continue;
      countsByRoute.set(rId, (countsByRoute.get(rId) || 0) + 1);
    }

    const orderedIds = [];
    const seen = new Set();
    const pushId = (rawId) => {
      const id = String(rawId || '').trim().toLowerCase();
      if (!id || seen.has(id)) return;
      seen.add(id);
      orderedIds.push(id);
    };

    for (const r of activeConn.routes || []) {
      const id = String(r?.id || '').toLowerCase();
      if (!id) continue;
      if (
        countsByRoute.has(id) ||
        customIdsSet.has(id) ||
        (activeConn.discoveredRoutes || []).includes(id)
      ) {
        pushId(id);
      }
    }
    for (const rId of countsByRoute.keys()) pushId(rId);
    for (const cId of customIdsSet) pushId(cId);

    return orderedIds
      .filter((id) => countsByRoute.get(id) > 0 || customIdsSet.has(id))
      .map((id) => {
        const meta = routesMetaMap.get(id);
        const isCustom = Boolean(meta?.isCustom || customIdsSet.has(id));
        const label =
          (isCustom && meta?.label) ||
          KNOWN_ROUTE_LABELS[id] ||
          meta?.label ||
          formatPickerRouteLabel(id);
        return {
          id,
          chipKey: `route:${id}`,
          label,
          suffix: meta?.suffix || `/proxy/${id}`,
          count: countsByRoute.get(id) || 0,
          isCustom,
        };
      });
  }, [isRpProxyConn, activeConn, localRoutesByConn]);

  const routeLabelById = useMemo(() => {
    const map = new Map();
    for (const r of availableRoutes) {
      map.set(r.id, r.label);
    }
    return map;
  }, [availableRoutes]);

  const activeSelectedRoute = useMemo(() => {
    if (!familyFilter.startsWith('route:')) return null;
    const targetId = familyFilter.slice('route:'.length);
    return availableRoutes.find((r) => r.id === targetId) || {
      id: targetId,
      chipKey: familyFilter,
      label: formatPickerRouteLabel(targetId),
      suffix: `/proxy/${targetId}`,
      count: 0,
      isCustom: false,
    };
  }, [familyFilter, availableRoutes]);

  const mergedCustomFamilies = useMemo(
    () => (onAddCustomFamily ? customFamilies : [...customFamilies, ...localFamilies]),
    [customFamilies, localFamilies, onAddCustomFamily],
  );

  const availableFamilies = useMemo(() => {
    const set = new Set();
    for (const m of activeConn?.models || []) {
      if (m.family && FAMILY_LABELS[m.family]) {
        set.add(m.family);
      }
    }
    return Object.keys(FAMILY_LABELS).filter((f) => set.has(f));
  }, [activeConn]);

  const { starredActiveModels, regularActiveModels, otherProviderMatches } = useMemo(() => {
    const q = modelQuery.trim().toLowerCase();
    const activeRouteFilterId = familyFilter.startsWith('route:')
      ? familyFilter.slice('route:'.length)
      : '';
    const activeCustomFam =
      !activeRouteFilterId && mergedCustomFamilies.find((cf) => cf.id === familyFilter)
        ? mergedCustomFamilies.find((cf) => cf.id === familyFilter)
        : null;

    const matchesModel = (m) => {
      if (familyFilter === 'starred' && !m.starred) return false;
      if (activeRouteFilterId) {
        if (String(m.routeId || '').toLowerCase() !== activeRouteFilterId) return false;
      } else if (activeCustomFam) {
        const needle = String(activeCustomFam.match || activeCustomFam.label || '').toLowerCase();
        const hay = `${m.id || ''} ${m.name || ''} ${m.routeId || ''}`.toLowerCase();
        if (needle && !hay.includes(needle)) return false;
      } else if (familyFilter !== 'all' && familyFilter !== 'starred' && m.family !== familyFilter) {
        return false;
      }
      if (!q) return true;
      const routeLbl = m.routeId
        ? (routeLabelById.get(String(m.routeId).toLowerCase()) || formatPickerRouteLabel(m.routeId)).toLowerCase()
        : '';
      return (
        String(m.name || '').toLowerCase().includes(q) ||
        String(m.id || '').toLowerCase().includes(q) ||
        String(m.routeId || '').toLowerCase().includes(q) ||
        (routeLbl && routeLbl.includes(q))
      );
    };

    const currentList = (activeConn?.models || []).filter(matchesModel);
    const starred = currentList.filter((m) => m.starred);
    const regular = currentList.filter((m) => !m.starred);

    const others = [];
    if (q || familyFilter === 'starred' || activeCustomFam) {
      for (const conn of connections) {
        if (conn.id === activeConn?.id) continue;
        const matched = (conn.models || []).filter(matchesModel);
        if (matched.length > 0) {
          others.push({ conn, models: matched.slice(0, 15) });
        }
      }
    }

    return {
      starredActiveModels: starred,
      regularActiveModels: regular,
      otherProviderMatches: others,
    };
  }, [activeConn, connections, modelQuery, familyFilter, mergedCustomFamilies, routeLabelById]);

  const submitCustomRoute = async () => {
    const cleanRouteId = normalizePickerRouteId(newRoutePathDraft);
    if (!cleanRouteId || !activeConn || busyConnId === activeConn.id) return;
    const resolvedLabel =
      newRouteLabelDraft.trim() || formatPickerRouteLabel(cleanRouteId);

    await runConnAction(activeConn.id, async () => {
      if (onUpdateConnection) {
        const res = await onUpdateConnection(activeConn.id, {
          addCustomRoute: {
            path: cleanRouteId,
            label: resolvedLabel,
          },
        });
        setFeedback({
          type: 'ok',
          text:
            res?.fetchedCount !== undefined
              ? `Added ${resolvedLabel} (/proxy/${cleanRouteId}) · ${res.fetchedCount} models`
              : `Added ${resolvedLabel} (/proxy/${cleanRouteId})`,
        });
      } else {
        setLocalRoutesByConn((prev) => ({
          ...prev,
          [activeConn.id]: [
            ...(prev[activeConn.id] || []).filter((x) => x.id !== cleanRouteId),
            {
              id: cleanRouteId,
              label: resolvedLabel,
              suffix: `/proxy/${cleanRouteId}`,
              isCustom: true,
            },
          ],
        }));
      }
      setFamilyFilter(`route:${cleanRouteId}`);
      setNewRoutePathDraft('');
      setNewRouteLabelDraft('');
      setAddingFamily(false);
    });
  };

  const runConnAction = async (connId, fn) => {
    setBusyConnId(connId);
    setFeedback(null);
    try {
      await fn();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Action failed' });
    } finally {
      setBusyConnId(null);
    }
  };

  const hasDecisions = decisionConnections.length > 0;

  if (!activeConn && !showDecisionConnections && hideTrigger) return null;

  function openSettings(tab, id) {
    setOpenPane(null);
    if (id) onOpenAddConnection?.(tab, id);
    else if (tab) onOpenAddConnection?.(tab);
    else onOpenAddConnection?.();
  }

  const dotClass = getConnDotState(activeConn);
  const showStatusDot = dotClass !== 'is-ok';
  const isProxyOrOai =
    activeConn?.type === 'custom_endpoint' ||
    activeConn?.type === 'rp_proxy' ||
    activeConn?.type === 'oai_proxy';
  const maskedProviderLabel = activeConn
    ? showConnectionName && activeConn.name
      ? activeConn.name
      : isProxyOrOai
        ? 'Proxy'
        : 'API'
    : 'Provider';
  const canRevealProviderName = Boolean(
    activeConn && !showConnectionName && !isProxyOrOai && activeConn.name,
  );
  const realProviderLabel = canRevealProviderName ? activeConn.name : maskedProviderLabel;
  const displayModelLabel =
    activeModelObj?.name || activeModelName || activeModelId || 'Select Model';

  const popoverVars = {
    '--bb-cp-left': `${popoverPos.left}px`,
    '--bb-cp-width': `${popoverPos.width}px`,
    '--bb-sheet-close-from-y': `${paneCloseStartY}px`,
    ...(popoverPos.top !== null
      ? {
          '--bb-cp-top': `${popoverPos.top}px`,
          '--bb-cp-max-h': `${popoverPos.maxHeight || 480}px`,
        }
      : {
          '--bb-cp-bottom': `${popoverPos.bottom ?? 64}px`,
        }),
    ...(isMobile && !paneClosing && paneDragY !== 0
      ? { transform: `translate3d(0, ${Math.round(paneDragY)}px, 0)` }
      : null),
  };

  const overlayClassName = `bb-conn-picker__overlay ${paneClosing ? 'is-closing' : ''} ${
    paneDragging ? 'is-dragging' : ''
  }`.trim();
  const overlayStyle = isMobile
    ? {
        '--bb-scrim-close-from': paneScrimProgress.toFixed(3),
        ...(paneDragging
          ? { backgroundColor: `rgba(8, 8, 12, ${(0.56 * paneScrimProgress).toFixed(3)})` }
          : null),
      }
    : undefined;
  const popoverSheetClassName = [
    'bb-conn-picker__popover',
    popoverPos.top !== null ? 'is-bottom' : '',
    paneClosing ? 'is-closing' : '',
    paneDragging ? 'is-dragging' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={`bb-conn-picker ${fullWidth ? 'bb-conn-picker--full' : ''} ${className}`.trim()}
      ref={wrapRef}
      style={hideTrigger ? { display: 'none' } : undefined}
    >
      {!hideTrigger && !activeConn && (
        <Tooltip content={showDecisionConnections
          ? 'Manage connections'
          : 'Add an RP Proxy, OpenAI-Compatible endpoint, or API key'}>
          <button type="button" className="bb-conn-picker__empty-pill"
            aria-expanded={showDecisionConnections ? openPane === 'provider' : undefined}
            onClick={() => showDecisionConnections
              ? setOpenPane(openPane ? null : 'provider')
              : onOpenAddConnection?.()}>
            <Icon name={showDecisionConnections ? 'plug' : 'plus'} size={14} />
            <span>{showDecisionConnections ? 'Connections' : 'Connect Proxy / API'}</span>
          </button>
        </Tooltip>
      )}
      {!hideTrigger && activeConn && (
        <div className={`bb-conn-picker__capsule ${openPane ? 'is-open' : ''}`}>
          <button
            type="button"
            className={[
              'bb-conn-picker__seg',
              'bb-conn-picker__seg--provider',
              canRevealProviderName ? 'can-reveal-name' : '',
              openPane === 'provider' ? 'is-active' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            aria-label="Switch provider or manage keys"
            aria-expanded={openPane === 'provider'}
            onClick={() => setOpenPane((prev) => (prev === 'provider' ? null : 'provider'))}
          >
            {showStatusDot && <span className={`bb-conn-picker__dot ${dotClass}`} />}
            <span className="bb-conn-picker__seg-text bb-conn-picker__seg-text--masked">
              {maskedProviderLabel}
            </span>
            {canRevealProviderName && (
              <span className="bb-conn-picker__seg-text bb-conn-picker__seg-text--real">
                {realProviderLabel}
              </span>
            )}
            {activeConn?.deadKeysCount > 0 && (
              <Tooltip content={`${activeConn.deadKeysCount} dead key(s) in keychain`}>
                <span className="bb-conn-picker__dead-pill">
                  {activeConn.aliveKeysCount === 0 ? 'DEAD' : `!${activeConn.deadKeysCount}`}
                </span>
              </Tooltip>
            )}
          </button>

          <span className="bb-conn-picker__sep" aria-hidden="true">
            |
          </span>

          <Tooltip content="Switch model or pin favorites" disabled={openPane === 'model'}>
            <button
              type="button"
              className={`bb-conn-picker__seg bb-conn-picker__seg--model ${
                openPane === 'model' ? 'is-active' : ''
              }`}
              aria-expanded={openPane === 'model'}
              onClick={() => setOpenPane((prev) => (prev === 'model' ? null : 'model'))}
            >
              <span className="bb-conn-picker__seg-text">{displayModelLabel}</span>
            </button>
          </Tooltip>
        </div>
      )}

      {activeRenderedPane === 'provider' &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className={overlayClassName}
            style={overlayStyle}
            onClick={(e) => {
              if (e.target === e.currentTarget) setOpenPane(null);
            }}
          >
            <div
              ref={sheetRef}
              className={popoverSheetClassName}
              role="dialog"
              aria-label="Connections & Keychains"
              style={popoverVars}
              {...paneTouchHandlers}
            >
              <div className="bb-conn-picker__header" {...paneDragZoneHandlers}>
                <div className="bb-conn-picker__grabber" aria-hidden="true" />
                <div className="bb-conn-picker__header-title-row">
                  <div className="bb-conn-picker__title-group">
                    <Icon name="plug" size={16} />
                    <span className="bb-conn-picker__header-title">Connections</span>
                    {!hasDecisions && (
                      <Badge size="sm" className="bb-conn-picker__count">
                        {connections.length}
                      </Badge>
                    )}
                  </div>

                  <div className="bb-conn-picker__header-actions">
                    {(isMobile || hideTrigger) && activeConn && (
                      <Button
                        variant="b1"
                        size="sm"
                        emphasis="tonal"
                        icon={<Icon name="sparkles" size={13} />}
                        className="bb-conn-picker__hdr-btn"
                        title="Switch to models list"
                        onClick={() => setOpenPane('model')}
                      >
                        Models
                      </Button>
                    )}
                    <Button
                      variant="b1"
                      size="sm"
                      emphasis="filled"
                      icon={<Icon name="plus" size={14} />}
                      className="bb-conn-picker__hdr-btn"
                      onClick={() => openSettings()}
                    >
                      Add
                    </Button>
                  </div>
                </div>
                {feedback && (
                  <div
                    role={feedback.type === 'error' ? 'alert' : 'status'}
                    className={`bb-conn-picker__feedback ${
                      feedback.type === 'error' ? 'is-error' : ''
                    }`}
                  >
                    {feedback.text}
                  </div>
                )}
              </div>

              <OverlayScrollArea
                className="bb-conn-picker__scroll-wrap"
                viewportClassName="bb-conn-picker__scroll"
                variant="compact"
              >
                {showDecisionConnections && (
                  <>
                    <div className="bb-conn-picker__sec-label">
                      Decision connections
                      <Button size="sm" icon="plus"
                        onClick={() => openSettings('decisions')}>
                        Add
                      </Button>
                    </div>
                    {decisionConnections.map((conn) => (
                      <div key={conn.id} className={`bb-conn-picker__prov-card ${
                        conn.id === activeDecisionConnectionId ? 'is-selected' : ''
                      }`}>
                        <div className="bb-conn-picker__prov-row">
                          <button type="button" className="bb-conn-picker__prov-main"
                            aria-pressed={conn.id === activeDecisionConnectionId}
                            disabled={Boolean(busyConnId)}
                            onClick={() => runConnAction(conn.id, () =>
                              onSelectDecisionConnection(conn.id))}>
                            <span className="bb-conn-picker__prov-icon">
                              <Icon name="globe" size={18} />
                            </span>
                            <span className="bb-conn-picker__prov-info">
                              <span className="bb-conn-picker__prov-title">
                                {conn.name}
                              </span>
                              <span className="bb-conn-picker__prov-sub">
                                {decisionProviders[conn.provider]?.label || conn.provider}
                                {' · '}{conn.defaultModel || 'No model selected'}
                              </span>
                            </span>
                          </button>
                          <button type="button"
                            className="bb-conn-picker__action-btn"
                            aria-label={`Edit ${conn.name}`}
                            disabled={Boolean(busyConnId)}
                            onClick={() => openSettings('decisions', conn.id)}>
                            <Icon name="sliders" size={15} />
                          </button>
                        </div>
                      </div>
                    ))}
                    <div className="bb-conn-picker__divider" />
                    <div className="bb-conn-picker__sec-label">
                      Chat providers
                      <Badge size="sm" className="bb-conn-picker__count">
                        {connections.length}
                      </Badge>
                    </div>
                    {!activeConn && (
                      <Button size="sm" icon="plus" onClick={() => openSettings()}>
                        Connect Proxy / API
                      </Button>
                    )}
                  </>
                )}
                {connections.map((conn) => {
                  const isSelected = conn.id === activeConn?.id;
                  const isKeysOpen = expandedKeysConnId === conn.id;
                  const isConfirmDelete = confirmDeleteConnId === conn.id;
                  const isBusy = busyConnId === conn.id;
                  const connDot = getConnDotState(conn);

                  return (
                    <div
                      key={conn.id}
                      className={`bb-conn-picker__prov-card ${isSelected ? 'is-selected' : ''} ${
                        isKeysOpen ? 'is-expanded' : ''
                      }`}
                    >
                      <div className="bb-conn-picker__prov-row">
                        <button
                          type="button"
                          className="bb-conn-picker__prov-main"
                          onClick={() => {
                            onSelectConnection?.(conn.id, null);
                            setOpenPane(null);
                          }}
                        >
                          <span className="bb-conn-picker__prov-icon">
                            <Icon
                              name={conn.type === 'official_api' ? 'sparkles' : 'globe'}
                              size={18}
                            />
                            <span className={`bb-conn-picker__prov-dot ${connDot}`} />
                          </span>

                          <span className="bb-conn-picker__prov-info">
                            <span className="bb-conn-picker__prov-title">
                              <span className="bb-conn-picker__seg-text">{conn.name}</span>
                              {conn.deadKeysCount > 0 && (
                                <span className="bb-conn-picker__dead-pill">
                                  {conn.aliveKeysCount === 0
                                    ? 'DEAD'
                                    : `${conn.deadKeysCount} DEAD`}
                                </span>
                              )}
                            </span>
                            <span className="bb-conn-picker__prov-sub">
                              <span>{formatConnTypeLabel(conn.type)}</span>
                              {conn.health?.state === 'online' ? (
                                <span className="bb-conn-picker__health-online">
                                  &bull; Online
                                  {conn.health.latencyMs ? ` ${conn.health.latencyMs}ms` : ''}
                                </span>
                              ) : conn.health?.state === 'offline' ? (
                                <span className="bb-conn-picker__health-offline">
                                  &bull; Offline
                                </span>
                              ) : !isSelected && conn.sameModelMatchId ? (
                                <span className="bb-conn-picker__same-model-tag">
                                  &bull; Same model
                                </span>
                              ) : (
                                <span>&bull; {(conn.models || []).length} models</span>
                              )}
                            </span>
                          </span>
                        </button>


                        <div className="bb-conn-picker__prov-actions">
                          {conn.hasKey && (
                            <Tooltip content="Copy active API / Proxy key">
                              <button
                                type="button"
                                className="bb-conn-picker__action-btn"
                                onClick={() => handleCopyKey(conn.id, '')}
                              >
                                <Icon
                                  name={copiedToken === `activekey:${conn.id}` ? 'check' : 'copy'}
                                  size={15}
                                />
                              </button>
                            </Tooltip>
                          )}
                          <Tooltip content="Keys & connection options">
                            <button
                              type="button"
                              className={`bb-conn-picker__action-btn ${isKeysOpen ? 'is-active' : ''}`}
                              onClick={() => {
                                setExpandedKeysConnId(isKeysOpen ? null : conn.id);
                                setConfirmDeleteConnId(null);
                                setReplacingKeyId(null);
                                setReplaceKeyDraft('');
                              }}
                            >
                              <Icon name="sliders" size={15} />
                            </button>
                          </Tooltip>
                        </div>
                      </div>

                      {isKeysOpen && (
                        <div className="bb-conn-picker__keychain">
                          <div className="bb-conn-picker__keychain-tools">
                            {conn.baseUrl && conn.type !== 'official_api' && (
                              <Tooltip content={conn.baseUrl} mono>
                                <button
                                  type="button"
                                  className="bb-conn-picker__tool-pill"
                                  onClick={() => handleCopyUrl(conn)}
                                >
                                  <Icon
                                    name={copiedToken === `url:${conn.id}` ? 'check' : 'link'}
                                    size={13}
                                  />
                                  <span>{copiedToken === `url:${conn.id}` ? 'Copied' : 'Copy URL'}</span>
                                </button>
                              </Tooltip>
                            )}
                            <button
                              type="button"
                              className="bb-conn-picker__tool-pill"
                              disabled={isBusy}
                              onClick={() =>
                                runConnAction(conn.id, async () => {
                                  const res = await onFetchConnectionModels?.(conn.id);
                                  if (res?.fetchedCount !== undefined) {
                                    setFeedback({
                                      type: 'ok',
                                      text: `Loaded ${res.fetchedCount} models from ${conn.name}`,
                                    });
                                  }
                                })
                              }
                            >
                              <Icon name="refresh" size={13} />
                              <span>Sync Models</span>
                            </button>

                            {isConfirmDelete ? (
                              <>
                                <button
                                  type="button"
                                  className="bb-conn-picker__tool-pill is-danger"
                                  disabled={isBusy}
                                  onClick={() =>
                                    runConnAction(conn.id, async () => {
                                      await onDeleteConnection?.(conn.id);
                                      setConfirmDeleteConnId(null);
                                    })
                                  }
                                >
                                  <span>Confirm Delete</span>
                                </button>
                                <button
                                  type="button"
                                  className="bb-conn-picker__tool-pill"
                                  onClick={() => setConfirmDeleteConnId(null)}
                                >
                                  <span>Cancel</span>
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                className="bb-conn-picker__tool-pill is-danger"
                                onClick={() => setConfirmDeleteConnId(conn.id)}
                              >
                                <Icon name="trash" size={13} />
                                <span>Delete</span>
                              </button>
                            )}
                          </div>

                      {(conn.keys || []).map((k) => {
                        const isDead = k.status === 'dead';
                        const isReplacing = replacingKeyId === k.id;
                        return (
                          <div
                            key={k.id}
                            className={`bb-conn-picker__key-item ${
                              k.isPreferred && !isDead ? 'is-preferred' : ''
                            } ${isDead ? 'is-dead' : ''}`}
                          >
                            <div className="bb-conn-picker__key-top">
                              <Tooltip
                                content={
                                  isDead
                                    ? 'Click to retry / unmark dead key'
                                    : 'Set as preferred key'
                                }
                              >
                                <button
                                  type="button"
                                  className="bb-conn-picker__key-pick"
                                  onClick={() =>
                                    runConnAction(conn.id, () =>
                                      onUpdateConnection?.(conn.id, {
                                        selectKeyId: k.id,
                                        reviveKey: true,
                                      }),
                                    )
                                  }
                                >
                                  {k.isPreferred && !isDead && <Icon name="check" size={12} />}
                                  <span style={{ fontWeight: 600 }}>{k.label}</span>
                                  <span className="bb-conn-picker__key-masked">{k.masked}</span>
                                  {isDead && <span className="bb-conn-picker__dead-pill">DEAD</span>}
                                  {k.status === 'cooldown' && (
                                    <span className="bb-conn-picker__badge">429</span>
                                  )}
                                </button>
                              </Tooltip>

                              <div className="bb-conn-picker__prov-actions">
                                <Tooltip content="Copy this key to clipboard">
                                  <button
                                    type="button"
                                    className="bb-conn-picker__icon-btn"
                                    onClick={() => handleCopyKey(conn.id, k.id)}
                                  >
                                    <Icon
                                      name={copiedToken === `key:${k.id}` ? 'check' : 'copy'}
                                      size={11}
                                    />
                                  </button>
                                </Tooltip>
                                <Tooltip content="Replace key">
                                  <button
                                    type="button"
                                    className="bb-conn-picker__icon-btn"
                                    onClick={() => {
                                      setReplacingKeyId(isReplacing ? null : k.id);
                                      setReplaceKeyDraft('');
                                    }}
                                  >
                                    <Icon name="edit" size={11} />
                                  </button>
                                </Tooltip>
                                <Tooltip content="Remove key">
                                  <button
                                    type="button"
                                    className="bb-conn-picker__icon-btn is-danger"
                                    onClick={() =>
                                      runConnAction(conn.id, () =>
                                        onUpdateConnection?.(conn.id, { deleteKeyId: k.id }),
                                      )
                                    }
                                  >
                                    <Icon name="trash" size={11} />
                                  </button>
                                </Tooltip>
                              </div>
                            </div>

                            {isDead && k.statusReason && (
                              <div className="bb-conn-picker__key-reason">{k.statusReason}</div>
                            )}


                            {isReplacing && (
                              <div className="bb-conn-picker__inline-form">
                                <div style={{ flex: 1 }}>
                                  <Input
                                    type="password"
                                    placeholder="Paste replacement key..."
                                    value={replaceKeyDraft}
                                    onChange={(e) => setReplaceKeyDraft(e.target.value)}
                                  />
                                </div>
                                <Button
                                  variant="b1"
                                  size="sm"
                                  emphasis="filled"
                                  disabled={!replaceKeyDraft.trim() || isBusy}
                                  onClick={() =>
                                    runConnAction(conn.id, async () => {
                                      await onUpdateConnection?.(conn.id, {
                                        replaceKey: { keyId: k.id, apiKey: replaceKeyDraft.trim() },
                                      });
                                      setReplacingKeyId(null);
                                      setReplaceKeyDraft('');
                                    })
                                  }
                                >
                                  Save
                                </Button>
                              </div>
                            )}
                          </div>
                        );
                      })}

                      <div className="bb-conn-picker__inline-form">
                        <div style={{ flex: 1 }}>
                          <Input
                            type="password"
                            placeholder="Add backup key..."
                            value={newBackupKeyDraft}
                            onChange={(e) => setNewBackupKeyDraft(e.target.value)}
                          />
                        </div>
                        <Button
                          variant="b2"
                          size="sm"
                          icon="plus"
                          disabled={!newBackupKeyDraft.trim() || isBusy}
                          onClick={() =>
                            runConnAction(conn.id, async () => {
                              await onUpdateConnection?.(conn.id, {
                                addKeys: newBackupKeyDraft.trim(),
                                makePreferred:
                                  (conn.keys || []).length === 0 || conn.aliveKeysCount === 0,
                              });
                              setNewBackupKeyDraft('');
                            })
                          }
                        >
                          Add
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </OverlayScrollArea>
            </div>
          </div>,
          document.body,
        )}

      {activeRenderedPane === 'model' &&
        activeConn &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className={overlayClassName}
            style={overlayStyle}
            onClick={(e) => {
              if (e.target === e.currentTarget) setOpenPane(null);
            }}
          >
            <div
              ref={sheetRef}
              className={popoverSheetClassName}
              role="dialog"
              aria-label="Model Switcher"
              style={popoverVars}
              {...paneTouchHandlers}
            >
              <div className="bb-conn-picker__header" {...paneDragZoneHandlers}>
                <div className="bb-conn-picker__grabber" aria-hidden="true" />
                <div className="bb-conn-picker__header-title-row">
                  <div className="bb-conn-picker__title-group">
                    <Icon name="sparkles" size={16} />
                    <span className="bb-conn-picker__header-title">Models</span>
                    <Badge size="sm" className="bb-conn-picker__count">
                      {(activeConn.models || []).length}
                    </Badge>
                  </div>

                  <div className="bb-conn-picker__header-actions">
                    {(isMobile || hideTrigger) && (
                      <Button
                        variant="b1"
                        size="sm"
                        emphasis="tonal"
                        icon={<Icon name="plug" size={13} />}
                        className="bb-conn-picker__hdr-btn"
                        title="Switch provider or manage keys"
                        onClick={() => setOpenPane('provider')}
                      >
                        Provider
                      </Button>
                    )}
                    <Button
                      variant="b1"
                      size="sm"
                      emphasis="tonal"
                      icon={<Icon name="refresh" size={13} />}
                      className="bb-conn-picker__hdr-btn"
                      disabled={busyConnId === activeConn.id}
                      title={`Refresh models from ${activeConn.name}`}
                      onClick={() =>
                        runConnAction(activeConn.id, async () => {
                          const res = await onFetchConnectionModels?.(activeConn.id);
                          if (res?.fetchedCount !== undefined) {
                            setFeedback({
                              type: 'ok',
                              text: `Loaded ${res.fetchedCount} models`,
                            });
                          }
                        })
                      }
                    >
                      Sync
                    </Button>
                    <Button
                      variant="b1"
                      size="sm"
                      emphasis={addingCustomModel ? 'filled' : 'tonal'}
                      icon={<Icon name="plus" size={14} />}
                      className="bb-conn-picker__hdr-btn"
                      title="Add custom model ID"
                      onClick={() => setAddingCustomModel((v) => !v)}
                    >
                      ID
                    </Button>
                  </div>
                </div>

                {addingCustomModel && (
                  <div className="bb-conn-picker__inline-form">
                    <div style={{ flex: 1 }}>
                      <Input
                        placeholder={
                          activeSelectedRoute
                            ? `Model ID for ${activeSelectedRoute.label} (e.g. gemini-2.5-pro)`
                            : 'model-id or Name, model-id'
                        }
                        value={customModelDraft}
                        onChange={(e) => setCustomModelDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && customModelDraft.trim()) {
                            e.preventDefault();
                            runConnAction(activeConn.id, async () => {
                              await onUpdateConnection?.(activeConn.id, {
                                addCustomModel: customModelDraft.trim(),
                                ...(activeSelectedRoute
                                  ? { customModelRouteId: activeSelectedRoute.id }
                                  : {}),
                              });
                              setCustomModelDraft('');
                              setAddingCustomModel(false);
                              setOpenPane(null);
                            });
                          }
                        }}
                      />
                    </div>
                    <Button
                      variant="b1"
                      size="sm"
                      emphasis="filled"
                      disabled={!customModelDraft.trim() || busyConnId === activeConn.id}
                      onClick={() =>
                        runConnAction(activeConn.id, async () => {
                          await onUpdateConnection?.(activeConn.id, {
                            addCustomModel: customModelDraft.trim(),
                            ...(activeSelectedRoute
                              ? { customModelRouteId: activeSelectedRoute.id }
                              : {}),
                          });
                          setCustomModelDraft('');
                          setAddingCustomModel(false);
                          setOpenPane(null);
                        })
                      }
                    >
                      Add
                    </Button>
                  </div>
                )}
              </div>

              <div className="bb-conn-picker__controls">
                <SearchInput
                  className="bb-conn-picker__search-wrap"
                  inputRef={searchRef}
                  value={modelQuery}
                  onChange={setModelQuery}
                  placeholder={`Search models on ${activeConn.name}...`}
                />

                <ChipScrollStrip
                  trackClassName="bb-conn-picker__chips"
                  ariaLabel="Filter models by provider or family"
                >
                  <button
                    type="button"
                className={`bb-conn-picker__chip ${familyFilter === 'all' ? 'is-active' : ''}`}
                onClick={() => setFamilyFilter('all')}
              >
                All ({(activeConn.models || []).length})
              </button>
              <button
                type="button"
                className={`bb-conn-picker__chip ${familyFilter === 'starred' ? 'is-active' : ''}`}
                onClick={() => setFamilyFilter((f) => (f === 'starred' ? 'all' : 'starred'))}
              >
                <Icon name="starFilled" size={11} className="bb-conn-picker__star-icon" />
                <span>Pinned</span>
              </button>
              {isRpProxyConn ? (
                availableRoutes.map((rt) => {
                  const isAct = familyFilter === rt.chipKey;
                  return (
                    <Tooltip key={rt.chipKey} content={`${rt.suffix} (${rt.count})`} mono>
                      <button
                        type="button"
                        className={`bb-conn-picker__chip ${isAct ? 'is-active' : ''}`}
                        onClick={() =>
                          setFamilyFilter((f) => (f === rt.chipKey ? 'all' : rt.chipKey))
                        }
                      >
                        <span>{rt.label}</span>
                        {rt.isCustom && isAct && (
                          <Tooltip content={`Remove ${rt.label} endpoint`}>
                            <span
                              role="button"
                              tabIndex={0}
                              className="bb-conn-picker__chip-del"
                              onClick={(e) => {
                                e.stopPropagation();
                                setFamilyFilter('all');
                                if (onUpdateConnection) {
                                  runConnAction(activeConn.id, () =>
                                    onUpdateConnection(activeConn.id, {
                                      removeCustomRoute: rt.id,
                                    }),
                                  );
                                } else {
                                  setLocalRoutesByConn((prev) => ({
                                    ...prev,
                                    [activeConn.id]: (prev[activeConn.id] || []).filter(
                                      (x) => x.id !== rt.id,
                                    ),
                                  }));
                                }
                              }}
                            >
                              <Icon name="close" size={10} />
                            </span>
                          </Tooltip>
                        )}
                      </button>
                    </Tooltip>
                  );
                })
              ) : (
                <>
                  {availableFamilies.map((fam) => (
                    <button
                      key={fam}
                      type="button"
                      className={`bb-conn-picker__chip ${familyFilter === fam ? 'is-active' : ''}`}
                      onClick={() => setFamilyFilter((f) => (f === fam ? 'all' : fam))}
                    >
                      {FAMILY_LABELS[fam]}
                    </button>
                  ))}
                  {mergedCustomFamilies.map((cf) => {
                    const isAct = familyFilter === cf.id;
                    return (
                      <Tooltip key={cf.id} content={`Filter by "${cf.match}"`}>
                        <button
                          type="button"
                          className={`bb-conn-picker__chip ${isAct ? 'is-active' : ''}`}
                          onClick={() => setFamilyFilter((f) => (f === cf.id ? 'all' : cf.id))}
                        >
                          <span>{cf.label}</span>
                          {isAct && (
                            <Tooltip content={`Remove ${cf.label} filter`}>
                              <span
                                role="button"
                                tabIndex={0}
                                className="bb-conn-picker__chip-del"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setFamilyFilter('all');
                                  if (onDeleteCustomFamily) {
                                    onDeleteCustomFamily(cf.id);
                                  } else {
                                    setLocalFamilies((prev) =>
                                      prev.filter((x) => x.id !== cf.id),
                                    );
                                  }
                                }}
                              >
                                <Icon name="close" size={10} />
                              </span>
                            </Tooltip>
                          )}
                        </button>
                      </Tooltip>
                    );
                  })}
                </>
              )}
              <Tooltip
                content={
                  isRpProxyConn
                    ? 'Add custom proxy endpoint (e.g. gcp/gemini)'
                    : 'Add new company / model family chip'
                }
              >
                <button
                  type="button"
                  className={`bb-conn-picker__chip bb-conn-picker__chip--add ${
                    addingFamily ? 'is-active' : ''
                  }`}
                  onClick={() => setAddingFamily((v) => !v)}
                >
                  <Icon name="plus" size={11} />
                </button>
              </Tooltip>
                </ChipScrollStrip>

            {addingFamily &&
              (isRpProxyConn ? (
                <div className="bb-conn-picker__route-form">
                  <div className="bb-conn-picker__route-fields">
                    <Input
                      mono
                      size="sm"
                      placeholder="Endpoint (e.g. gcp/gemini)"
                      aria-label="Endpoint path"
                      value={newRoutePathDraft}
                      onChange={(e) => setNewRoutePathDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && normalizePickerRouteId(newRoutePathDraft)) {
                          e.preventDefault();
                          submitCustomRoute();
                        }
                      }}
                    />
                    <Input
                      size="sm"
                      placeholder={
                        normalizePickerRouteId(newRoutePathDraft)
                          ? `Display name (${formatPickerRouteLabel(newRoutePathDraft)})`
                          : 'Display name (e.g. GCP Gemini)'
                      }
                      aria-label="Endpoint display name"
                      value={newRouteLabelDraft}
                      onChange={(e) => setNewRouteLabelDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && normalizePickerRouteId(newRoutePathDraft)) {
                          e.preventDefault();
                          submitCustomRoute();
                        }
                      }}
                    />
                  </div>
                  <Button
                    variant="b1"
                    size="sm"
                    emphasis="filled"
                    disabled={
                      !normalizePickerRouteId(newRoutePathDraft) ||
                      busyConnId === activeConn.id
                    }
                    onClick={submitCustomRoute}
                  >
                    Add
                  </Button>
                </div>
              ) : (
              <div className="bb-conn-picker__inline-form">
                <div style={{ flex: 1 }}>
                  <Input
                    placeholder="New company (e.g. Cohere, Kimi, StepFun)..."
                    value={newFamilyDraft}
                    onChange={(e) => setNewFamilyDraft(e.target.value)}
                    onKeyDown={async (e) => {
                      if (e.key === 'Enter' && newFamilyDraft.trim()) {
                        e.preventDefault();
                        const label = newFamilyDraft.trim();
                        const id = `custom_${label.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
                        if (onAddCustomFamily) {
                          await onAddCustomFamily({ label, match: label.toLowerCase() });
                        } else {
                          setLocalFamilies((prev) => [
                            ...prev.filter((x) => x.id !== id),
                            { id, label, match: label.toLowerCase() },
                          ]);
                        }
                        setFamilyFilter(id);
                        setNewFamilyDraft('');
                        setAddingFamily(false);
                      }
                    }}
                  />
                </div>
                <Button
                  variant="b1"
                  size="sm"
                  emphasis="filled"
                  disabled={!newFamilyDraft.trim()}
                  onClick={async () => {
                    const label = newFamilyDraft.trim();
                    const id = `custom_${label.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
                    if (onAddCustomFamily) {
                      await onAddCustomFamily({ label, match: label.toLowerCase() });
                    } else {
                      setLocalFamilies((prev) => [
                        ...prev.filter((x) => x.id !== id),
                        { id, label, match: label.toLowerCase() },
                      ]);
                    }
                    setFamilyFilter(id);
                    setNewFamilyDraft('');
                    setAddingFamily(false);
                  }}
                >
                  Add
                </Button>
              </div>
              ))}

            {feedback && (
              <div
                className={`bb-conn-picker__feedback ${
                  feedback.type === 'error' ? 'is-error' : ''
                }`}
              >
                {feedback.text}
              </div>
            )}
          </div>


          <OverlayScrollArea
            className="bb-conn-picker__scroll-wrap"
            viewportClassName="bb-conn-picker__scroll"
            variant="compact"
          >
            {starredActiveModels.length === 0 &&
            regularActiveModels.length === 0 &&
            otherProviderMatches.length === 0 ? (
              <div
                className="bb-caption-text"
                style={{ padding: '16px 10px', textAlign: 'center' }}
              >
                {(activeConn.models || []).length === 0
                  ? 'No models loaded yet. Refresh or add a custom model ID above.'
                  : activeSelectedRoute && activeSelectedRoute.count === 0
                    ? `No models auto-listed on ${activeSelectedRoute.label} (${activeSelectedRoute.suffix}). Click "+ ID" above to add a model on this endpoint.`
                    : 'No models match your filter.'}
              </div>
            ) : (
              <>
                {starredActiveModels.length > 0 && (
                  <>
                    <div className="bb-conn-picker__sec-label">
                      <span>★ Pinned on {activeConn.name}</span>
                    </div>
                    {starredActiveModels.map((m) => {
                      const isSel = m.id === activeModelId;
                      const isDown = m.availability === 'down';
                      const ctx = formatContextBadge(m.lockedContextLength, m.maxContextLength);
                      const routeBadgeLabel =
                        isRpProxyConn && m.routeId && !activeSelectedRoute
                          ? routeLabelById.get(String(m.routeId).toLowerCase()) ||
                            formatPickerRouteLabel(m.routeId)
                          : '';
                      return (
                        <div
                          key={`star:${m.id}`}
                          className={`bb-conn-picker__model-row ${isSel ? 'is-selected' : ''} ${
                            isDown ? 'is-down' : ''
                          }`}
                        >
                          <Tooltip content={m.id} mono>
                            <button
                              type="button"
                              className="bb-conn-picker__model-btn"
                              onClick={() => {
                                onSelectConnection?.(activeConn.id, m.id);
                                setOpenPane(null);
                              }}
                            >
                              {m.availability === 'down' && (
                                <Tooltip content="0 active keys in proxy pool">
                                  <span className="bb-conn-picker__dot is-dead" />
                                </Tooltip>
                              )}
                              {m.availability === 'up' && (
                                <Tooltip
                                  content={
                                    typeof m.poolActiveKeys === 'number'
                                      ? `${m.poolActiveKeys} active keys in proxy pool`
                                      : 'Active on proxy'
                                  }
                                >
                                  <span className="bb-conn-picker__dot is-ok" />
                                </Tooltip>
                              )}
                              {isSel && <Icon name="check" size={13} />}
                              <span className="bb-conn-picker__model-name">{m.name || m.id}</span>
                            </button>
                          </Tooltip>

                          <div className="bb-conn-picker__model-meta">
                            {isDown && (
                              <Tooltip content="0 active keys on proxy">
                                <span className="bb-conn-picker__dead-pill">
                                  0 keys
                                </span>
                              </Tooltip>
                            )}
                            {routeBadgeLabel && (
                              <Badge
                                size="xs"
                                className="bb-conn-picker__badge bb-conn-picker__route-badge"
                                title={`Endpoint: /proxy/${m.routeId}`}
                              >
                                {routeBadgeLabel}
                              </Badge>
                            )}
                            {ctx && (
                              <Badge
                                size="xs"
                                mono
                                className="bb-conn-picker__badge"
                                title="Proxy locked / max context"
                              >
                                {ctx}
                              </Badge>
                            )}
                            {m.isManual && (
                              <Tooltip content="Remove custom model">
                                <button
                                  type="button"
                                  className="bb-conn-picker__action-btn is-danger"
                                  onClick={() =>
                                    runConnAction(activeConn.id, () =>
                                      onUpdateConnection?.(activeConn.id, { removeCustomModel: m.id }),
                                    )
                                  }
                                >
                                  <Icon name="trash" size={14} />
                                </button>
                              </Tooltip>
                            )}
                            <Tooltip content="Unpin from favorites">
                              <button
                                type="button"
                                className="bb-conn-picker__star-btn is-starred"
                                onClick={() =>
                                  onUpdateConnection?.(activeConn.id, { toggleStarModel: m.id })
                                }
                              >
                                <Icon name="starFilled" size={16} />
                              </button>
                            </Tooltip>
                          </div>
                        </div>
                      );
                    })}
                  </>
                )}

                {starredActiveModels.length > 0 && regularActiveModels.length > 0 && (
                  <div className="bb-conn-picker__divider" />
                )}


                {regularActiveModels.map((m) => {
                  const isSel = m.id === activeModelId;
                  const isDown = m.availability === 'down';
                  const ctx = formatContextBadge(m.lockedContextLength, m.maxContextLength);
                  const routeBadgeLabel =
                    isRpProxyConn && m.routeId && !activeSelectedRoute
                      ? routeLabelById.get(String(m.routeId).toLowerCase()) ||
                        formatPickerRouteLabel(m.routeId)
                      : '';
                  return (
                    <div
                      key={m.id}
                      className={`bb-conn-picker__model-row ${isSel ? 'is-selected' : ''} ${
                        isDown ? 'is-down' : ''
                      }`}
                    >
                      <Tooltip content={m.id} mono>
                        <button
                          type="button"
                          className="bb-conn-picker__model-btn"
                          onClick={() => {
                            onSelectConnection?.(activeConn.id, m.id);
                            setOpenPane(null);
                          }}
                        >
                          {m.availability === 'down' && (
                            <Tooltip content="0 active keys in proxy pool">
                              <span className="bb-conn-picker__dot is-dead" />
                            </Tooltip>
                          )}
                          {m.availability === 'up' && (
                            <Tooltip
                              content={
                                typeof m.poolActiveKeys === 'number'
                                  ? `${m.poolActiveKeys} active keys in proxy pool`
                                  : 'Active on proxy'
                              }
                            >
                              <span className="bb-conn-picker__dot is-ok" />
                            </Tooltip>
                          )}
                          {isSel && <Icon name="check" size={13} />}
                          <span className="bb-conn-picker__model-name">{m.name || m.id}</span>
                        </button>
                      </Tooltip>

                      <div className="bb-conn-picker__model-meta">
                        {isDown && (
                          <Tooltip content="0 active keys on proxy">
                            <span className="bb-conn-picker__dead-pill">
                              0 keys
                            </span>
                          </Tooltip>
                        )}
                        {routeBadgeLabel && (
                          <Badge
                            size="xs"
                            className="bb-conn-picker__badge bb-conn-picker__route-badge"
                            title={`Endpoint: /proxy/${m.routeId}`}
                          >
                            {routeBadgeLabel}
                          </Badge>
                        )}
                        {ctx && (
                          <Badge
                            size="xs"
                            mono
                            className="bb-conn-picker__badge"
                            title="Proxy locked / max context"
                          >
                            {ctx}
                          </Badge>
                        )}
                        {m.isManual && (
                          <Tooltip content="Remove custom model">
                            <button
                              type="button"
                              className="bb-conn-picker__action-btn is-danger"
                              onClick={() =>
                                runConnAction(activeConn.id, () =>
                                  onUpdateConnection?.(activeConn.id, { removeCustomModel: m.id }),
                                )
                              }
                            >
                              <Icon name="trash" size={14} />
                            </button>
                          </Tooltip>
                        )}
                        <Tooltip content="Pin to favorites">
                          <button
                            type="button"
                            className="bb-conn-picker__star-btn"
                            onClick={() =>
                              onUpdateConnection?.(activeConn.id, { toggleStarModel: m.id })
                            }
                          >
                            <Icon name="starOutline" size={16} />
                          </button>
                        </Tooltip>
                      </div>
                    </div>
                  );
                })}

                {otherProviderMatches.map(({ conn, models }) => (
                  <React.Fragment key={`other:${conn.id}`}>
                    <div className="bb-conn-picker__divider" />
                    <div className="bb-conn-picker__sec-label">
                      <span>On {conn.name}</span>
                      <span>Switch provider + model</span>
                    </div>
                    {models.map((m) => (
                      <div key={`${conn.id}:${m.id}`} className="bb-conn-picker__model-row">
                        <Tooltip content={`${conn.name} — ${m.id}`} mono>
                          <button
                            type="button"
                            className="bb-conn-picker__model-btn"
                            onClick={() => {
                              onSelectConnection?.(conn.id, m.id);
                              setOpenPane(null);
                            }}
                          >
                            <span className="bb-conn-picker__model-name">{m.name || m.id}</span>
                          </button>
                        </Tooltip>
                        <div className="bb-conn-picker__model-meta">
                          {m.starred && (
                            <Icon
                              name="starFilled"
                              size={12}
                              className="bb-conn-picker__star-icon"
                            />
                          )}
                        </div>
                      </div>
                    ))}
                  </React.Fragment>
                ))}
              </>
            )}
          </OverlayScrollArea>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

