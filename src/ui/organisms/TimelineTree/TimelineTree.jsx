import React, {
  memo,
  useState,
  useRef,
  useMemo,
  useEffect,
  useCallback,
} from 'react';
import {
  buildTimelineLayout,
  familyColorFor,
  formatShortChatDate as formatShortDate,
  getTimelineNodeNeighbors,
} from '@core/chats/timelineForest.js';
import { useViewport } from '@core/hooks/useViewport.js';
import { buildChatMessageTimelineLayout } from '@core/chats/chatMessageTimelineLayout.js';
import {
  TIMELINE_COMPACT_PREVIEW_MAX_W,
  computePinchAnchor,
  computePinchCameraUpdate,
  swallowNextSyntheticClick,
} from '@core/hooks/touchGestureMath.js';
import {
  normalizeWheelDeltas,
  createWheelGestureTracker,
  classifyWheelGesture,
  computeSmoothWheelZoom,
} from '@core/hooks/wheelGestureMath.js';
import { Button } from '../../atoms/Button/Button.jsx';
import { Badge } from '../../atoms/Badge/Badge.jsx';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { SafeImage } from '../../atoms/SafeImage/SafeImage.jsx';
import { Tooltip } from '../../atoms/Tooltip/Tooltip.jsx';
import { ScrollIndicator } from '../../atoms/ScrollIndicator/ScrollIndicator.jsx';
import { ProgressIndicator } from '../../atoms/ProgressIndicator/ProgressIndicator.jsx';
import { PearlescentShader } from '../../atoms/PearlescentShader/PearlescentShader.jsx';
import { AvatarStack } from '../../molecules/AvatarStack/AvatarStack.jsx';
import { KebabMenu } from '../../molecules/KebabMenu/KebabMenu.jsx';
import {
  FloatingPalette,
  FloatingPaletteButton,
  FloatingPaletteDivider,
  FloatingPaletteReadout,
} from '../../molecules/FloatingPalette/FloatingPalette.jsx';
import { TimelineMinimap } from '../../molecules/TimelineMinimap/TimelineMinimap.jsx';
import { BottomSheet } from '../BottomSheet/BottomSheet.jsx';
import { Modal } from '../Modal/Modal.jsx';
import { ChatMessageCard } from '../ChatMessageCard/ChatMessageCard.jsx';
import './TimelineTree.css';

const NODE_W = 264;
const NODE_H = 84;
const MSG_NODE_W = 368;
const MSG_NODE_H = 148;
const GAP_X = 96;
const GAP_Y = 28;
const ROOT_GAP_Y = 44;
const PREVIEW_W = 720;
const PREVIEW_GAP_X = 24;
const ZOOM_MIN = 0.17;
const ZOOM_MAX = 2.0;
const CULL_OVERSCAN_PX = 560;
const CULL_COMMIT_STEP_PX = 220;
const EMPTY_CHATS = Object.freeze([]);

function buildLastMessageForPreview(node, characterName) {
  const lm = node?.lastMessage;
  if (lm && typeof lm === 'object') {
    const rawText = String(lm.mes ?? '');
    return {
      id: `tl-preview-${node.fileName}`,
      index: Number.isInteger(lm.index)
        ? lm.index
        : Math.max(0, (node.messageCount || 1) - 1),
      sender: lm.name || (lm.is_user ? node.personaName || 'User' : characterName),
      isUser: Boolean(lm.is_user),
      time: lm.send_date || node.lastSendDate || formatShortDate(node),
      tokens: lm.tokens || Math.max(6, Math.ceil(rawText.length / 3.8)),
      text: rawText || '*(Empty message)*',
      swipeId: Number(lm.swipe_id ?? 0),
      swipeCount: Number(lm.swipe_count ?? 1),
      reasoning: lm.reasoning || '',
      reasoningDurationMs: lm.reasoningDurationMs ?? null,
      durationMs: lm.durationMs ?? lm.extra?.time_spent ?? null,
      api: lm.extra?.api || null,
      model: lm.extra?.model || null,
      fallbackInfo: lm.fallbackInfo || lm.extra?.fallback_info || null,
      worldInfoInfo: lm.worldInfoInfo || lm.extra?.world_info_activated || null,
      tokenUsage: lm.tokenUsage || lm.extra?.token_usage || null,
      userAvatarUrl: lm.userAvatarUrl || null,
      userAvatarMissing: Boolean(lm.userAvatarMissing),
      attachments: Array.isArray(lm.attachments) ? lm.attachments : [],
      checkpoint: node.checkpoint || lm.checkpoint || null,
    };
  }

  const fallbackText = String(node?.lastPreview || '');
  return {
    id: `tl-preview-${node?.fileName || 'empty'}`,
    index: Math.max(0, (node?.messageCount || 1) - 1),
    sender: characterName || 'Character',
    isUser: false,
    time: node?.lastSendDate || formatShortDate(node),
    tokens: Math.max(6, Math.ceil(fallbackText.length / 3.8)),
    text: fallbackText || '*(No messages in this chat yet)*',
    swipeId: 0,
    swipeCount: 1,
    reasoning: '',
  };
}

const TimelineNodeCard = memo(function TimelineNodeCard({
  node,
  nodeHeight = NODE_H,
  isVertical = false,
  isCurrent,
  isSelected,
  characterName,
  characterAvatarUrl,
  characterInitials,
  defaultPersonaName,
  defaultPersonaAvatarUrl,
  onClickNode,
  onDoubleClickNode,
  onToggleChain,
  getNodeMenuItems,
}) {
  const isCollapsedNode = Boolean(node.isCollapsedChain);
  const famColor =
    node.message || isCollapsedNode
      ? 'var(--md-sys-color-primary)'
      : familyColorFor(node.familyIndex);
  const resolvedHeight = node.height || nodeHeight;

  if (isCollapsedNode) {
    const rangeLabel = `#${node.startIndex + 1} – #${node.endIndex + 1}`;
    const countLabel = `${node.collapsedCount} ${
      node.collapsedCount === 1 ? 'message' : 'messages'
    } collapsed`;
    return (
      <Tooltip content={`Click to expand ${node.collapsedCount} linear messages (${rangeLabel})`}>
        <div
          role="button"
          tabIndex={0}
          className={`bb-tl-node bb-tl-node--collapsed ${isCurrent ? 'is-current' : ''}`.trim()}
          style={{
            left: `${Math.round(node.x)}px`,
            top: `${Math.round(node.y - resolvedHeight / 2)}px`,
            width: `${node.width || 236}px`,
            height: `${resolvedHeight}px`,
            '--bb-tl-family-color': famColor,
          }}
          onClick={(e) => {
            e.stopPropagation();
            onToggleChain?.(node.chainId, node);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              e.stopPropagation();
              onToggleChain?.(node.chainId, node);
            }
          }}
        >
          <span className="bb-tl-node__collapsed-icon" aria-hidden="true">
            <Icon
              name="unfoldMore"
              size={18}
              style={isVertical ? undefined : { transform: 'rotate(90deg)' }}
            />
          </span>

          <div className="bb-tl-node__body">
            <div className="bb-tl-node__top-row">
              <span className="bb-tl-node__root-pill">{rangeLabel}</span>
              {node.active && <span className="bb-tl-node__active-dot">Active</span>}
            </div>
            <div className="bb-tl-node__title">{countLabel}</div>
            <div className="bb-tl-node__collapsed-cta">Click to expand</div>
          </div>
        </div>
      </Tooltip>
    );
  }

  const msgCount = typeof node.messageCount === 'number' ? node.messageCount : 0;
  const resolvedCharacterAvatar = node.characterAvatarUrl || characterAvatarUrl || null;
  const resolvedPersonaName = node.personaName || defaultPersonaName || 'User';
  const resolvedPersonaAvatar = node.personaAvatarMissing
    ? null
    : node.personaAvatarUrl || defaultPersonaAvatarUrl || null;
  const resolvedPersonaInitials =
    String(resolvedPersonaName).trim().slice(0, 2).toUpperCase() || 'ME';

  const isMessageNode = Boolean(node.message);
  const isUserMessage = Boolean(node.message?.is_user);
  const messageSenderName = isMessageNode
    ? node.message.name || (isUserMessage ? resolvedPersonaName : characterName || 'Character')
    : '';
  const messagePortraitUrl = isMessageNode
    ? isUserMessage
      ? node.message.userAvatarMissing
        ? null
        : node.message.userAvatarUrl || resolvedPersonaAvatar
      : resolvedCharacterAvatar
    : null;
  const messagePortraitInitials = isMessageNode
    ? isUserMessage
      ? String(messageSenderName || resolvedPersonaName).trim().slice(0, 2).toUpperCase() || 'ME'
      : characterInitials ||
        String(messageSenderName || characterName || 'CH').trim().slice(0, 2).toUpperCase() ||
        'CH'
    : '';
  const menuItems = getNodeMenuItems ? getNodeMenuItems(node) : null;
  const nodeCheckpoint = node.checkpoint || node.message?.checkpoint || null;

  return (
    <Tooltip
      content={
        isMessageNode
          ? `${
              nodeCheckpoint ? `Checkpoint: ${nodeCheckpoint.label}\n` : ''
            }Click: Preview message • Double-click: Jump to message`
          : `${node.fileName}\nClick: Preview last message • Double-click: Open chat`
      }
    >
      <div
        role="button"
        tabIndex={0}
        className={`bb-tl-node ${isMessageNode ? 'bb-tl-node--message' : ''} ${
          nodeCheckpoint ? 'has-checkpoint' : ''
        } ${isCurrent ? 'is-current' : ''} ${isSelected ? 'is-selected' : ''} ${
          node.orphan ? 'is-orphan' : ''
        }`.trim()}
        style={{
          left: `${Math.round(node.x)}px`,
          top: `${Math.round(node.y - resolvedHeight / 2)}px`,
          '--bb-tl-family-color': famColor,
        }}
        onClick={(e) => onClickNode(e, node)}
        onDoubleClick={(e) => onDoubleClickNode(e, node)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onDoubleClickNode(e, node);
          if (e.key === ' ') {
            e.preventDefault();
            onClickNode(e, node);
          }
        }}
      >
        <span className="bb-tl-node__accent" />

        {isMessageNode ? (
          <div className="bb-tl-node__portrait" aria-hidden="true">
            <SafeImage
              portrait
              src={messagePortraitUrl}
              alt={messageSenderName}
              loading="lazy"
              draggable={false}
              className="bb-tl-node__portrait-img"
              fallback={
                <span className="bb-tl-node__portrait-initials">
                  {messagePortraitInitials}
                </span>
              }
            />
          </div>
        ) : (
          <AvatarStack
            size={34}
            overlap={0.35}
            cutoutGapPx={1.75}
            className="bb-tl-node__avatar-stack"
            items={[
              {
                id: `char-${node.fileName}`,
                name: characterName || 'Character',
                avatarUrl: resolvedCharacterAvatar,
                initials: characterInitials || 'CH',
                title: `Character: ${characterName}`,
              },
              {
                id: `persona-${node.fileName}`,
                kind: 'persona',
                name: resolvedPersonaName,
                avatarUrl: resolvedPersonaAvatar,
                initials: resolvedPersonaInitials,
                title: `Persona: ${resolvedPersonaName}`,
              },
            ]}
          />
        )}

        <div className="bb-tl-node__body">
          <div className="bb-tl-node__top-row">
            {isMessageNode ? (
              <span className="bb-tl-node__root-pill">#{node.index + 1}</span>
            ) : node.branchLabel ? (
              <span className="bb-tl-node__branch-pill">{node.branchLabel}</span>
            ) : (
              <span className="bb-tl-node__root-pill">Main</span>
            )}
            {isMessageNode && node.isFork && (
              <span className="bb-tl-node__branch-pill">Swipe {node.swipeId + 1}</span>
            )}
            {(isCurrent || node.active) && <span className="bb-tl-node__active-dot">Active</span>}
            {isMessageNode && nodeCheckpoint && (
              <Badge
                size="xs"
                variant="tonal"
                icon="flag"
                className="bb-tl-node__checkpoint-badge"
              >
                {nodeCheckpoint.label}
              </Badge>
            )}
            {isMessageNode && node.expandedChainId && onToggleChain && (
              <Tooltip content={`Collapse linear chain (${node.expandedChainCount} middle messages)`}>
                <button
                  type="button"
                  className="bb-tl-node__collapse-btn"
                  aria-label="Collapse linear chain"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleChain(node.expandedChainId, node);
                  }}
                >
                  <Icon
                    name="unfoldLess"
                    size={14}
                    style={isVertical ? undefined : { transform: 'rotate(90deg)' }}
                  />
                </button>
              </Tooltip>
            )}
            {menuItems && menuItems.length > 0 && (
              <div className="bb-tl-node__actions">
                <KebabMenu
                  size="sm"
                  title="Branch & timeline actions"
                  getItems={() => getNodeMenuItems(node)}
                />
              </div>
            )}
          </div>

          <div className="bb-tl-node__title">
            {isMessageNode ? node.baseTitle : node.customTitle || node.timelineTitle || node.baseTitle}
          </div>

          {isMessageNode ? (
            <div className="bb-tl-node__snippet">
              {String(node.message.mes || '(Empty message)').replace(/\s+/g, ' ').trim()}
            </div>
          ) : (
            <div className="bb-tl-node__meta">
              <Tooltip content="Messages">
                <span className="bb-tl-node__meta-item">
                  <Icon name="comments" size={11} />
                  {msgCount}
                </span>
              </Tooltip>
              <span className="bb-tl-node__meta-item">{formatShortDate(node)}</span>
              {node.children.length > 0 && (
                <Tooltip
                  content={`${node.children.length} branch${
                    node.children.length === 1 ? '' : 'es'
                  }`}
                >
                  <span className="bb-tl-node__fork-badge">
                    <Icon name="codeBranch" size={11} />
                    {node.children.length}
                  </span>
                </Tooltip>
              )}
            </div>
          )}
        </div>
      </div>
    </Tooltip>
  );
});

export function TimelineTree({
  chats = EMPTY_CHATS,
  messageTimeline = null,
  activeChatFile = '',
  focusRequest = null,
  onFocusChange,
  loading = false,
  error = '',
  characterName = 'Character',
  characterAvatarUrl = null,
  characterInitials = 'CH',
  defaultPersonaName = 'User',
  defaultPersonaAvatarUrl = null,
  shaderStyle = 'caustics',
  shaderIntensity = 0.38,
  lowGpu = false,
  onSelectChatFile,
  onBranchChatFile,
  onManageCheckpoint,
  onDeleteChatFiles,
  onRemoveDuplicateBranches,
  onCleanDeadEndBranches,
  onRenameBranch,
  onRenameTimeline,
  busyBulkAction = false,
}) {
  const { isMobile, width: windowWidth } = useViewport();
  const viewportRef = useRef(null);
  const worldRef = useRef(null);
  const minimapRef = useRef(null);
  const previewAnchorRef = useRef(null);
  const previewScrollRef = useRef(null);
  const cameraAnimRef = useRef(0);
  const panRafRef = useRef(0);
  const wheelSettleTimerRef = useRef(0);
  const [pan, setPan] = useState({ x: 40, y: 40 });
  const [zoom, setZoom] = useState(1);
  const [viewportSize, setViewportSize] = useState(() => ({
    w: windowWidth || 1280,
    h: 800,
  }));
  const isCompactPreview = isMobile || viewportSize.w < TIMELINE_COMPACT_PREVIEW_MAX_W;
  const isCompactPreviewRef = useRef(isCompactPreview);
  isCompactPreviewRef.current = isCompactPreview;
  const [isPanning, setIsPanning] = useState(false);
  const [nodeDeleteConfirm, setNodeDeleteConfirm] = useState(null);
  const [deletingNode, setDeletingNode] = useState(false);
  const [selectedFile, setSelectedFile] = useState(() =>
    isMobile || (windowWidth || 1280) < TIMELINE_COMPACT_PREVIEW_MAX_W
      ? ''
      : activeChatFile || '',
  );
  const panDragRef = useRef(null);
  const activePointersRef = useRef(new Map());
  const pinchAnchorRef = useRef(null);
  const gestureHadMultiTouchRef = useRef(false);
  const didInitialCenterRef = useRef(false);
  const initialImmediatePreviewRef = useRef(true);
  const prevCharacterRef = useRef(characterName);
  const cameraStateRef = useRef({ x: 40, y: 40, zoom: 1 });
  const committedCullRef = useRef({ x: 40, y: 40, zoom: 1 });
  const wheelGestureTrackerRef = useRef(null);
  if (!wheelGestureTrackerRef.current) {
    wheelGestureTrackerRef.current = createWheelGestureTracker();
  }

  useEffect(() => {
    if (prevCharacterRef.current !== characterName) {
      prevCharacterRef.current = characterName;
      didInitialCenterRef.current = false;
      initialImmediatePreviewRef.current = true;
      setSelectedFile(isCompactPreviewRef.current ? '' : activeChatFile || '');
    }
  }, [characterName, activeChatFile]);

  const treeOrientation = isMobile ? 'vertical' : 'horizontal';
  const prevOrientationRef = useRef(treeOrientation);
  const nodeW = messageTimeline ? MSG_NODE_W : NODE_W;
  const nodeH = messageTimeline ? MSG_NODE_H : NODE_H;
  const [expandedChainIds, setExpandedChainIds] = useState(() => new Set());

  const layout = useMemo(
    () =>
      messageTimeline
        ? buildChatMessageTimelineLayout(messageTimeline, {
            orientation: treeOrientation,
            nodeWidth: nodeW,
            nodeHeight: nodeH,
            collapseChains: true,
            expandedChainIds,
          })
        : buildTimelineLayout(chats, {
            orientation: treeOrientation,
            nodeWidth: nodeW,
            nodeHeight: nodeH,
            gapX: GAP_X,
            gapY: GAP_Y,
            rootGapY: ROOT_GAP_Y,
          }),
    [chats, messageTimeline, treeOrientation, nodeW, nodeH, expandedChainIds],
  );

  const handleToggleChain = useCallback(
    (chainId, sourceNode = null) => {
      if (!chainId) return;
      setExpandedChainIds((prev) => {
        const next = new Set(prev);
        const isCollapsing = next.has(chainId);
        if (isCollapsing) {
          next.delete(chainId);
          if (
            sourceNode?.chainStartNodeId &&
            selectedFile &&
            selectedFile !== sourceNode.chainStartNodeId &&
            layout.byFile.get(selectedFile)?.expandedChainId === chainId
          ) {
            setSelectedFile(sourceNode.chainStartNodeId);
          }
        } else {
          next.add(chainId);
        }
        return next;
      });
    },
    [selectedFile, layout.byFile],
  );

  const allChainsExpanded = Boolean(
    layout.collapsibleChainCount > 0 &&
      layout.collapsibleChainIds?.every((id) => expandedChainIds.has(id)),
  );

  const handleToggleAllChains = useCallback(() => {
    const allIds = layout.collapsibleChainIds || [];
    if (allIds.length === 0) return;
    if (allChainsExpanded) {
      const curSelected = selectedFile ? layout.byFile.get(selectedFile) : null;
      if (curSelected?.expandedChainId && curSelected.chainStartNodeId) {
        setSelectedFile(curSelected.chainStartNodeId);
      }
      setExpandedChainIds(new Set());
    } else {
      setExpandedChainIds(new Set(allIds));
    }
  }, [layout.collapsibleChainIds, layout.byFile, allChainsExpanded, selectedFile]);
  const hasNodes = layout.nodes.length > 0;

  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return undefined;
    const syncSize = () => {
      const w = vp.clientWidth || 1280;
      const h = vp.clientHeight || 800;
      setViewportSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    syncSize();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(syncSize);
    ro.observe(vp);
    return () => ro.disconnect();
  }, [hasNodes]);

  // Imperatively updates the world 2D transform + grid background position in <0.1ms
  // and only commits React state when crossing the culling threshold or settling.
  const applyCameraImmediate = useCallback(
    (rawX, rawY, rawZoom, { commit = false } = {}) => {
      const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
      const z = Number(Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, rawZoom)).toFixed(3));
      const x = Math.round(rawX * dpr) / dpr;
      const y = Math.round(rawY * dpr) / dpr;

      cameraStateRef.current = { x, y, zoom: z };

      if (worldRef.current) {
        worldRef.current.style.transform = `translate(${x}px, ${y}px) scale(${z})`;
      }
      if (viewportRef.current) {
        viewportRef.current.style.backgroundPosition = `${Math.round(x)}px ${Math.round(y)}px`;
        minimapRef.current?.updateCamera(
          x,
          y,
          z,
          viewportRef.current.clientWidth || 1280,
          viewportRef.current.clientHeight || 800,
        );
      }

      const prevCommitted = committedCullRef.current;
      const movedFar =
        Math.abs(x - prevCommitted.x) >= CULL_COMMIT_STEP_PX ||
        Math.abs(y - prevCommitted.y) >= CULL_COMMIT_STEP_PX ||
        Math.abs(z - prevCommitted.zoom) >= 0.06;

      if (commit || movedFar) {
        committedCullRef.current = { x, y, zoom: z };
        setPan((prev) => (prev.x === x && prev.y === y ? prev : { x, y }));
        setZoom((prev) => (prev === z ? prev : z));
      }
    },
    [],
  );

  const stopCameraAnimation = useCallback(() => {
    if (cameraAnimRef.current) {
      cancelAnimationFrame(cameraAnimRef.current);
      cameraAnimRef.current = 0;
    }
  }, []);

  useEffect(
    () => () => {
      stopCameraAnimation();
      if (panRafRef.current) cancelAnimationFrame(panRafRef.current);
      if (wheelSettleTimerRef.current) clearTimeout(wheelSettleTimerRef.current);
    },
    [stopCameraAnimation],
  );

  const animateCameraTo = useCallback(
    (targetX, targetY, targetZoom, { immediate = false } = {}) => {
      stopCameraAnimation();
      const clampedZoom = Number(
        Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, targetZoom)).toFixed(3),
      );
      const finalX = Math.round(targetX);
      const finalY = Math.round(targetY);

      if (immediate) {
        applyCameraImmediate(finalX, finalY, clampedZoom, { commit: true });
        return;
      }

      const startX = cameraStateRef.current.x;
      const startY = cameraStateRef.current.y;
      const startZoom = cameraStateRef.current.zoom;
      if (
        Math.abs(finalX - startX) < 1 &&
        Math.abs(finalY - startY) < 1 &&
        Math.abs(clampedZoom - startZoom) < 0.002
      ) {
        applyCameraImmediate(finalX, finalY, clampedZoom, { commit: true });
        return;
      }

      const durationMs = 240;
      const startTime = performance.now();

      const step = (now) => {
        const t = Math.min(1, (now - startTime) / durationMs);
        const ease = 1 - Math.pow(1 - t, 3);
        const curZoom = startZoom + (clampedZoom - startZoom) * ease;
        const curX = startX + (finalX - startX) * ease;
        const curY = startY + (finalY - startY) * ease;

        if (t < 1) {
          applyCameraImmediate(curX, curY, curZoom, { commit: false });
          cameraAnimRef.current = requestAnimationFrame(step);
        } else {
          cameraAnimRef.current = 0;
          applyCameraImmediate(finalX, finalY, clampedZoom, { commit: true });
        }
      };

      cameraAnimRef.current = requestAnimationFrame(step);
    },
    [stopCameraAnimation, applyCameraImmediate],
  );

  const zoomAroundViewportCenter = useCallback(
    (nextRawZoom) => {
      const vp = viewportRef.current;
      const { x: curX, y: curY, zoom: curZoom } = cameraStateRef.current;
      const clamped = Number(
        Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, nextRawZoom)).toFixed(2),
      );
      if (!vp) {
        applyCameraImmediate(curX, curY, clamped, { commit: true });
        return;
      }
      const cx = (vp.clientWidth || 800) / 2;
      const cy = (vp.clientHeight || 520) / 2;
      const worldX = (cx - curX) / curZoom;
      const worldY = (cy - curY) / curZoom;
      animateCameraTo(cx - worldX * clamped, cy - worldY * clamped, clamped);
    },
    [applyCameraImmediate, animateCameraTo],
  );

  const activeNode = useMemo(
    () => (activeChatFile ? layout.byFile.get(activeChatFile) || null : null),
    [layout, activeChatFile],
  );

  const selectedNode = useMemo(
    () => (selectedFile ? layout.byFile.get(selectedFile) || null : null),
    [layout, selectedFile],
  );

  const latestNode = useMemo(() => {
    const candidates = layout.nodes?.filter((n) => !n.isCollapsedChain) || [];
    if (!candidates.length) return null;
    let best = candidates[0];
    let bestTs = best?.timestampMs || 0;
    for (let i = 1; i < candidates.length; i += 1) {
      const candidate = candidates[i];
      const ts = candidate?.timestampMs || 0;
      if (ts > bestTs) {
        best = candidate;
        bestTs = ts;
      }
    }
    return best;
  }, [layout.nodes]);

  const longestNode = useMemo(() => {
    const candidates = layout.nodes?.filter((n) => !n.isCollapsedChain) || [];
    if (!candidates.length) return null;
    let best = candidates[0];
    let bestMsgs = Number(best?.messageCount) || 0;
    let bestDepth = Number(best?.depth) || 0;
    let bestTs = Number(best?.timestampMs) || 0;

    for (let i = 1; i < candidates.length; i += 1) {
      const candidate = candidates[i];
      const msgs = Number(candidate?.messageCount) || 0;
      const depth = Number(candidate?.depth) || 0;
      const ts = Number(candidate?.timestampMs) || 0;

      if (
        msgs > bestMsgs ||
        (msgs === bestMsgs && depth > bestDepth) ||
        (msgs === bestMsgs && depth === bestDepth && ts > bestTs)
      ) {
        best = candidate;
        bestMsgs = msgs;
        bestDepth = depth;
        bestTs = ts;
      }
    }
    return best;
  }, [layout.nodes]);

  const highlightedEdgeIds = useMemo(() => {
    const target = selectedNode || activeNode;
    const set = new Set();
    if (!target) return set;
    let cur = target;
    while (cur && cur.parentFile) {
      const parent = layout.byFile.get(cur.parentFile);
      if (!parent) break;
      set.add(`${parent.fileName}->${cur.fileName}`);
      cur = parent;
    }
    return set;
  }, [layout, selectedNode, activeNode]);

  const focusNodeAndPreview = useCallback(
    (node, { withPreview = false, immediate = false } = {}) => {
      const vp = viewportRef.current;
      if (!vp || !node) return;
      const vw = vp.clientWidth || 900;
      const vh = vp.clientHeight || 600;
      const curNodeW = node.width || nodeW;
      const curNodeH = node.height || nodeH;

      const compactMode = isCompactPreviewRef.current || vw < TIMELINE_COMPACT_PREVIEW_MAX_W;

      if (withPreview && compactMode) {
        const curZ = cameraStateRef.current.zoom || 1;
        const targetZoom = Math.max(0.76, Math.min(1.06, curZ));
        const centerX = node.x + curNodeW / 2;
        const centerY = node.y;
        const visibleCenterY = Math.max(84, Math.round(vh * 0.3));
        animateCameraTo(
          vw / 2 - centerX * targetZoom,
          visibleCenterY - centerY * targetZoom,
          targetZoom,
          { immediate },
        );
        return;
      }

      if (withPreview && !node.isCollapsedChain) {
        const previewEl = previewAnchorRef.current;
        const previewH = previewEl ? previewEl.offsetHeight || 260 : 260;
        const boxX = node.x;
        const boxY = node.y - curNodeH / 2;
        const boxW = curNodeW + PREVIEW_GAP_X + PREVIEW_W;
        const boxH = Math.max(curNodeH, previewH);

        const padX = 44;
        const padY = 56;
        const fitX = Math.max(120, vw - padX * 2) / boxW;
        const fitY = Math.max(120, vh - padY * 2) / boxH;
        const targetZoom = Math.max(
          ZOOM_MIN,
          Math.min(1.12, Math.min(fitX, fitY)),
        );

        const centerX = boxX + boxW / 2;
        const centerY = boxY + boxH / 2;
        const targetPanX = vw / 2 - centerX * targetZoom;
        const targetPanY = vh / 2 - centerY * targetZoom;

        animateCameraTo(targetPanX, targetPanY, targetZoom, { immediate });
        return;
      }

      const targetZoom = 1;
      const centerX = node.x + curNodeW / 2;
      const centerY = node.y;
      animateCameraTo(
        vw / 2 - centerX * targetZoom,
        vh / 2 - centerY * targetZoom,
        targetZoom,
        { immediate },
      );
    },
    [animateCameraTo, nodeW, nodeH],
  );

  const handleFitAll = useCallback(() => {
    const vp = viewportRef.current;
    if (!vp || layout.nodes.length === 0) return;
    const vw = vp.clientWidth || 900;
    const vh = vp.clientHeight || 600;
    const fitZ = Math.max(
      ZOOM_MIN,
      Math.min(
        1.15,
        Math.min((vw - 80) / layout.bounds.w, (vh - 100) / layout.bounds.h),
      ),
    );
    animateCameraTo(
      (vw - layout.bounds.w * fitZ) / 2,
      (vh - layout.bounds.h * fitZ) / 2,
      fitZ,
    );
  }, [layout, animateCameraTo]);

  const handleFocusFamily = useCallback(
    (rootFile) => {
      const vp = viewportRef.current;
      if (!vp || !rootFile || layout.nodes.length === 0) return;
      const famNodes = layout.nodes.filter(
        (n) => (n.rootFile || n.fileName) === rootFile,
      );
      if (famNodes.length === 0) return;

      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (let i = 0; i < famNodes.length; i += 1) {
        const n = famNodes[i];
        minX = Math.min(minX, n.x);
        maxX = Math.max(maxX, n.x + nodeW);
        minY = Math.min(minY, n.y - nodeH / 2);
        maxY = Math.max(maxY, n.y + nodeH / 2);
      }

      const famW = Math.max(nodeW, maxX - minX);
      const famH = Math.max(nodeH, maxY - minY);
      const vw = vp.clientWidth || 900;
      const vh = vp.clientHeight || 600;
      const padX = 64;
      const padY = 84;
      const fitZ = Math.max(
        ZOOM_MIN,
        Math.min(
          1.12,
          Math.min(
            Math.max(120, vw - padX * 2) / famW,
            Math.max(120, vh - padY * 2) / famH,
          ),
        ),
      );
      const centerX = minX + famW / 2;
      const centerY = minY + famH / 2;
      if (selectedFile) {
        setSelectedFile('');
      }
      animateCameraTo(vw / 2 - centerX * fitZ, vh / 2 - centerY * fitZ, fitZ);
    },
    [layout.nodes, selectedFile, animateCameraTo, nodeW, nodeH],
  );

  const handleCenterWorldPoint = useCallback(
    (worldX, worldY) => {
      const vp = viewportRef.current;
      if (!vp) return;
      const vw = vp.clientWidth || 900;
      const vh = vp.clientHeight || 600;
      const curZoom = cameraStateRef.current.zoom;
      animateCameraTo(vw / 2 - worldX * curZoom, vh / 2 - worldY * curZoom, curZoom);
    },
    [animateCameraTo],
  );

  // Auto-center upon opening Timelines:
  // - Desktop (>= 900px): select active chat and frame [node + 720px preview].
  // - Compact (< 900px / mobile): center active node cleanly on canvas without auto-opening BottomSheet.
  useEffect(() => {
    if (didInitialCenterRef.current || layout.nodes.length === 0) return;
    const target =
      (activeChatFile && layout.byFile.get(activeChatFile)) ||
      latestNode ||
      layout.nodes[0];
    if (!target) return;
    didInitialCenterRef.current = true;

    if (isCompactPreviewRef.current) {
      initialImmediatePreviewRef.current = false;
      requestAnimationFrame(() => {
        focusNodeAndPreview(target, { withPreview: false, immediate: true });
      });
      return;
    }

    initialImmediatePreviewRef.current = true;
    if (selectedFile === target.fileName) {
      requestAnimationFrame(() => {
        const useImmediate = initialImmediatePreviewRef.current;
        initialImmediatePreviewRef.current = false;
        focusNodeAndPreview(target, { withPreview: true, immediate: useImmediate });
      });
    } else {
      setSelectedFile(target.fileName);
    }
  }, [layout, activeChatFile, latestNode, selectedFile, focusNodeAndPreview]);

  // Re-center camera cleanly if viewport crosses between desktop horizontal and mobile vertical tree
  useEffect(() => {
    if (prevOrientationRef.current === treeOrientation) return;
    prevOrientationRef.current = treeOrientation;
    if (layout.nodes.length === 0) return;
    const target =
      (selectedFile && layout.byFile.get(selectedFile)) ||
      (activeChatFile && layout.byFile.get(activeChatFile)) ||
      latestNode ||
      layout.nodes[0];
    if (!target) return;
    requestAnimationFrame(() => {
      focusNodeAndPreview(target, {
        withPreview: Boolean(selectedFile && target.fileName === selectedFile),
        immediate: true,
      });
    });
  }, [treeOrientation, layout, selectedFile, activeChatFile, latestNode, focusNodeAndPreview]);

  const lastAppliedFocusSeqRef = useRef(0);
  const lastAutoFocusedFileRef = useRef('');

  // Respond to explicit external focus requests (e.g. clicking a branch in Left Tome `Chats`)
  useEffect(() => {
    if (!focusRequest?.fileName || !focusRequest?.seq) return;
    if (lastAppliedFocusSeqRef.current === focusRequest.seq) return;
    const node = layout.byFile.get(focusRequest.fileName);
    if (!node) return;
    lastAppliedFocusSeqRef.current = focusRequest.seq;
    didInitialCenterRef.current = true;
    initialImmediatePreviewRef.current = false;
    if (selectedFile === node.fileName) {
      focusNodeAndPreview(node, { withPreview: true, immediate: false });
    } else {
      setSelectedFile(node.fileName);
    }
  }, [focusRequest, layout, selectedFile, focusNodeAndPreview]);

  // Whenever a branch/message card is newly selected, zoom and center on [card + preview]
  // once the preview card DOM has rendered and its height is known.
  useEffect(() => {
    onFocusChange?.(selectedFile || '');
    if (!selectedFile || !selectedNode) {
      lastAutoFocusedFileRef.current = '';
      return undefined;
    }
    if (lastAutoFocusedFileRef.current === selectedFile) {
      return undefined;
    }
    lastAutoFocusedFileRef.current = selectedFile;
    if (previewScrollRef.current) {
      previewScrollRef.current.scrollTop = 0;
    }
    const useImmediate = initialImmediatePreviewRef.current;
    initialImmediatePreviewRef.current = false;
    const rafId = requestAnimationFrame(() => {
      focusNodeAndPreview(selectedNode, { withPreview: true, immediate: useImmediate });
    });
    return () => cancelAnimationFrame(rafId);
  }, [selectedNode, selectedFile, onFocusChange, focusNodeAndPreview]);

  const handleWheel = useCallback(
    (e) => {
      const targetEl = e.target && typeof e.target.closest === 'function' ? e.target : null;

      if (targetEl?.closest('.bb-tl-bottom-dock, .bb-tl-minimap, .bb-floating-palette')) {
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
        }
        return;
      }

      const vp = viewportRef.current;
      if (!vp) return;

      const norm = normalizeWheelDeltas(e, {
        pageWidthPx: vp.clientWidth || 800,
        pageHeightPx: vp.clientHeight || 800,
      });

      if (targetEl?.closest('.bb-tl-preview-anchor') && !norm.ctrlKey && !norm.metaKey) {
        const previewScrollEl = targetEl.closest('.bb-tl-preview-anchor__scroll');
        const hasVerticalOverflow = Boolean(
          previewScrollEl && previewScrollEl.scrollHeight > previewScrollEl.clientHeight + 1,
        );
        if (hasVerticalOverflow) {
          if (Math.abs(norm.dy) > Math.abs(norm.dx) && norm.dy !== 0) {
            const canScrollUp = norm.dy < 0 && previewScrollEl.scrollTop > 0.5;
            const canScrollDown =
              norm.dy > 0 &&
              previewScrollEl.scrollTop + previewScrollEl.clientHeight <
                previewScrollEl.scrollHeight - 0.5;
            if (canScrollUp || canScrollDown) {
              return;
            }
          }
          e.preventDefault();
          return;
        }
      }

      e.preventDefault();
      stopCameraAnimation();

      const { x: curX, y: curY, zoom: curZoom } = cameraStateRef.current;
      const gesture = classifyWheelGesture(e, wheelGestureTrackerRef.current);

      let nextX;
      let nextY;
      let nextZoom = curZoom;

      if (gesture === 'trackpad-pan') {
        const panDx = norm.shiftKey && norm.dx === 0 ? norm.dy : norm.dx;
        const panDy = norm.shiftKey && norm.dx === 0 ? 0 : norm.dy;
        if (panDx === 0 && panDy === 0) return;
        nextX = curX - panDx;
        nextY = curY - panDy;
      } else {
        const effectiveDelta = norm.dy !== 0 ? norm.dy : norm.dx;
        if (effectiveDelta === 0) return;
        nextZoom = computeSmoothWheelZoom(curZoom, effectiveDelta, {
          minZoom: ZOOM_MIN,
          maxZoom: ZOOM_MAX,
          isPinch: gesture === 'pinch-zoom',
          deltaMode: norm.deltaMode,
        });
        if (Math.abs(nextZoom - curZoom) < 0.0001) return;

        const rect = vp.getBoundingClientRect();
        const cursorX = e.clientX - rect.left;
        const cursorY = e.clientY - rect.top;
        const worldX = (cursorX - curX) / curZoom;
        const worldY = (cursorY - curY) / curZoom;
        nextX = cursorX - worldX * nextZoom;
        nextY = cursorY - worldY * nextZoom;
      }

      applyCameraImmediate(nextX, nextY, nextZoom, { commit: false });

      if (wheelSettleTimerRef.current) {
        clearTimeout(wheelSettleTimerRef.current);
      }
      wheelSettleTimerRef.current = setTimeout(() => {
        wheelSettleTimerRef.current = 0;
        const settled = cameraStateRef.current;
        applyCameraImmediate(settled.x, settled.y, settled.zoom, { commit: true });
      }, 110);
    },
    [stopCameraAnimation, applyCameraImmediate],
  );

  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return undefined;
    vp.addEventListener('wheel', handleWheel, { passive: false });
    return () => vp.removeEventListener('wheel', handleWheel);
  }, [handleWheel, hasNodes]);

  const handlePointerDown = (e) => {
    if (
      e.target.closest('.bb-tl-preview-anchor') ||
      e.target.closest('.bb-tl-minimap') ||
      e.target.closest('.bb-tl-bottom-dock') ||
      e.target.closest('.bb-floating-palette')
    ) {
      return;
    }
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1) return;

    const vp = viewportRef.current;
    const startedOnNode = Boolean(e.target.closest('.bb-tl-node'));

    if (e.pointerType !== 'mouse') {
      activePointersRef.current.set(e.pointerId, {
        x: e.clientX,
        y: e.clientY,
        startedOnNode,
      });

      if (activePointersRef.current.size >= 2) {
        stopCameraAnimation();
        gestureHadMultiTouchRef.current = true;
        panDragRef.current = null;
        setIsPanning(true);
        for (const pid of activePointersRef.current.keys()) {
          try {
            vp?.setPointerCapture?.(pid);
          } catch {
            // ignore
          }
        }
        const rect = vp?.getBoundingClientRect() || { left: 0, top: 0 };
        const [p1, p2] = Array.from(activePointersRef.current.values());
        pinchAnchorRef.current = computePinchAnchor(
          p1,
          p2,
          rect.left,
          rect.top,
          cameraStateRef.current,
        );
        return;
      }
      gestureHadMultiTouchRef.current = false;
    }

    if (startedOnNode && e.pointerType === 'mouse') {
      return;
    }

    stopCameraAnimation();
    const cur = cameraStateRef.current;
    panDragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origX: cur.x,
      origY: cur.y,
      latestX: cur.x,
      latestY: cur.y,
      moved: false,
      startedOnNode,
      captured: !startedOnNode,
    };
    if (!startedOnNode) {
      setIsPanning(true);
      e.currentTarget.setPointerCapture?.(e.pointerId);
    }
  };

  const handlePointerMove = (e) => {
    const vp = viewportRef.current;
    if (activePointersRef.current.has(e.pointerId)) {
      const prevEntry = activePointersRef.current.get(e.pointerId);
      activePointersRef.current.set(e.pointerId, {
        ...prevEntry,
        x: e.clientX,
        y: e.clientY,
      });
    }

    if (activePointersRef.current.size >= 2 && pinchAnchorRef.current) {
      if (!panRafRef.current) {
        panRafRef.current = requestAnimationFrame(() => {
          panRafRef.current = 0;
          if (activePointersRef.current.size < 2 || !pinchAnchorRef.current) return;
          const rect = vp?.getBoundingClientRect() || { left: 0, top: 0 };
          const [p1, p2] = Array.from(activePointersRef.current.values());
          const next = computePinchCameraUpdate(
            p1,
            p2,
            rect.left,
            rect.top,
            pinchAnchorRef.current,
            ZOOM_MIN,
            ZOOM_MAX,
          );
          applyCameraImmediate(next.x, next.y, next.zoom, { commit: false });
        });
      }
      return;
    }

    const drag = panDragRef.current;
    if (!drag || (drag.pointerId !== undefined && drag.pointerId !== e.pointerId)) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    const threshold = drag.startedOnNode ? 8 : 3;
    if (!drag.moved && Math.hypot(dx, dy) <= threshold) {
      return;
    }
    if (!drag.moved) {
      drag.moved = true;
      if (!drag.captured) {
        drag.captured = true;
        setIsPanning(true);
        try {
          vp?.setPointerCapture?.(e.pointerId);
        } catch {
          // ignore
        }
      }
    }
    drag.latestX = drag.origX + dx;
    drag.latestY = drag.origY + dy;

    if (!panRafRef.current) {
      panRafRef.current = requestAnimationFrame(() => {
        panRafRef.current = 0;
        const activeDrag = panDragRef.current;
        if (!activeDrag) return;
        applyCameraImmediate(
          activeDrag.latestX,
          activeDrag.latestY,
          cameraStateRef.current.zoom,
          { commit: false },
        );
      });
    }
  };

  const handlePointerUp = (e) => {
    const vp = viewportRef.current;
    const wasTrackedTouch = activePointersRef.current.has(e.pointerId);
    const touchMeta = activePointersRef.current.get(e.pointerId) || null;
    if (wasTrackedTouch) {
      activePointersRef.current.delete(e.pointerId);
    }

    if (wasTrackedTouch && activePointersRef.current.size >= 2) {
      const rect = vp?.getBoundingClientRect() || { left: 0, top: 0 };
      const [p1, p2] = Array.from(activePointersRef.current.values());
      pinchAnchorRef.current = computePinchAnchor(
        p1,
        p2,
        rect.left,
        rect.top,
        cameraStateRef.current,
      );
      return;
    }

    if (wasTrackedTouch && activePointersRef.current.size === 1) {
      pinchAnchorRef.current = null;
      const [[remId, remPt]] = Array.from(activePointersRef.current.entries());
      const cur = cameraStateRef.current;
      panDragRef.current = {
        pointerId: remId,
        startX: remPt.x,
        startY: remPt.y,
        origX: cur.x,
        origY: cur.y,
        latestX: cur.x,
        latestY: cur.y,
        moved: true,
        startedOnNode: remPt.startedOnNode,
        captured: true,
      };
      return;
    }

    pinchAnchorRef.current = null;
    const hadMultiTouch = gestureHadMultiTouchRef.current;
    gestureHadMultiTouchRef.current = false;

    const drag = panDragRef.current;
    if (panRafRef.current) {
      cancelAnimationFrame(panRafRef.current);
      panRafRef.current = 0;
    }

    if (!drag && hadMultiTouch) {
      setIsPanning(false);
      try {
        vp?.releasePointerCapture?.(e.pointerId);
      } catch {
        // ignore
      }
      const settled = cameraStateRef.current;
      applyCameraImmediate(settled.x, settled.y, settled.zoom, { commit: true });
      if (touchMeta?.startedOnNode) {
        swallowNextSyntheticClick();
      }
      return;
    }

    if (!drag) return;
    const finalX = drag.latestX;
    const finalY = drag.latestY;
    const didMove = drag.moved || hadMultiTouch;
    const startedOnNode = Boolean(drag.startedOnNode);
    panDragRef.current = null;
    setIsPanning(false);
    if (drag.captured) {
      try {
        e.currentTarget.releasePointerCapture?.(e.pointerId);
      } catch {
        // ignore
      }
    }
    if (didMove) {
      applyCameraImmediate(finalX, finalY, cameraStateRef.current.zoom, { commit: true });
      if (startedOnNode) {
        swallowNextSyntheticClick();
      }
      return;
    }
    if (!startedOnNode && selectedFile) {
      setSelectedFile('');
    }
  };

  const handleNodeClick = useCallback(
    (e, node) => {
      e.stopPropagation();
      if (selectedFile === node.fileName) {
        focusNodeAndPreview(node, { withPreview: true, immediate: false });
        return;
      }
      setSelectedFile(node.fileName);
    },
    [selectedFile, focusNodeAndPreview],
  );

  const handleNodeDoubleClick = useCallback(
    (e, node) => {
      e.stopPropagation();
      if (onSelectChatFile && !loading) {
        onSelectChatFile(node.fileName);
      }
    },
    [onSelectChatFile, loading],
  );

  const previewMessage = useMemo(
    () =>
      selectedNode && !selectedNode.isCollapsedChain
        ? buildLastMessageForPreview(selectedNode, characterName)
        : null,
    [selectedNode, characterName],
  );

  const [gridVisible, setGridVisible] = useState(() => {
    try {
      return localStorage.getItem('nexustavern_tl_grid_v1') !== 'false';
    } catch {
      return true;
    }
  });

  const handleToggleGrid = useCallback(() => {
    setGridVisible((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('nexustavern_tl_grid_v1', String(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const handleFocusCurrentChat = useCallback(() => {
    if (!activeNode) return;
    if (selectedFile === activeNode.fileName) {
      focusNodeAndPreview(activeNode, { withPreview: true, immediate: false });
    } else {
      setSelectedFile(activeNode.fileName);
    }
  }, [activeNode, selectedFile, focusNodeAndPreview]);

  const handleFocusLatestChat = useCallback(() => {
    if (!latestNode) return;
    if (selectedFile === latestNode.fileName) {
      focusNodeAndPreview(latestNode, { withPreview: true, immediate: false });
    } else {
      setSelectedFile(latestNode.fileName);
    }
  }, [latestNode, selectedFile, focusNodeAndPreview]);

  const handleFocusLongestChat = useCallback(() => {
    if (!longestNode) return;
    if (selectedFile === longestNode.fileName) {
      focusNodeAndPreview(longestNode, { withPreview: true, immediate: false });
    } else {
      setSelectedFile(longestNode.fileName);
    }
  }, [longestNode, selectedFile, focusNodeAndPreview]);

  const getNodeMenuItems = useCallback(
    (node) => {
      if (!node || node.isCollapsedChain) return [];
      if (messageTimeline) {
        const cp = node.checkpoint || node.message?.checkpoint || null;
        const msgNum = Number(node.index || 0) + 1;
        return [
          {
            id: 'jump-message',
            label: 'Jump to Message',
            icon: 'comments',
            hidden: !onSelectChatFile,
            onClick: () => onSelectChatFile?.(node.id),
          },
          {
            id: 'set-checkpoint',
            label: 'Set Checkpoint',
            icon: 'flagOutline',
            hidden: !onManageCheckpoint || Boolean(cp),
            onClick: () =>
              onManageCheckpoint?.({
                action: 'set',
                nodeId: node.id,
                messageIndex: node.index,
                swipeId: node.swipeId,
                defaultLabel: `Checkpoint #${msgNum}`,
              }),
          },
          {
            id: 'rename-checkpoint',
            label: 'Rename Checkpoint',
            icon: 'edit',
            hidden: !onManageCheckpoint || !cp,
            onClick: () =>
              onManageCheckpoint?.({
                action: 'open-rename',
                nodeId: node.id,
                messageIndex: node.index,
                swipeId: node.swipeId,
                checkpoint: cp,
                defaultLabel: `Checkpoint #${msgNum}`,
              }),
          },
          {
            id: 'remove-checkpoint',
            label: 'Remove Checkpoint',
            icon: 'flag',
            hidden: !onManageCheckpoint || !cp,
            onClick: () =>
              onManageCheckpoint?.({
                action: 'remove',
                nodeId: node.id,
                checkpointId: cp?.id,
              }),
          },
        ];
      }
      const rootNode = layout.byFile.get(node.rootFile) || node;
      const timelineTitle =
        rootNode?.timelineTitle || rootNode?.baseTitle || node.baseTitle || node.rootFile;
      return [
        {
          id: 'open-chat',
          label: 'Open Chat',
          icon: 'comments',
          hidden: !onSelectChatFile,
          onClick: () => onSelectChatFile?.(node.fileName),
        },
        {
          id: 'rename-branch',
          label: 'Rename Branch',
          icon: 'edit',
          hidden: !onRenameBranch,
          onClick: () => onRenameBranch?.(node.fileName),
        },
        {
          id: 'rename-timeline',
          label: 'Rename Timeline',
          icon: 'edit',
          hidden: !onRenameTimeline,
          onClick: () => onRenameTimeline?.(node.rootFile || node.fileName),
        },
        {
          id: 'branch-chat',
          label: 'Create Branch',
          icon: 'codeBranch',
          hidden: !onBranchChatFile,
          onClick: () => onBranchChatFile?.(node.fileName),
        },
        {
          id: 'remove-duplicates',
          label: 'Remove Duplicates in Timeline',
          icon: 'deduplicate',
          disabled: Boolean(busyBulkAction || chats.length < 2),
          hidden: !onRemoveDuplicateBranches,
          onClick: () =>
            onRemoveDuplicateBranches?.({
              rootFile: node.rootFile || null,
              scopeTitle: timelineTitle,
            }),
        },
        {
          id: 'clean-dead-ends',
          label: 'Clean Dead-Ends in Timeline',
          icon: 'cleanBranches',
          disabled: Boolean(busyBulkAction || chats.length < 2),
          hidden: !onCleanDeadEndBranches,
          onClick: () =>
            onCleanDeadEndBranches?.({
              rootFile: node.rootFile || null,
              scopeTitle: timelineTitle,
            }),
        },
        { id: 'div-node-danger', divider: true, hidden: !onDeleteChatFiles },
        {
          id: 'delete-branch',
          label: 'Delete Branch',
          icon: 'trash',
          danger: true,
          hidden: !onDeleteChatFiles,
          onClick: () => setNodeDeleteConfirm(node),
        },
      ];
    },
    [
      layout.byFile,
      messageTimeline,
      onSelectChatFile,
      onManageCheckpoint,
      onRenameBranch,
      onRenameTimeline,
      onBranchChatFile,
      onRemoveDuplicateBranches,
      onCleanDeadEndBranches,
      onDeleteChatFiles,
      busyBulkAction,
      chats.length,
    ],
  );

  const handleConfirmDeleteNode = useCallback(async () => {
    if (!nodeDeleteConfirm || !onDeleteChatFiles || deletingNode) return;
    setDeletingNode(true);
    try {
      await onDeleteChatFiles([nodeDeleteConfirm.fileName]);
      if (selectedFile === nodeDeleteConfirm.fileName) {
        setSelectedFile('');
      }
      setNodeDeleteConfirm(null);
    } finally {
      setDeletingNode(false);
    }
  }, [nodeDeleteConfirm, onDeleteChatFiles, deletingNode, selectedFile]);

  // Ordered sequence of all nodes in the active/selected timeline family for BookboundUI Prev/Next stepper
  const activeTimelineSequence = useMemo(() => {
    if (messageTimeline) return layout.nodes.filter((n) => !n.isCollapsedChain);
    if (!layout.roots?.length) return [];
    const anchor = selectedNode || activeNode || layout.roots[0];
    const rootNode =
      (anchor?.rootFile && layout.byFile.get(anchor.rootFile)) ||
      anchor ||
      layout.roots[0];
    if (!rootNode) return [];
    const seq = [];
    const walk = (n) => {
      seq.push(n);
      if (Array.isArray(n.children)) {
        n.children.forEach(walk);
      }
    };
    walk(rootNode);
    return seq;
  }, [layout, messageTimeline, selectedNode, activeNode]);

  const currentStepIndex = useMemo(() => {
    if (activeTimelineSequence.length === 0) return 0;
    const curFile =
      selectedFile || activeChatFile || activeTimelineSequence[0].fileName;
    const idx = activeTimelineSequence.findIndex((r) => r.fileName === curFile);
    return idx >= 0 ? idx : 0;
  }, [activeTimelineSequence, selectedFile, activeChatFile]);

  const stepTimelineChat = useCallback(
    (delta) => {
      if (activeTimelineSequence.length === 0) return;
      const nextIdx =
        (currentStepIndex + delta + activeTimelineSequence.length) %
        activeTimelineSequence.length;
      const target = activeTimelineSequence[nextIdx];
      if (!target) return;
      if (selectedFile === target.fileName) {
        focusNodeAndPreview(target, { withPreview: true, immediate: false });
      } else {
        setSelectedFile(target.fileName);
      }
    },
    [activeTimelineSequence, currentStepIndex, selectedFile, focusNodeAndPreview],
  );

  const lastVisitedChildRef = useRef(new Map());
  const navAnchorNode = useMemo(
    () => selectedNode || activeNode || layout.roots?.[0] || layout.nodes?.[0] || null,
    [selectedNode, activeNode, layout],
  );

  const navNeighbors = useMemo(
    () =>
      getTimelineNodeNeighbors(navAnchorNode, layout, {
        activeChatFile,
        lastVisitedChildMap: lastVisitedChildRef.current,
      }),
    [navAnchorNode, layout, activeChatFile],
  );

    const handleStepDirection = useCallback(
    (dir) => {
      if (!navAnchorNode) return;
      let target = navNeighbors[dir];
      const parentDir = layout.orientation === 'vertical' ? 'up' : 'left';
      const childDir = layout.orientation === 'vertical' ? 'down' : 'right';
      if (target?.isCollapsedChain) {
        target =
          dir === parentDir
            ? layout.byFile.get(target.parentFile) || target
            : target.children?.[0] || target;
      }
      if (!target || target.isCollapsedChain) {
        if (!selectedNode && !navAnchorNode.isCollapsedChain) {
          setSelectedFile(navAnchorNode.fileName);
        }
        return;
      }
      if (dir === parentDir) {
        lastVisitedChildRef.current.set(target.fileName, navAnchorNode.fileName);
      } else if (dir === childDir && target.parentFile === navAnchorNode.fileName) {
        lastVisitedChildRef.current.set(navAnchorNode.fileName, target.fileName);
      }
      setSelectedFile(target.fileName);
    },
    [navAnchorNode, navNeighbors, selectedNode, layout.orientation, layout.byFile],
  );

  useEffect(() => {
    if (layout.nodes.length === 0) return undefined;

    const onKeyDown = (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const activeEl = document.activeElement;
      if (
        activeEl &&
        (activeEl.tagName === 'INPUT' ||
          activeEl.tagName === 'TEXTAREA' ||
          activeEl.tagName === 'SELECT' ||
          activeEl.isContentEditable)
      ) {
        return;
      }
      if (document.querySelector('.bb-modal-backdrop, .bb-bottom-sheet__scrim')) return;

      if (e.key === '[') {
        e.preventDefault();
        stepTimelineChat(-1);
      } else if (e.key === ']') {
        e.preventDefault();
        stepTimelineChat(1);
      } else if (e.key === '0') {
        e.preventDefault();
        handleFitAll();
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        handleFocusCurrentChat();
      } else if (e.key === 'l' || e.key === 'L') {
        e.preventDefault();
        handleFocusLatestChat();
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        handleFocusLongestChat();
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        zoomAroundViewportCenter(cameraStateRef.current.zoom + 0.15);
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        zoomAroundViewportCenter(cameraStateRef.current.zoom - 0.15);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleStepDirection('left');
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleStepDirection('right');
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        handleStepDirection('up');
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        handleStepDirection('down');
      } else if (e.key === 'Enter' && selectedNode) {
        if (activeEl && activeEl.closest?.('.bb-tl-branch-list, .bb-tome')) {
          return;
        }
        e.preventDefault();
        onSelectChatFile?.(selectedNode.fileName);
      } else if (e.key === 'Escape' && selectedFile) {
        e.preventDefault();
        setSelectedFile('');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    layout.nodes.length,
    stepTimelineChat,
    handleFitAll,
    handleFocusCurrentChat,
    handleFocusLatestChat,
    handleFocusLongestChat,
    zoomAroundViewportCenter,
    handleStepDirection,
    selectedNode,
    selectedFile,
    onSelectChatFile,
  ]);

  const activeRootFile = activeNode?.rootFile || '';

  const { visibleNodes, visibleEdges } = useMemo(() => {
    if (layout.nodes.length === 0) {
      return { visibleNodes: [], visibleEdges: [] };
    }
    const z = Math.max(0.08, zoom || 1);
    const padWorld = CULL_OVERSCAN_PX / z;
    const minWorldX = -pan.x / z - padWorld;
    const maxWorldX = (viewportSize.w - pan.x) / z + padWorld;
    const minWorldY = -pan.y / z - padWorld;
    const maxWorldY = (viewportSize.h - pan.y) / z + padWorld;

    const nodesInView = layout.nodes.filter((n) => {
      if (n.fileName === selectedFile || n.fileName === activeChatFile) {
        return true;
      }
      const curW = n.width || nodeW;
      const curH = n.height || nodeH;
      const left = n.x;
      const right = n.x + curW;
      const top = n.y - curH / 2;
      const bottom = n.y + curH / 2;
      return (
        right >= minWorldX &&
        left <= maxWorldX &&
        bottom >= minWorldY &&
        top <= maxWorldY
      );
    });

    const isVerticalLayout = layout.orientation === 'vertical';

    const edgesInView = layout.edges.filter((edge) => {
      const fromW = edge.from.width || nodeW;
      const fromH = edge.from.height || nodeH;
      const toW = edge.to.width || nodeW;
      const toH = edge.to.height || nodeH;
      if (isVerticalLayout) {
        const minX = Math.min(edge.from.x, edge.to.x);
        const maxX = Math.max(edge.from.x + fromW, edge.to.x + toW);
        const sy = edge.from.y + fromH / 2;
        const ty = edge.to.y - toH / 2;
        return (
          maxX >= minWorldX &&
          minX <= maxWorldX &&
          ty >= minWorldY &&
          sy <= maxWorldY
        );
      }
      const sx = edge.from.x + fromW;
      const tx = edge.to.x;
      const minY = Math.min(edge.from.y, edge.to.y);
      const maxY = Math.max(edge.from.y, edge.to.y);
      return (
        tx >= minWorldX &&
        sx <= maxWorldX &&
        maxY >= minWorldY &&
        minY <= maxWorldY
      );
    });

    return { visibleNodes: nodesInView, visibleEdges: edgesInView };
  }, [
    layout.orientation,
    layout.nodes,
    layout.edges,
    nodeW,
    nodeH,
    pan.x,
    pan.y,
    zoom,
    viewportSize.w,
    viewportSize.h,
    selectedFile,
    activeChatFile,
  ]);

  if (loading && layout.nodes.length === 0) {
    return (
      <div className="bb-tl-tree">
        <div className="bb-tl-empty">
          <ProgressIndicator variant="circular" size="md" ariaLabel="Loading timeline" />
          <span>Loading timeline...</span>
        </div>
      </div>
    );
  }

  if (layout.nodes.length === 0) {
    return (
      <div className="bb-tl-tree">
        <div className="bb-tl-empty">
          <Icon name="timeline" size={28} />
          <span>{error || (messageTimeline ? 'No messages in the current chat yet.' : `No saved timelines found for ${characterName} yet.`)}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="bb-tl-tree">
      <div
        ref={viewportRef}
        className={[
          'bb-tl-viewport',
          gridVisible ? 'is-grid-visible' : '',
          isPanning ? 'is-panning' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        style={
          gridVisible
            ? {
                backgroundPosition: `${Math.round(cameraStateRef.current.x)}px ${Math.round(
                  cameraStateRef.current.y,
                )}px`,
              }
            : undefined
        }
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <div
          ref={worldRef}
          className="bb-tl-tree__world"
          style={{
            transform: `translate(${cameraStateRef.current.x}px, ${cameraStateRef.current.y}px) scale(${cameraStateRef.current.zoom})`,
          }}
        >
          <svg className="bb-tl-tree__edges" width="1" height="1">
            {visibleEdges.map((edge) => {
              let d;
              const fromW = edge.from.width || nodeW;
              const fromH = edge.from.height || nodeH;
              const toW = edge.to.width || nodeW;
              const toH = edge.to.height || nodeH;
              if (layout.orientation === 'vertical') {
                const sx = edge.from.x + fromW / 2;
                const sy = edge.from.y + fromH / 2;
                const tx = edge.to.x + toW / 2;
                const ty = edge.to.y - toH / 2;
                const midY = Math.max(22, (ty - sy) / 2);
                d = `M ${sx} ${sy} C ${sx} ${sy + midY}, ${tx} ${ty - midY}, ${tx} ${ty}`;
              } else {
                const sx = edge.from.x + fromW;
                const sy = edge.from.y;
                const tx = edge.to.x;
                const ty = edge.to.y;
                const mid = Math.max(28, (tx - sx) / 2);
                d = `M ${sx} ${sy} C ${sx + mid} ${sy}, ${tx - mid} ${ty}, ${tx} ${ty}`;
              }
              const isSelectedPath = highlightedEdgeIds.has(edge.id);
              const isActiveFamily =
                messageTimeline ? edge.from.active && edge.to.active : activeRootFile && edge.rootFile === activeRootFile;
              const famColor = messageTimeline ? 'var(--md-sys-color-primary)' : familyColorFor(edge.familyIndex);

              return (
                <g key={edge.id} style={{ '--bb-tl-family-color': famColor }}>
                  {isSelectedPath && (
                    <path d={d} className="bb-tl-tree__edge-glow" />
                  )}
                  <path
                    d={d}
                    className={`bb-tl-tree__edge ${
                      isActiveFamily ? 'is-active-family' : ''
                    } ${isSelectedPath ? 'is-selected-path' : ''}`.trim()}
                  />
                </g>
              );
            })}
          </svg>

          {visibleNodes.map((node) => (
            <TimelineNodeCard
              key={node.fileName}
              node={node}
              nodeHeight={nodeH}
              isVertical={layout.orientation === 'vertical'}
              isCurrent={node.active || node.fileName === activeChatFile}
              isSelected={node.fileName === selectedFile}
              characterName={characterName}
              characterAvatarUrl={characterAvatarUrl}
              characterInitials={characterInitials}
              defaultPersonaName={defaultPersonaName}
              defaultPersonaAvatarUrl={defaultPersonaAvatarUrl}
              onClickNode={handleNodeClick}
              onDoubleClickNode={handleNodeDoubleClick}
              onToggleChain={handleToggleChain}
              getNodeMenuItems={getNodeMenuItems}
            />
          ))}
        {!isCompactPreview && selectedNode && !selectedNode.isCollapsedChain && previewMessage && (
          <div
            ref={previewAnchorRef}
            className="bb-tl-preview-anchor"
            style={{
              left: `${Math.round(selectedNode.x + (selectedNode.width || nodeW) + PREVIEW_GAP_X)}px`,
              top: `${Math.round(selectedNode.y - (selectedNode.height || nodeH) / 2)}px`,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bb-tl-preview-anchor__slot">
              <PearlescentShader
                variant="last-message"
                shaderStyle={shaderStyle}
                intensity={shaderIntensity}
                speed={0.283}
                lowGpu={lowGpu}
              >
                <div
                  ref={previewScrollRef}
                  className="bb-tl-preview-anchor__scroll bb-scrollbar--hidden"
                >
                  <ChatMessageCard
                    message={previewMessage}
                    isLast={true}
                    dimmed={false}
                    userName={selectedNode.personaName || defaultPersonaName}
                    userAvatarUrl={
                      selectedNode.personaAvatarMissing
                        ? null
                        : selectedNode.personaAvatarUrl || defaultPersonaAvatarUrl
                    }
                    charName={characterName}
                    charAvatarUrl={characterAvatarUrl}
                    charInitials={characterInitials}
                  />
                </div>
              </PearlescentShader>
              <ScrollIndicator
                scrollRef={previewScrollRef}
                className="bb-scroll-indicator--panel bb-scroll-indicator--tl-preview"
              />
            </div>

            {messageTimeline && (
              <div className="bb-tl-preview-footer">
                <div className="bb-tl-preview-footer__meta">
                  <span className="bb-tl-node__root-pill">#{selectedNode.index + 1}</span>
                  {selectedNode.isFork && (
                    <span className="bb-tl-node__branch-pill">
                      Swipe {selectedNode.swipeId + 1}
                    </span>
                  )}
                  <span
                    className={
                      selectedNode.active
                        ? 'bb-tl-node__active-dot'
                        : 'bb-tl-preview-footer__status'
                    }
                  >
                    {selectedNode.active ? 'Active path' : 'Saved branch'}
                  </span>
                  <span className="bb-tl-preview-footer__hint">
                    Double-click node or press Enter
                  </span>
                </div>

                <div className="bb-tl-preview-footer__actions">
                  {onManageCheckpoint && (() => {
                    const selectedCp =
                      selectedNode.checkpoint || selectedNode.message?.checkpoint || null;
                    const msgNum = Number(selectedNode.index || 0) + 1;
                    return (
                      <Button
                        variant="b2"
                        size="sm"
                        icon={selectedCp ? 'flag' : 'flagOutline'}
                        active={Boolean(selectedCp)}
                        title={
                          selectedCp
                            ? `Edit checkpoint "${selectedCp.label}"`
                            : 'Set checkpoint on this message'
                        }
                        onClick={() =>
                          onManageCheckpoint(
                            selectedCp
                              ? {
                                  action: 'open-rename',
                                  nodeId: selectedNode.id,
                                  messageIndex: selectedNode.index,
                                  swipeId: selectedNode.swipeId,
                                  checkpoint: selectedCp,
                                  defaultLabel: `Checkpoint #${msgNum}`,
                                }
                              : {
                                  action: 'set',
                                  nodeId: selectedNode.id,
                                  messageIndex: selectedNode.index,
                                  swipeId: selectedNode.swipeId,
                                  defaultLabel: `Checkpoint #${msgNum}`,
                                },
                          )
                        }
                      >
                        {selectedCp ? 'Edit Checkpoint' : 'Checkpoint'}
                      </Button>
                    );
                  })()}

                  <Button
                    variant="b1"
                    size="sm"
                    emphasis="filled"
                    icon="comments"
                    iconRight="chevronRight"
                    onClick={() => onSelectChatFile?.(selectedNode.id)}
                  >
                    Jump to Message
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

        <div className="bb-tl-bottom-dock">
          <FloatingPalette
            role="toolbar"
            ariaLabel="Timeline Canvas Toolbar"
            className="bb-tl-tools-palette"
          >
            <FloatingPaletteButton
              icon="zoomOut"
              title="Zoom out (−)"
              ariaLabel="Zoom out"
              onClick={() =>
                zoomAroundViewportCenter(cameraStateRef.current.zoom - 0.15)
              }
            />
            <FloatingPaletteButton
              mono
              title="Reset zoom to 100%"
              onClick={() => zoomAroundViewportCenter(1)}
            >
              {Math.round(zoom * 100)}%
            </FloatingPaletteButton>
            <FloatingPaletteButton
              icon="zoomIn"
              title="Zoom in (+)"
              ariaLabel="Zoom in"
              onClick={() =>
                zoomAroundViewportCenter(cameraStateRef.current.zoom + 0.15)
              }
            />

            <FloatingPaletteDivider />

            <FloatingPaletteButton
              icon="expand"
              title="Fit whole timeline (0)"
              ariaLabel="Fit whole timeline"
              onClick={handleFitAll}
            />
            <FloatingPaletteButton
              icon="grid"
              active={gridVisible}
              title="Toggle grid"
              ariaLabel="Toggle grid"
              onClick={handleToggleGrid}
            />
            {messageTimeline && layout.collapsibleChainCount > 0 && (
              <FloatingPaletteButton
                icon={allChainsExpanded ? 'unfoldLess' : 'unfoldMore'}
                active={allChainsExpanded}
                title={
                  allChainsExpanded
                    ? 'Collapse linear chains without forks'
                    : `Expand all ${layout.collapsibleChainCount} collapsed ${
                        layout.collapsibleChainCount === 1 ? 'chain' : 'chains'
                      }`
                }
                ariaLabel={
                  allChainsExpanded
                    ? 'Collapse linear chains'
                    : 'Expand all collapsed chains'
                }
                onClick={handleToggleAllChains}
              />
            )}
            {activeNode && (
              <FloatingPaletteButton
                icon="crosshairs"
                active={selectedFile === activeNode.fileName}
                title={
                  messageTimeline
                    ? 'Focus current active message (F)'
                    : 'Focus current chat (F)'
                }
                ariaLabel={
                  messageTimeline ? 'Focus current active message' : 'Focus current chat'
                }
                onClick={handleFocusCurrentChat}
              />
            )}
            {latestNode && (
              <FloatingPaletteButton
                icon="history"
                active={selectedFile === latestNode.fileName}
                title={`Focus latest ${messageTimeline ? 'message' : 'chat'} (L)`}
                ariaLabel={messageTimeline ? 'Focus latest message' : 'Focus latest chat with this character'}
                onClick={handleFocusLatestChat}
              />
            )}
            {longestNode && (
              <FloatingPaletteButton
                icon="farthest"
                active={selectedFile === longestNode.fileName}
                title={`Focus farthest ${messageTimeline ? 'message' : 'chat'} (M)`}
                ariaLabel={messageTimeline ? 'Focus farthest message' : 'Focus longest chat with most messages'}
                onClick={handleFocusLongestChat}
              />
            )}
            {(onRemoveDuplicateBranches || onCleanDeadEndBranches) && chats.length >= 2 && (
              <>
                <FloatingPaletteDivider />
                {onRemoveDuplicateBranches && (
                  <FloatingPaletteButton
                    icon="deduplicate"
                    disabled={busyBulkAction}
                    title="Remove duplicate branches across all timelines"
                    ariaLabel="Remove duplicate branches"
                    onClick={() => onRemoveDuplicateBranches({ rootFile: null })}
                  />
                )}
                {onCleanDeadEndBranches && (
                  <FloatingPaletteButton
                    icon="cleanBranches"
                    disabled={busyBulkAction}
                    title="Clean abandoned dead-end leaf branches"
                    ariaLabel="Clean dead-end branches"
                    onClick={() => onCleanDeadEndBranches({ rootFile: null })}
                  />
                )}
              </>
            )}
          </FloatingPalette>

          {activeTimelineSequence.length > 0 && (
            <FloatingPalette
              role="navigation"
              ariaLabel={messageTimeline ? 'Timeline Message Stepper' : 'Timeline Chat Stepper'}
              className="bb-tl-bottom-nav"
            >
              <FloatingPaletteButton
                icon="chevronLeft"
                disabled={activeTimelineSequence.length <= 1}
                title={messageTimeline ? 'Previous message ([)' : 'Previous chat in active timeline ([)'}
                onClick={() => stepTimelineChat(-1)}
              >
                Prev
              </FloatingPaletteButton>
              <FloatingPaletteReadout
                title={
                  messageTimeline
                    ? `Message ${currentStepIndex + 1} of ${activeTimelineSequence.length}`
                    : `Timeline "${
                        activeTimelineSequence[0]?.baseTitle ||
                        activeTimelineSequence[0]?.fileName ||
                        ''
                      }" — chat ${currentStepIndex + 1} of ${activeTimelineSequence.length}`
                }
              >
                {currentStepIndex + 1} / {activeTimelineSequence.length}
              </FloatingPaletteReadout>
              <FloatingPaletteButton
                iconRight="chevronRight"
                disabled={activeTimelineSequence.length <= 1}
                title={messageTimeline ? 'Next message (])' : 'Next chat in active timeline (])'}
                onClick={() => stepTimelineChat(1)}
              >
                Next
              </FloatingPaletteButton>
            </FloatingPalette>
          )}
        </div>

        <TimelineMinimap
          ref={minimapRef}
          layout={layout}
          nodeWidth={nodeW}
          nodeHeight={nodeH}
          panX={pan.x}
          panY={pan.y}
          zoom={zoom}
          viewportWidth={viewportSize.w}
          viewportHeight={viewportSize.h}
          activeChatFile={activeChatFile}
          selectedFile={selectedFile}
          activeRootFile={selectedNode?.rootFile || activeRootFile}
          onFocusFamily={handleFocusFamily}
          onCenterWorldPoint={handleCenterWorldPoint}
        />
      </div>

      {isCompactPreview && (
        <BottomSheet
          open={Boolean(selectedNode)}
          onClose={() => setSelectedFile('')}
          icon="codeBranch"
          title={
            messageTimeline && selectedNode ? `Message #${selectedNode.index + 1} · ${selectedNode.baseTitle}` : selectedNode
              ? selectedNode.branchLabel
                ? `${selectedNode.branchLabel} · ${selectedNode.baseTitle || selectedNode.fileName}`
                : `Main · ${selectedNode.baseTitle || selectedNode.fileName}`
              : 'Branch Preview'
          }
          subtitle={
            messageTimeline && selectedNode ? `${selectedNode.isFork ? `Swipe ${selectedNode.swipeId + 1} · ` : ''}${selectedNode.active ? 'Active path' : 'Saved continuation'}` : selectedNode
              ? `${selectedNode.messageCount || 0} messages · ${formatShortDate(selectedNode)}${
                  selectedNode.fileName === activeChatFile ? ' · Active chat' : ''
                }`
              : ''
          }
          maxWidth={680}
          maxHeight="min(74dvh, calc(var(--bb-visual-viewport-height, 100dvh) - 64px))"
          bodyClassName="bb-tl-sheet-preview__body"
          footer={
            selectedNode ? (
              <div className="bb-tl-sheet-preview__footer">
                {activeTimelineSequence.length > 1 ? (
                  <div className="bb-tl-sheet-preview__stepper">
                    <Button
                      variant="b2"
                      size="sm"
                      icon="chevronLeft"
                      title={messageTimeline ? 'Previous message' : 'Previous branch in family'}
                      aria-label={messageTimeline ? 'Previous message' : 'Previous branch'}
                      onClick={() => stepTimelineChat(-1)}
                    >
                      Prev
                    </Button>
                    <span className="bb-tl-sheet-preview__step-readout">
                      {currentStepIndex + 1} / {activeTimelineSequence.length}
                    </span>
                    <Button
                      variant="b2"
                      size="sm"
                      iconRight="chevronRight"
                      title={messageTimeline ? 'Next message' : 'Next branch in family'}
                      aria-label={messageTimeline ? 'Next message' : 'Next branch'}
                      onClick={() => stepTimelineChat(1)}
                    >
                      Next
                    </Button>
                  </div>
                ) : (
                  <span />
                )}

                <div className="bb-tl-sheet-preview__actions">
                  {messageTimeline && onManageCheckpoint && (() => {
                    const selectedCp =
                      selectedNode.checkpoint || selectedNode.message?.checkpoint || null;
                    const msgNum = Number(selectedNode.index || 0) + 1;
                    return (
                      <Button
                        variant="b2"
                        size="sm"
                        icon={selectedCp ? 'flag' : 'flagOutline'}
                        active={Boolean(selectedCp)}
                        onClick={() =>
                          onManageCheckpoint(
                            selectedCp
                              ? {
                                  action: 'open-rename',
                                  nodeId: selectedNode.id,
                                  messageIndex: selectedNode.index,
                                  swipeId: selectedNode.swipeId,
                                  checkpoint: selectedCp,
                                  defaultLabel: `Checkpoint #${msgNum}`,
                                }
                              : {
                                  action: 'set',
                                  nodeId: selectedNode.id,
                                  messageIndex: selectedNode.index,
                                  swipeId: selectedNode.swipeId,
                                  defaultLabel: `Checkpoint #${msgNum}`,
                                },
                          )
                        }
                      >
                        {selectedCp ? 'Edit Checkpoint' : 'Checkpoint'}
                      </Button>
                    );
                  })()}
                  <Button
                    variant="b2"
                    size="sm"
                    onClick={() => setSelectedFile('')}
                  >
                    Close
                  </Button>
                  <Button
                    variant="b1"
                    size="sm"
                    emphasis="filled"
                    icon="comments"
                    onClick={() => {
                      const targetFile = selectedNode.fileName;
                      setSelectedFile('');
                      onSelectChatFile?.(targetFile);
                    }}
                  >
                    {messageTimeline ? 'Jump to Message' : 'Open Chat'}
                  </Button>
                </div>
              </div>
            ) : null
          }
        >
          {selectedNode && previewMessage ? (
            <div className="bb-tl-sheet-preview__card">
              <PearlescentShader
                variant="last-message"
                shaderStyle={shaderStyle}
                intensity={shaderIntensity}
                speed={0.283}
                lowGpu={lowGpu}
              >
                <ChatMessageCard
                  message={previewMessage}
                  isLast={true}
                  dimmed={false}
                  userName={selectedNode.personaName || defaultPersonaName}
                  userAvatarUrl={
                    selectedNode.personaAvatarMissing
                      ? null
                      : selectedNode.personaAvatarUrl || defaultPersonaAvatarUrl
                  }
                  charName={characterName}
                  charAvatarUrl={characterAvatarUrl}
                  charInitials={characterInitials}
                />
              </PearlescentShader>
            </div>
          ) : (
            <div className="bb-tl-sheet-preview__empty">
              No messages in this branch yet.
            </div>
          )}
        </BottomSheet>
      )}

      <Modal
        open={Boolean(nodeDeleteConfirm)}
        onClose={() => !deletingNode && setNodeDeleteConfirm(null)}
        title="Delete Branch"
        subtitle="This action permanently deletes the .jsonl chat file"
        icon="trash"
        width={420}
        footer={
          <>
            <Button
              variant="b1"
              emphasis="outlined"
              disabled={deletingNode}
              onClick={() => setNodeDeleteConfirm(null)}
            >
              Cancel
            </Button>
            <Button
              variant="b4"
              icon="trash"
              disabled={deletingNode}
              onClick={handleConfirmDeleteNode}
            >
              {deletingNode ? 'Deleting...' : 'Delete Branch'}
            </Button>
          </>
        }
      >
        {nodeDeleteConfirm && (
          <div className="bb-unsaved-modal__message">
            Permanently delete branch{' '}
            <strong>
              &ldquo;{nodeDeleteConfirm.fileName.replace(/\.jsonl$/i, '')}&rdquo;
            </strong>
            ? A rotating safety backup is saved automatically.
          </div>
        )}
      </Modal>
    </div>
  );
}




