import React, { useState, useRef, useEffect, useLayoutEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useViewport } from '@core/hooks/useViewport.js';
import { decisionModelLabel, decisionProviders } from '@core/chats/decisionContract.js';
import { useMobileBackIntercept } from '@core/hooks/backNavigationStack.js';
import { Icon } from '@ui/atoms/Icon/Icon.jsx';
import { ModelIcon } from '@ui/atoms/ModelIcon/ModelIcon.jsx';
import { Divider } from '@ui/atoms/Divider/Divider.jsx';
import { Badge } from '@ui/atoms/Badge/Badge.jsx';
import { Button } from '@ui/atoms/Button/Button.jsx';
import { Tooltip, HelpTooltip } from '@ui/atoms/Tooltip/Tooltip.jsx';
import { Input, SearchInput } from '@ui/atoms/Input/Input.jsx';
import { OverlayScrollArea } from '@ui/atoms/OverlayScrollArea/OverlayScrollArea.jsx';
import { BookmarkRibbons } from '@ui/molecules/BookmarkRibbons/BookmarkRibbons.jsx';
import { IconToggleButton } from '@ui/molecules/IconToggleGroup/IconToggleGroup.jsx';
import { KebabMenu } from '@ui/molecules/KebabMenu/KebabMenu.jsx';
import { ModelGroupAssign } from '@ui/molecules/ModelGroupAssign/ModelGroupAssign.jsx';
import { ModelGroupFolder } from '@ui/molecules/ModelGroupFolder/ModelGroupFolder.jsx';
import { VirtualTree } from '@ui/molecules/VirtualTree/VirtualTree.jsx';
import { Modal } from '@ui/organisms/Modal/Modal.jsx';
import { useBottomSheetDrag } from '@ui/organisms/BottomSheet/useBottomSheetDrag.js';
import { formatContextBadge, normalizePickerRouteId, formatPickerRouteLabel, formatConnTypeLabel, getConnDotState, KNOWN_ROUTE_LABELS, buildConnectionModelSections } from '@core/api-hub/connectionPickerModel.js';
import './ConnectionModelPicker.css';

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

/**
 * One model row in the Models list.
 *
 * Starred rows, regular rows and rows nested inside a Model Group render identical
 * markup apart from the trailing actions, so the row lives here once instead of being copied per
 * list. `isGroupMember` only adds the nested-row styling.
 */
function ModelRow({
  model,
  isSelected,
  isGroupMember = false,
  routeBadgeLabel = '',
  onSelect,
  onRemoveCustom,
  onToggleStar,
  onAssignToGroup,
}) {
  const isDown = model.availability === 'down';
  const ctx = formatContextBadge(model.lockedContextLength, model.maxContextLength);

  return (
    <div
      className={[
        'bb-conn-picker__model-row',
        isGroupMember ? 'bb-conn-picker__model-row--in-group' : '',
        isSelected ? 'is-selected' : '',
        isDown ? 'is-down' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <Tooltip content={model.id} mono>
        <button type="button" className="bb-conn-picker__model-btn" onClick={onSelect}>
          <ModelIcon model={model.id} color size={18} />
          {isDown && (
            <Tooltip content="0 active keys in proxy pool">
              <span className="bb-conn-picker__dot is-dead" />
            </Tooltip>
          )}
          {model.availability === 'up' && (
            <Tooltip
              content={
                typeof model.poolActiveKeys === 'number'
                  ? `${model.poolActiveKeys} active keys in proxy pool`
                  : 'Active on proxy'
              }
            >
              <span className="bb-conn-picker__dot is-ok" />
            </Tooltip>
          )}
          <span className="bb-conn-picker__model-name">{model.name || model.id}</span>
        </button>
      </Tooltip>

      <div className="bb-conn-picker__model-meta">
        {isDown && (
          <Tooltip content="0 active keys on proxy">
            <span className="bb-conn-picker__dead-pill">0 keys</span>
          </Tooltip>
        )}
        {routeBadgeLabel && (
          <Badge
            size="xs"
            className="bb-conn-picker__badge bb-conn-picker__route-badge"
            title={`Endpoint: /proxy/${model.routeId}`}
          >
            {routeBadgeLabel}
          </Badge>
        )}
        {ctx && (
          <Badge counter
            size="xs"
            mono
            className="bb-conn-picker__badge"
            title="Proxy locked / max context"
          >
            {ctx}
          </Badge>
        )}
        {model.isManual && (
          <Tooltip content="Remove custom model">
            <button
              type="button"
              className="bb-conn-picker__action-btn is-danger"
              onClick={onRemoveCustom}
            >
              <Icon name="trash" size={16} />
            </button>
          </Tooltip>
        )}
        <Tooltip content={model.starred ? 'Unstar model' : 'Star model'}>
          <button
            type="button"
            className={`bb-conn-picker__star-btn ${model.starred ? 'is-starred' : ''}`}
            onClick={onToggleStar}
          >
            <Icon name={model.starred ? 'starFilled' : 'starOutline'} size={16} />
          </button>
        </Tooltip>
        {onAssignToGroup && (
        <Tooltip content="Send into a group — same model on other routes, retried until one responds">
          <button type="button" className="bb-conn-picker__group-btn" onClick={onAssignToGroup}>
            <Icon name="layers" size={16} />
          </button>
        </Tooltip>
        )}
      </div>
    </div>
  );
}

export function ConnectionModelPicker({
  connections = [],
  decisionConnections = [],
  activeDecisionConnectionId = '',
  showDecisionConnections = false,
  onSelectDecisionConnection,
  customFamilies = [],
  activeConnectionId = '',
  allowConnectionFallback = true,
  activeModelId = '',
  activeModelGroupId = '',
  activeModelName = '',
  placement = 'top',
  fullWidth = false,
  showConnectionName = false,
  openPane: controlledOpenPane,
  onOpenPaneChange,
  hideTrigger = false,
  onSelectConnection,
  onUpdateConnection,
  autoSwitchKeys = true,
  modelFailover = null,
  onUpdateSettings,
  onFetchConnectionModels,
  onDeleteConnection,
  onRevealConnectionKey,
  onPingConnections,
  onFetchTelemetry,
  onAddCustomFamily,
  onDeleteCustomFamily,
  onCreateModelGroup,
  onUpdateModelGroup,
  onDeleteModelGroup,
  onSelectModelGroup,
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
  const [filtersByConnection, setFiltersByConnection] = useState({});
  const modelScrollPositions = useRef(new Map());
  const modelScrollRef = useRef(null);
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
  const [editBaseUrlDraft, setEditBaseUrlDraft] = useState('');
  const [editThinkOpenDraft, setEditThinkOpenDraft] = useState('');
  const [editThinkCloseDraft, setEditThinkCloseDraft] = useState('');
  const [confirmDeleteConnId, setConfirmDeleteConnId] = useState(null);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState(null);
  const [connectionMenuOpen, setConnectionMenuOpen] = useState(false);
  const nestedOverlayOpenRef = useRef(false);
  nestedOverlayOpenRef.current = Boolean(confirmDeleteConnId || confirmDeleteKey || connectionMenuOpen);

  // Inline custom model adder in Model Popover
  const [addingCustomModel, setAddingCustomModel] = useState(false);
  const [customModelDraft, setCustomModelDraft] = useState('');

  // Busy & inline feedback
  const [busyConnId, setBusyConnId] = useState(null);
  const [refreshingConnId, setRefreshingConnId] = useState(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [pendingAutoSwitchKeys, setPendingAutoSwitchKeys] = useState(null);
  const [pendingModelFailover, setPendingModelFailover] = useState(null);
  // Folders default to expanded; only an explicit collapse is remembered.
  const [openGroupIds, setOpenGroupIds] = useState({});
  // Which model the `assign` pane is grouping (its row action), empty when the pane is closed.
  const [assignModelId, setAssignModelId] = useState('');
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
  const providerTriggerRef = useRef(null);
  const modelTriggerRef = useRef(null);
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
    const trigger = openPane === 'model' ? modelTriggerRef.current : providerTriggerRef.current;
    const rect = (trigger || wrapRef.current).getBoundingClientRect();
    const width = Math.min(420, window.innerWidth - 24);
    let left = rect.left;
    if (left + width > window.innerWidth - 12) {
      left = window.innerWidth - width - 12;
    }
    if (left < 12) left = 12;

    const spaceBelow = Math.max(0, window.innerHeight - rect.bottom - 20);
    const spaceAbove = Math.max(0, rect.top - 22);
    const openBelow = placement === 'bottom'
      ? spaceBelow >= 240 || spaceBelow >= spaceAbove
      : spaceAbove < 240 && spaceBelow > spaceAbove;
    if (openBelow) {
      setPopoverPos({
        left: Math.round(left),
        top: Math.round(rect.bottom + 8),
        bottom: null,
        maxHeight: Math.min(500, Math.round(spaceBelow)),
        width,
      });
      return;
    }

    const bottom = Math.max(12, window.innerHeight - rect.top + 10);
    setPopoverPos({
      left: Math.round(left),
      bottom: Math.round(bottom),
      top: null,
      maxHeight: Math.min(500, spaceAbove),
      width,
    });
  }, [placement, openPane]);

  useLayoutEffect(() => {
    if (openPane && !isMobile) updatePosition();
  }, [openPane, isMobile, updatePosition]);

  const activeConn = useMemo(
    () => connections.find((c) => c.id === activeConnectionId) || (allowConnectionFallback ? connections[0] : null) || null,
    [connections, activeConnectionId, allowConnectionFallback],
  );

  const pickerConnectionId = activeConn?.id || '';
  useEffect(() => {
    if (!expandedKeysConnId || expandedKeysConnId === pickerConnectionId) return;
    setExpandedKeysConnId(null);
    setReplacingKeyId(null);
    setReplaceKeyDraft('');
    setNewBackupKeyDraft('');
    setConfirmDeleteKey(null);
  }, [pickerConnectionId, expandedKeysConnId]);

  useEffect(() => {
    if (!expandedKeysConnId) return;
    const expandedConn = connections.find((c) => c.id === expandedKeysConnId);
    if (!expandedConn) return;
    setEditBaseUrlDraft(expandedConn.baseUrl || '');
    setEditThinkOpenDraft(expandedConn.customThinkingTags?.open || '');
    setEditThinkCloseDraft(expandedConn.customThinkingTags?.close || '');
  }, [expandedKeysConnId, connections]);

  const familyFilter = filtersByConnection[pickerConnectionId] || 'all';
  const setFamilyFilter = useCallback((next) => {
    setFiltersByConnection((previous) => ({
      ...previous,
      [pickerConnectionId]: typeof next === 'function'
        ? next(previous[pickerConnectionId] || 'all')
        : next,
    }));
  }, [pickerConnectionId]);

  // Model filters belong to the currently visible connection. Never carry a family, route, or
  // folder-only filter into another connection: All must show that connection's folders first.
  useEffect(() => {
    if (pickerConnectionId) setFamilyFilter('all');
  }, [pickerConnectionId, setFamilyFilter]);

  const modelScrollKey = JSON.stringify([pickerConnectionId, familyFilter, modelQuery]);
  const restoreModelScroll = useCallback((node) => {
    modelScrollRef.current = node;
    if (node) node.scrollTop = modelScrollPositions.current.get(modelScrollKey) || 0;
  }, [modelScrollKey]);

  useLayoutEffect(() => {
    if (openPane === 'model' && modelScrollRef.current) {
      modelScrollRef.current.scrollTop = modelScrollPositions.current.get(modelScrollKey) || 0;
    }
  }, [openPane, modelScrollKey, activeConn?.models]);

  useEffect(() => {
    if (openPane !== 'model' || !pickerConnectionId || !onFetchConnectionModels) return;
    let cancelled = false;
    setRefreshingConnId(pickerConnectionId);
    Promise.resolve()
      .then(() => onFetchConnectionModels(pickerConnectionId))
      .catch((err) => {
        if (!cancelled) setFeedback({ type: 'error', text: err.message || 'Could not refresh models' });
      })
      .finally(() => {
        if (!cancelled) setRefreshingConnId(null);
      });
    return () => {
      cancelled = true;
      setRefreshingConnId(null);
    };
  }, [openPane, pickerConnectionId, onFetchConnectionModels]);

  const activeModelObj = useMemo(() => {
    if (!activeConn) return null;
    return (activeConn.models || []).find((m) => m.id === activeModelId) || null;
  }, [activeConn, activeModelId]);

  useEffect(() => {
    if (!openPane) {
      setModelQuery('');
      setConfirmDeleteConnId(null);
      setConfirmDeleteKey(null);
      setReplacingKeyId(null);
      setReplaceKeyDraft('');
      setNewBackupKeyDraft('');
      setAddingCustomModel(false);
      setCustomModelDraft('');
      setAddingFamily(false);
      setNewFamilyDraft('');
      setNewRoutePathDraft('');
      setNewRouteLabelDraft('');
      setAssignModelId('');
      setFeedback(null);
      return undefined;
    }

    const onPointerDown = (e) => {
      if (nestedOverlayOpenRef.current) return;
      if (isMobile) return;
      const t = e.target;
      if (wrapRef.current?.contains(t)) return;
      if (sheetRef.current?.contains(t)) return;
      setOpenPane(null);
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (nestedOverlayOpenRef.current) return;
        e.preventDefault();
        e.stopPropagation();
        setOpenPane(null);
      }
    };
    window.addEventListener('resize', updatePosition);
    document.addEventListener('scroll', updatePosition, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);

    if (openPane === 'provider' && onPingConnections) {
      Promise.resolve(onPingConnections()).catch(() => null);
    } else if (openPane === 'model' && pickerConnectionId) {
      if (typeof window !== 'undefined' && window.innerWidth > 640) {
        requestAnimationFrame(() => searchRef.current?.focus());
      }
      if (onFetchTelemetry) {
        Promise.resolve(onFetchTelemetry(pickerConnectionId)).catch(() => null);
      }
    } else if (openPane === 'model' && typeof window !== 'undefined' && window.innerWidth > 640) {
      requestAnimationFrame(() => searchRef.current?.focus({ preventScroll: true }));
    }
    return () => {
      window.removeEventListener('resize', updatePosition);
      document.removeEventListener('scroll', updatePosition, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [openPane, updatePosition, pickerConnectionId, isMobile, onFetchTelemetry, onPingConnections, setOpenPane]);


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

  const { starredActiveModels, regularActiveModels, groupSections, otherProviderMatches } = useMemo(
    () => buildConnectionModelSections({ activeConn, connections, modelQuery, familyFilter, mergedCustomFamilies, routeLabelById }),
    [activeConn, connections, modelQuery, familyFilter, mergedCustomFamilies, routeLabelById],
  );

  const memberRouteBadgeLabel = (m) =>
    isRpProxyConn && m.routeId && !activeSelectedRoute
      ? routeLabelById.get(String(m.routeId).toLowerCase()) || formatPickerRouteLabel(m.routeId)
      : '';

  const regularModelNodes = useMemo(() => regularActiveModels.map((model) => ({
    key: model.id, model,
  })), [regularActiveModels]);

  // Sections render in a fixed order (groups → starred → models → other providers), so a divider
  // only appears where the previous section actually rendered something.
  const hasGroupSection = groupSections.length > 0;
  const hasStarredSection = starredActiveModels.length > 0;
  const hasModelSection = regularActiveModels.length > 0;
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

  /**
   * Same busy handling as `runConnAction`, but errors propagate: the Model Groups panel
   * renders its own inline feedback, so swallowing the error here would close the create
   * form as if the group had been saved.
   */
  const runGroupAction = async (connId, fn) => {
    setBusyConnId(connId);
    setFeedback(null);
    try {
      return await fn();
    } finally {
      setBusyConnId(null);
    }
  };

  /**
   * Selecting a group is a generation-target change, not a group edit, so it reports failures
   * through the shared picker feedback instead of an inline group slot.
   */
  const selectModelGroup = (group) => {
    if (!activeConn) return;
    onSelectModelGroup?.(activeConn.id, group.id);
    setOpenPane(null);
  };

  const renameModelGroup = (group, label) =>
    runGroupAction(activeConn.id, () => onUpdateModelGroup?.(activeConn.id, group.id, { label }))
      .catch((err) =>
        setFeedback({ type: 'error', text: err.message || 'Could not rename the group' }),
      );

  const deleteModelGroup = (group) =>
    runGroupAction(activeConn.id, () => onDeleteModelGroup?.(activeConn.id, group.id)).catch(
      (err) => setFeedback({ type: 'error', text: err.message || 'Could not delete the group' }),
    );

  /**
   * Opens the `assign` pane for one model. Grouping is a per-model decision, so the pane is always
   * reached from the model row that is being grouped.
   */
  const openAssignPane = (modelId) => {
    setAssignModelId(modelId);
    setOpenPane('assign');
  };

  const assignModel = (activeConn?.models || []).find((m) => m.id === assignModelId) || null;

  const modelFilterTabs = [
    { id: 'all', label: `All (${(activeConn?.models || []).length})` },
    // Groups get their own tab between All and Starred: on the unfiltered list they also sit
    // above ★ Starred, and this tab narrows the list down to groups only.
    ...((activeConn?.modelGroups || []).length > 0
      ? [{
        id: 'groups',
        label: `Groups (${(activeConn.modelGroups || []).length})`,
        icon: 'layers',
      }]
      : []),
    { id: 'starred', label: 'Starred', icon: 'starFilled' },
    ...(isRpProxyConn
      ? availableRoutes.map((route) => ({
        id: route.chipKey,
        label: route.label,
        title: `${route.suffix} (${route.count})`,
        trailingAction: route.isCustom && familyFilter === route.chipKey ? (
          <Button variant="b2" size="sm" icon="close" iconSize={16}
            title={`Remove ${route.label} endpoint`}
            onClick={() => {
              setFamilyFilter('all');
              if (onUpdateConnection) {
                runConnAction(activeConn.id, () => onUpdateConnection(activeConn.id, { removeCustomRoute: route.id }));
              } else {
                setLocalRoutesByConn((previous) => ({
                  ...previous,
                  [activeConn.id]: (previous[activeConn.id] || []).filter((item) => item.id !== route.id),
                }));
              }
            }} />
        ) : null,
      }))
      : [
        ...availableFamilies.map((family) => ({ id: family, label: FAMILY_LABELS[family] })),
        ...mergedCustomFamilies.map((family) => ({
          id: family.id,
          label: family.label,
          title: `Filter by "${family.match}"`,
          trailingAction: familyFilter === family.id ? (
            <Button variant="b2" size="sm" icon="close" iconSize={16}
              title={`Remove ${family.label} filter`}
              onClick={() => {
                setFamilyFilter('all');
                if (onDeleteCustomFamily) onDeleteCustomFamily(family.id);
                else setLocalFamilies((previous) => previous.filter((item) => item.id !== family.id));
              }} />
          ) : null,
        })),
      ]),
    {
      id: 'add-filter',
      icon: 'plus',
      title: isRpProxyConn ? 'Add custom proxy endpoint (e.g. gcp/gemini)' : 'Add new company / model family',
    },
  ];

  if (connections.length === 0 && !showDecisionConnections) {
    if (hideTrigger) return null;
    return (
      <div className={`bb-conn-picker ${className}`.trim()} ref={wrapRef}>
        <Tooltip content="Add an RP Proxy, OpenAI-Compatible endpoint, or API key">
          <button
            type="button"
            className="bb-conn-picker__empty-pill"
            onClick={() => onOpenAddConnection?.()}
          >
            <Icon name="plus" size={16} />
            <span>Connect Proxy / API</span>
          </button>
        </Tooltip>
      </div>
    );
  }

  function openDecisionSettings(id) {
    setOpenPane(null);
    onOpenAddConnection?.('decisions', id);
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
  // When a folder is the active target, the capsule names the folder instead of one member:
  // the layers icon plus the folder name is what the user picked, and the single model behind it
  // is an implementation detail of the failover order.
  const activeGroupForTrigger = activeModelGroupId
    ? (activeConn?.modelGroups || []).find((group) => group.id === activeModelGroupId) || null
    : null;
  const displayModelLabel =
    activeModelObj?.name || activeModelName || activeModelId || 'Select Model';

  const popoverVars = {
    '--bb-cp-left': `${popoverPos.left}px`,
    '--bb-cp-width': `${popoverPos.width}px`,
    '--bb-cp-max-h': `${popoverPos.maxHeight ?? 480}px`,
    '--bb-sheet-close-from-y': `${paneCloseStartY}px`,
    ...(popoverPos.top !== null
      ? {
          '--bb-cp-top': `${popoverPos.top}px`,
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
  // The picker is portaled to body, so it cannot inherit its containing modal's
  // stacking context. Keep it immediately above that modal, not above all dialogs.
  const parentModal = wrapRef.current?.closest('.bb-modal-overlay');
  const parentModalZIndex = parentModal ? Number(window.getComputedStyle(parentModal).zIndex) : 0;
  const overlayStyle = {
    ...(Number.isFinite(parentModalZIndex) && parentModalZIndex > 0
      ? { zIndex: parentModalZIndex + 1 }
      : null),
    ...(isMobile ? {
        '--bb-scrim-close-from': paneScrimProgress.toFixed(3),
        ...(paneDragging
          ? { backgroundColor: `rgba(8, 8, 12, ${(0.56 * paneScrimProgress).toFixed(3)})` }
          : null),
      } : null),
  };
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
      {!hideTrigger && connections.length === 0 && (
        <button
          type="button"
          className="bb-conn-picker__empty-pill"
          aria-expanded={openPane === 'provider'}
          onClick={() => setOpenPane(openPane === 'provider' ? null : 'provider')}
        >
          <Icon name="plug" size={16} />
          <span>Connections</span>
        </button>
      )}
      {!hideTrigger && connections.length > 0 && (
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
            ref={providerTriggerRef}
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
              ref={modelTriggerRef}
              type="button"
              className={`bb-conn-picker__seg bb-conn-picker__seg--model ${
                openPane === 'model' ? 'is-active' : ''
              }`}
              aria-expanded={openPane === 'model'}
              onClick={() => setOpenPane((prev) => (prev === 'model' ? null : 'model'))}
            >
              {activeGroupForTrigger ? (
                <span className="bb-conn-picker__seg-text bb-conn-picker__seg-text--group">
                  <Icon name="layers" size={16} />
                  <span className="bb-conn-picker__seg-group-name">
                    {activeGroupForTrigger.label}
                  </span>
                </span>
              ) : (
                <span className="bb-conn-picker__seg-text">{displayModelLabel}</span>
              )}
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
                    <Badge counter size="sm" className="bb-conn-picker__count">
                      {connections.length}
                    </Badge>
                  </div>

                  <div className="bb-conn-picker__header-actions">
                    {(isMobile || hideTrigger) && activeConn && (
                      <Button
                        variant="b1"
                        size="sm"
                        emphasis="tonal"
                        icon={<Icon name="sparkles" size={16} />}
                        className="bb-conn-picker__hdr-btn"
                        title="Switch to models list"
                        onClick={() => setOpenPane('model')}
                      >
                        Models
                      </Button>
                    )}
                    {onUpdateSettings && (
                      <IconToggleButton
                        variant="ghost"
                        size="sm"
                        icon={<Icon name="keyRotation" size={16} />}
                        label="Auto Switch Keys"
                        tooltip={`Auto Switch Keys: ${(pendingAutoSwitchKeys ?? autoSwitchKeys) ? 'On' : 'Off'} · Use backup keys on errors for all connections`}
                        active={pendingAutoSwitchKeys ?? autoSwitchKeys}
                        busy={savingSettings}
                        onToggle={async (checked) => {
                          setPendingAutoSwitchKeys(checked);
                          setSavingSettings(true);
                          try {
                            await onUpdateSettings({ autoSwitchKeys: checked });
                          } catch (err) {
                            setFeedback({ type: 'error', text: err.message || 'Could not update key switching' });
                          } finally {
                            setPendingAutoSwitchKeys(null);
                            setSavingSettings(false);
                          }
                        }}
                      />
                    )}
                    {onUpdateSettings && (
                      <IconToggleButton
                        variant="ghost"
                        size="sm"
                        icon={<Icon name="shuffle" size={16} />}
                        label="Model Failover"
                        tooltip={`Model Failover: ${
                          (pendingModelFailover ?? modelFailover?.enabled) ? 'On' : 'Off'
                        } · Retry the same model on other providers in its group until one responds`}
                        active={pendingModelFailover ?? Boolean(modelFailover?.enabled)}
                        busy={savingSettings}
                        onToggle={async (checked) => {
                          setPendingModelFailover(checked);
                          setSavingSettings(true);
                          try {
                            await onUpdateSettings({ modelFailover: { enabled: checked } });
                          } catch (err) {
                            setFeedback({
                              type: 'error',
                              text: err.message || 'Could not update model failover',
                            });
                          } finally {
                            setPendingModelFailover(null);
                            setSavingSettings(false);
                          }
                        }}
                      />
                    )}
                    <Button
                      variant="b1"
                      size="sm"
                      emphasis="filled"
                      icon={<Icon name="plus" size={16} />}
                      className="bb-conn-picker__hdr-btn"
                      onClick={() => {
                        setOpenPane(null);
                        onOpenAddConnection?.();
                      }}
                    >
                      Add
                    </Button>
                  </div>
                </div>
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
                {connections.map((conn) => {
                  const isSelected = conn.id === activeConn?.id;
                  const isKeysOpen = isSelected && expandedKeysConnId === conn.id;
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
                            if (isSelected) {
                              setExpandedKeysConnId(isKeysOpen ? null : conn.id);
                            } else {
                              onSelectConnection?.(conn.id, null);
                            }
                          }}
                        >
                          <Tooltip content={conn.health?.state === 'online'
                            ? `Online${conn.health.latencyMs != null ? ` · ${conn.health.latencyMs} ms` : ''}`
                            : conn.health?.state === 'offline'
                              ? `Offline${conn.health.error ? ` · ${conn.health.error}` : ''}`
                              : 'Connection status unknown'}>
                          <span className="bb-conn-picker__prov-icon">
                            <Icon
                              name={conn.type === 'official_api' ? 'sparkles' : 'globe'}
                              size={16}
                            />
                            <span className={`bb-conn-picker__prov-dot ${connDot}`} />
                          </span>
                          </Tooltip>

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
                              {!isSelected && conn.sameModelMatchId ? (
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
                          {(conn.baseUrl || conn.hasKey) && (
                              <Button
                                iconSize={16}
                                variant="b2"
                                size="sm"
                                title={conn.type !== 'official_api' ? 'Copy proxy URL' : 'Copy active API key'}
                                icon={copiedToken === `${conn.type !== 'official_api' ? 'url' : 'activekey'}:${conn.id}` ? 'check' : 'copy'}
                                onClick={() => conn.type !== 'official_api' ? handleCopyUrl(conn) : handleCopyKey(conn.id, '')}
                              />
                          )}
                            <Button
                              iconSize={16}
                              variant="b2"
                              size="sm"
                              icon="sliders"
                              title="Keys & connection options"
                              disabled={!isSelected}
                              aria-expanded={isKeysOpen}
                              onClick={() => {
                                if (!isSelected) return;
                                setExpandedKeysConnId(isKeysOpen ? null : conn.id);
                                setConfirmDeleteConnId(null);
                                setReplacingKeyId(null);
                                setReplaceKeyDraft('');
                              }}
                            />
                          <KebabMenu
                            iconSize={16}
                            title="Connection actions"
                            disabled={isBusy}
                            onOpenChange={setConnectionMenuOpen}
                            items={[{
                              id: 'delete',
                              label: 'Delete connection',
                              icon: 'trash',
                              danger: true,
                              onClick: () => setConfirmDeleteConnId(conn.id),
                            }]}
                          />
                        </div>
                      </div>

                      {isKeysOpen && (
                        <div className="bb-conn-picker__keychain">
                          <div className="bb-conn-picker__keychain-tools">
                            <span className="bb-conn-picker__keys-title">Keys</span>
                            <Button
                              iconSize={16}
                              variant="b2"
                              size="sm"
                              icon="refresh"
                              title="Refresh keys"
                              disabled={isBusy}
                              onClick={() =>
                                runConnAction(conn.id, () => onUpdateConnection?.(conn.id, { refreshKeys: true }))
                              }
                            />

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
                                  disabled={isBusy}
                                  onClick={() =>
                                    runConnAction(conn.id, () =>
                                      onUpdateConnection?.(conn.id, {
                                        selectKeyId: k.id,
                                        reviveKey: true,
                                      }),
                                    )
                                  }
                                >
                                  {k.isPreferred && !isDead && <Icon name="check" size={16} />}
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
                                      size={16}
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
                                    <Icon name="edit" size={16} />
                                  </button>
                                </Tooltip>
                                <Tooltip content="Remove key">
                                  <button
                                    type="button"
                                    className="bb-conn-picker__icon-btn is-danger"
                                    onClick={() => setConfirmDeleteKey({ connectionId: conn.id, keyId: k.id, label: k.label })}
                                  >
                                    <Icon name="trash" size={16} />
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

                      <Input
                        type="password"
                        placeholder="Add backup key..."
                        value={newBackupKeyDraft}
                        onChange={(e) => setNewBackupKeyDraft(e.target.value)}
                        trailing={
                          <Button
                            iconSize={16}
                            variant="b2"
                            size="sm"
                            icon="plus"
                            title="Add backup key"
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
                          />
                        }
                      />

                      <div className="bb-conn-picker__conn-opts">
                        {conn.type !== 'official_api' && (
                          <div className="bb-conn-picker__conn-opt-block">
                            <span className="bb-conn-picker__keys-title">Server URL</span>
                            <Input
                              type="url"
                              mono
                              size="sm"
                              placeholder="http://localhost:11434/v1"
                              value={editBaseUrlDraft}
                              onChange={(e) => setEditBaseUrlDraft(e.target.value)}
                              trailing={
                                <Button
                                  iconSize={16}
                                  variant="b2"
                                  size="sm"
                                  icon="check"
                                  title="Save server URL"
                                  disabled={
                                    isBusy ||
                                    !editBaseUrlDraft.trim() ||
                                    editBaseUrlDraft.trim() === (conn.baseUrl || '').trim()
                                  }
                                  onClick={() =>
                                    runConnAction(conn.id, () =>
                                      onUpdateConnection?.(conn.id, {
                                        baseUrl: editBaseUrlDraft.trim(),
                                      }),
                                    )
                                  }
                                />
                              }
                            />
                          </div>
                        )}

                        <div className="bb-conn-picker__conn-opt-toggle">
                          <IconToggleButton
                            variant="ghost"
                            icon={<Icon name="sliders" size={16} />}
                            label="Unlock All Samplers"
                            tooltip="Bypass automatic model rules and unlock all local samplers & reasoning for new or custom models"
                            active={conn.capabilityMode === 'universal_local'}
                            disabled={isBusy}
                            onToggle={(checked) =>
                              runConnAction(conn.id, () =>
                                onUpdateConnection?.(conn.id, {
                                  capabilityMode: checked ? 'universal_local' : 'auto',
                                }),
                              )
                            }
                          />
                        </div>

                        <div className="bb-conn-picker__conn-opt-block">
                          <span className="bb-conn-picker__keys-title">
                            Custom Thinking Tags (Optional)
                          </span>
                          <div className="bb-conn-picker__think-tags-row">
                            <Input
                              size="sm"
                              mono
                              placeholder="Open (e.g. <thought>)"
                              value={editThinkOpenDraft}
                              onChange={(e) => setEditThinkOpenDraft(e.target.value)}
                            />
                            <Input
                              size="sm"
                              mono
                              placeholder="Close (e.g. </thought>)"
                              value={editThinkCloseDraft}
                              onChange={(e) => setEditThinkCloseDraft(e.target.value)}
                            />
                            <Button
                              iconSize={16}
                              variant="b2"
                              size="sm"
                              icon="check"
                              title="Save custom thinking tags"
                              disabled={
                                isBusy ||
                                (Boolean(editThinkOpenDraft.trim()) !==
                                  Boolean(editThinkCloseDraft.trim())) ||
                                (editThinkOpenDraft.trim() ===
                                  (conn.customThinkingTags?.open || '') &&
                                  editThinkCloseDraft.trim() ===
                                    (conn.customThinkingTags?.close || ''))
                              }
                              onClick={() =>
                                runConnAction(conn.id, () =>
                                  onUpdateConnection?.(conn.id, {
                                    customThinkingTags:
                                      editThinkOpenDraft.trim() && editThinkCloseDraft.trim()
                                        ? {
                                            open: editThinkOpenDraft.trim(),
                                            close: editThinkCloseDraft.trim(),
                                          }
                                        : null,
                                  }),
                                )
                              }
                            />
                            {conn.customThinkingTags?.open && (
                              <Button
                                iconSize={16}
                                variant="b2"
                                size="sm"
                                icon="close"
                                title="Clear custom thinking tags"
                                disabled={isBusy}
                                onClick={() =>
                                  runConnAction(conn.id, async () => {
                                    await onUpdateConnection?.(conn.id, {
                                      customThinkingTags: null,
                                    });
                                    setEditThinkOpenDraft('');
                                    setEditThinkCloseDraft('');
                                  })
                                }
                              />
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
                {showDecisionConnections && (
                  <>
                    {connections.length > 0 && <Divider className="bb-conn-picker__divider" />}
                    <div className="bb-conn-picker__sec-label">
                      Decision connections
                      <Button size="sm" icon="plus" iconSize={16}
                        aria-label="Add decision connection"
                        onClick={() => openDecisionSettings()}>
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
                            disabled={Boolean(busyConnId) || !onSelectDecisionConnection}
                            onClick={() => runConnAction(conn.id, () =>
                              onSelectDecisionConnection(conn.id))}>
                            <span className="bb-conn-picker__prov-icon">
                              <Icon name="globe" size={16} />
                            </span>
                            <span className="bb-conn-picker__prov-info">
                              <span className="bb-conn-picker__prov-title">{conn.name}</span>
                              <span className="bb-conn-picker__prov-sub">
                                {decisionProviders[conn.provider]?.label || conn.provider}
                                {' · '}{decisionModelLabel(conn) || 'No model selected'}
                              </span>
                            </span>
                          </button>
                          <Button variant="b2" size="sm" icon="sliders" iconSize={16}
                            aria-label={`Edit ${conn.name}`}
                            disabled={Boolean(busyConnId)}
                            onClick={() => openDecisionSettings(conn.id)} />
                        </div>
                      </div>
                    ))}
                  </>
                )}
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
                    <Badge counter size="sm" className="bb-conn-picker__count">
                      {(activeConn.models || []).length}
                    </Badge>
                  </div>

                  <div className="bb-conn-picker__header-actions">
                    {(isMobile || hideTrigger) && (
                      <Button
                        variant="b1"
                        size="sm"
                        emphasis="tonal"
                        icon={<Icon name="plug" size={16} />}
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
                      icon={<Icon name="refresh" size={16} />}
                      className="bb-conn-picker__hdr-btn"
                      disabled={busyConnId === activeConn.id || refreshingConnId === activeConn.id}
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
                    />
                    <Button
                      variant="b1"
                      size="sm"
                      emphasis={addingCustomModel ? 'filled' : 'tonal'}
                      icon={<Icon name="plus" size={16} />}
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

                <BookmarkRibbons
                  variant="secondary"
                  scrollable
                  tabs={modelFilterTabs}
                  activeId={addingFamily ? 'add-filter' : familyFilter}
                  ariaLabel="Filter models by provider or family"
                  onChange={(id) => {
                    if (id === 'add-filter') setAddingFamily((previous) => !previous);
                    else setFamilyFilter((previous) => previous === id ? 'all' : id);
                  }}
                />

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
            ref={restoreModelScroll}
            onScroll={(event) => {
              if (openPane === 'model') {
                modelScrollPositions.current.set(modelScrollKey, event.currentTarget.scrollTop);
              }
            }}
            className="bb-conn-picker__scroll-wrap"
            viewportClassName="bb-conn-picker__scroll"
            variant="compact"
          >
            {starredActiveModels.length === 0 &&
            regularActiveModels.length === 0 &&
            groupSections.length === 0 &&
            otherProviderMatches.length === 0 ? (
              <div
                className="bb-caption-text"
                style={{ padding: '16px 10px', textAlign: 'center' }}
              >
                {(activeConn.models || []).length === 0
                  ? 'No models loaded yet. Refresh or add a custom model ID above.'
                  : familyFilter === 'groups'
                    ? 'No groups yet. Click the layers icon on a model to send it into a group.'
                    : activeSelectedRoute && activeSelectedRoute.count === 0
                      ? `No models auto-listed on ${activeSelectedRoute.label} (${activeSelectedRoute.suffix}). Click "+ ID" above to add a model on this endpoint.`
                      : 'No models match your filter.'}
              </div>
            ) : (
              <>
                {groupSections.length > 0 && (
                  <>
                    <div className="bb-conn-picker__sec-label">
                      <span className="bb-conn-picker__sec-label-text">
                        Groups on {activeConn.name}
                        <HelpTooltip
                          placement="top"
                          size={13}
                          ariaLabel="How group selection works"
                          content="Click to use · retries until one responds"
                        />
                      </span>
                    </div>
                    {groupSections.map(({ group, models }) => (
                      <ModelGroupFolder
                        key={`group:${group.id}`}
                        group={group}
                        modelCount={models.length}
                        selected={group.id === activeModelGroupId}
                        open={openGroupIds[group.id] !== false}
                        busy={busyConnId === activeConn.id}
                        onToggleOpen={(next) =>
                          setOpenGroupIds((prev) => ({ ...prev, [group.id]: next }))
                        }
                        onSelect={() => selectModelGroup(group)}
                        onRename={(label) => renameModelGroup(group, label)}
                        onDelete={() => deleteModelGroup(group)}
                      >
                        {models.map((m) => (
                          <ModelRow
                            key={`member:${m.id}`}
                            model={m}
                            isGroupMember
                            isSelected={m.id === activeModelId && !activeModelGroupId}
                            routeBadgeLabel={memberRouteBadgeLabel(m)}
                            onSelect={() => {
                              onSelectConnection?.(activeConn.id, m.id);
                              setOpenPane(null);
                            }}
                            onRemoveCustom={() =>
                              runConnAction(activeConn.id, () =>
                                onUpdateConnection?.(activeConn.id, { removeCustomModel: m.id }),
                              )
                            }
                            onToggleStar={() =>
                              onUpdateConnection?.(activeConn.id, { toggleStarModel: m.id })
                            }
                            onAssignToGroup={() => openAssignPane(m.id)}
                          />
                        ))}
                      </ModelGroupFolder>
                    ))}
                  </>
                )}

                {starredActiveModels.length > 0 && (
                  <>
                    {hasGroupSection && <Divider className="bb-conn-picker__divider" />}
                    <div className="bb-conn-picker__sec-label">
                      <span>★ Starred on {activeConn.name}</span>
                    </div>
                    {starredActiveModels.map((m) => (
                      <ModelRow
                        key={`star:${m.id}`}
                        model={m}
                        isSelected={m.id === activeModelId && !activeModelGroupId}
                        routeBadgeLabel={memberRouteBadgeLabel(m)}
                        onSelect={() => {
                          onSelectConnection?.(activeConn.id, m.id);
                          setOpenPane(null);
                        }}
                        onRemoveCustom={() =>
                          runConnAction(activeConn.id, () =>
                            onUpdateConnection?.(activeConn.id, { removeCustomModel: m.id }),
                          )
                        }
                        onToggleStar={() =>
                          onUpdateConnection?.(activeConn.id, { toggleStarModel: m.id })
                        }
                        onAssignToGroup={() => openAssignPane(m.id)}
                      />
                    ))}
                  </>
                )}

                {hasModelSection && (hasGroupSection || hasStarredSection) && (
                  <Divider className="bb-conn-picker__divider" />
                )}

                <div className="bb-conn-picker__virtual-models">
                <VirtualTree nodes={regularModelNodes} scrollRef={modelScrollRef}
                  resetKey={modelScrollKey} resetScroll={false} overscan={300}
                  renderItem={({ model: m }) => (
                  <ModelRow
                    key={m.id}
                    model={m}
                    isSelected={m.id === activeModelId && !activeModelGroupId}
                    routeBadgeLabel={memberRouteBadgeLabel(m)}
                    onSelect={() => {
                      onSelectConnection?.(activeConn.id, m.id);
                      setOpenPane(null);
                    }}
                    onRemoveCustom={() =>
                      runConnAction(activeConn.id, () =>
                        onUpdateConnection?.(activeConn.id, { removeCustomModel: m.id }),
                      )
                    }
                    onToggleStar={() =>
                      onUpdateConnection?.(activeConn.id, { toggleStarModel: m.id })
                    }
                    onAssignToGroup={() => openAssignPane(m.id)}
                  />
                )} />
                </div>

                {otherProviderMatches.map(({ conn, models }, index) => (
                  <React.Fragment key={`other:${conn.id}`}>
                    {(index > 0 || hasGroupSection || hasStarredSection || hasModelSection) && (
                      <Divider className="bb-conn-picker__divider" />
                    )}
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
                            <ModelIcon model={m.id} color size={18} />
                            <span className="bb-conn-picker__model-name">{m.name || m.id}</span>
                          </button>
                        </Tooltip>
                        <div className="bb-conn-picker__model-meta">
                          {m.starred && (
                            <Icon
                              name="starFilled"
                              size={16}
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
      {activeRenderedPane === 'assign' &&
        activeConn &&
        assignModel &&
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
              aria-label="Send model into a group"
              style={popoverVars}
              {...paneTouchHandlers}
            >
              <div className="bb-conn-picker__header" {...paneDragZoneHandlers}>
                <div className="bb-conn-picker__grabber" aria-hidden="true" />
                <div className="bb-conn-picker__header-title-row">
                  <div className="bb-conn-picker__title-group">
                    <Icon name="layers" size={16} />
                    <span className="bb-conn-picker__header-title">Groups</span>
                    <Badge counter size="sm" className="bb-conn-picker__count">
                      {(activeConn.modelGroups || []).length}
                    </Badge>
                  </div>

                  <div className="bb-conn-picker__header-actions">
                    <Button
                      variant="b1"
                      size="sm"
                      emphasis="tonal"
                      icon={<Icon name="sparkles" size={16} />}
                      className="bb-conn-picker__hdr-btn"
                      title="Back to models list"
                      onClick={() => setOpenPane('model')}
                    >
                      Models
                    </Button>
                  </div>
                </div>
              </div>

              <OverlayScrollArea
                className="bb-conn-picker__scroll-wrap"
                viewportClassName="bb-conn-picker__scroll"
                variant="compact"
              >
                <ModelGroupAssign
                  model={assignModel}
                  models={activeConn.models || []}
                  groups={activeConn.modelGroups || []}
                  busy={busyConnId === activeConn.id}
                  // Errors stay in the pane's own inline slot: it is the surface the user is
                  // looking at, and the pane must not close as if the save had succeeded.
                  onAssignToGroup={(group) =>
                    runGroupAction(activeConn.id, () =>
                      onUpdateModelGroup?.(activeConn.id, group.id, {
                        members: [...(group.members || []), assignModel.id],
                      }),
                    ).then(() => setOpenPane('model'))
                  }
                  onCreateGroup={(payload) =>
                    runGroupAction(activeConn.id, () =>
                      onCreateModelGroup?.(activeConn.id, payload),
                    ).then(() => setOpenPane('model'))
                  }
                />
              </OverlayScrollArea>
            </div>
          </div>,
          document.body,
        )}
      <Modal
        open={Boolean(confirmDeleteConnId || confirmDeleteKey)}
        onClose={() => {
          if (busyConnId) return;
          setConfirmDeleteConnId(null);
          setConfirmDeleteKey(null);
        }}
        title={confirmDeleteKey ? 'Delete key?' : 'Delete connection?'}
        icon="trash"
        width={420}
        zIndex={10000}
        footer={
          <>
            <Button disabled={Boolean(busyConnId)} onClick={() => {
              setConfirmDeleteConnId(null);
              setConfirmDeleteKey(null);
            }}>Cancel</Button>
            <Button variant="b4" disabled={Boolean(busyConnId)} onClick={() => {
              const connectionId = confirmDeleteKey?.connectionId || confirmDeleteConnId;
              runConnAction(connectionId, async () => {
                if (confirmDeleteKey) {
                  await onUpdateConnection?.(connectionId, { deleteKeyId: confirmDeleteKey.keyId });
                } else {
                  await onDeleteConnection?.(connectionId);
                }
                setConfirmDeleteConnId(null);
                setConfirmDeleteKey(null);
              });
            }}>Delete</Button>
          </>
        }
      >
        <p>{confirmDeleteKey
          ? `Remove ${confirmDeleteKey.label} from this connection? This cannot be undone.`
          : `Delete ${connections.find((conn) => conn.id === confirmDeleteConnId)?.name || 'this connection'} and its stored keys? This cannot be undone.`}</p>
      </Modal>
    </div>
  );
}

