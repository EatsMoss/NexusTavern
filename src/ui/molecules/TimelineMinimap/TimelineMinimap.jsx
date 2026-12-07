import React, {
  forwardRef,
  useState,
  useRef,
  useMemo,
  useImperativeHandle,
  useCallback,
  useEffect,
} from 'react';
import { familyColorFor } from '@core/chats/timelineForest.js';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { Tooltip } from '../../atoms/Tooltip/Tooltip.jsx';
import { CornerResizeHandle } from '../../atoms/CornerResizeHandle/CornerResizeHandle.jsx';
import {
  MINIMAP_DEFAULT_WIDTH,
  MINIMAP_MIN_WIDTH,
  MINIMAP_MIN_STAGE_HEIGHT,
  MINIMAP_CHROME_PAD_Y,
  resolveClampedMinimapDimensions,
} from '../../atoms/CornerResizeHandle/cornerResizeMath.js';
import './TimelineMinimap.css';

const MINIMAP_SIZE_STORAGE_KEY = 'bb_tl_minimap_size_v1';

function readStoredMinimapSize() {
  if (typeof window === 'undefined') {
    return { width: MINIMAP_DEFAULT_WIDTH, stageHeight: null };
  }
  try {
    const raw = window.localStorage.getItem(MINIMAP_SIZE_STORAGE_KEY);
    if (!raw) return { width: MINIMAP_DEFAULT_WIDTH, stageHeight: null };
    const parsed = JSON.parse(raw);
    const w = Number(parsed?.width);
    const sh = parsed?.stageHeight === null ? null : Number(parsed?.stageHeight);
    return {
      width: Number.isFinite(w) && w > 0 ? w : MINIMAP_DEFAULT_WIDTH,
      stageHeight: sh !== null && Number.isFinite(sh) && sh > 0 ? sh : null,
    };
  } catch {
    return { width: MINIMAP_DEFAULT_WIDTH, stageHeight: null };
  }
}

function writeStoredMinimapSize(nextSize) {
  if (typeof window === 'undefined') return;
  try {
    if (!nextSize || (nextSize.width === MINIMAP_DEFAULT_WIDTH && nextSize.stageHeight === null)) {
      window.localStorage.removeItem(MINIMAP_SIZE_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(MINIMAP_SIZE_STORAGE_KEY, JSON.stringify(nextSize));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * TimelineMinimap — M3 overview frame displaying simplified color-coded branching
 * and relative length of every timeline in the forest.
 * - Clicking a colored timeline centers & fits that entire timeline on the canvas.
 * - Clicking empty space pans the camera to that world coordinate.
 */
export const TimelineMinimap = forwardRef(function TimelineMinimap(
  {
    layout,
    nodeWidth = 264,
    nodeHeight = 84,
    panX = 0,
    panY = 0,
    zoom = 1,
    viewportWidth = 1280,
    viewportHeight = 800,
    activeChatFile = '',
    selectedFile = '',
    activeRootFile = '',
    onFocusFamily,
    onCenterWorldPoint,
  },
  ref,
) {
  const vpRectRef = useRef(null);
  const svgRef = useRef(null);
  const [hoveredRootFile, setHoveredRootFile] = useState('');
  const [collapsed, setCollapsed] = useState(false);
  const [customSize, setCustomSize] = useState(readStoredMinimapSize);

  const worldW = Math.max(400, layout?.bounds?.w || 400);
  const worldH = Math.max(240, layout?.bounds?.h || 240);

  const dims = useMemo(
    () =>
      resolveClampedMinimapDimensions({
        width: customSize.width,
        stageHeight: customSize.stageHeight,
        worldW,
        worldH,
        viewportWidth,
        viewportHeight,
      }),
    [customSize.width, customSize.stageHeight, worldW, worldH, viewportWidth, viewportHeight],
  );

  const stageW = dims.stageW;
  const stageH = dims.stageH;

  const handleResizeMinimap = useCallback((nextBox) => {
    const next = {
      width: nextBox.width,
      stageHeight: nextBox.height,
    };
    setCustomSize(next);
  }, []);

  const handleResizeMinimapEnd = useCallback((nextBox) => {
    const next = {
      width: nextBox.width,
      stageHeight: nextBox.height,
    };
    setCustomSize(next);
    writeStoredMinimapSize(next);
  }, []);

  const handleResetMinimapSize = useCallback(() => {
    const resetVal = { width: MINIMAP_DEFAULT_WIDTH, stageHeight: null };
    setCustomSize(resetVal);
    writeStoredMinimapSize(resetVal);
  }, []);

  const projection = useMemo(() => {
    const pad = 8;
    const availW = stageW - pad * 2;
    const availH = stageH - pad * 2;
    const scale = Math.min(availW / worldW, availH / worldH);
    const offsetX = (stageW - worldW * scale) / 2;
    const offsetY = (stageH - worldH * scale) / 2;
    return { scale, offsetX, offsetY };
  }, [worldW, worldH, stageW, stageH]);

  const families = useMemo(() => {
    const nodes = layout?.nodes || [];
    const edges = layout?.edges || [];
    if (nodes.length === 0) return [];

    let maxMsg = 1;
    for (let i = 0; i < nodes.length; i += 1) {
      const m = Number(nodes[i].messageCount) || 0;
      if (m > maxMsg) maxMsg = m;
    }

    const byRoot = new Map();
    for (let i = 0; i < nodes.length; i += 1) {
      const n = nodes[i];
      const key = n.rootFile || n.fileName;
      let fam = byRoot.get(key);
      if (!fam) {
        fam = {
          rootFile: key,
          familyIndex: n.familyIndex || 0,
          color:
            n.message || n.isCollapsedChain
              ? 'var(--md-sys-color-primary)'
              : familyColorFor(n.familyIndex || 0),
          title: n.timelineTitle || n.baseTitle || key.replace(/\.jsonl$/i, ''),
          nodes: [],
          edges: [],
          minX: Infinity,
          minY: Infinity,
          maxX: -Infinity,
          maxY: -Infinity,
          totalMessages: 0,
        };
        byRoot.set(key, fam);
      }
      const curW = n.width || nodeWidth;
      const curH = n.height || nodeHeight;
      fam.nodes.push(n);
      fam.totalMessages += n.isCollapsedChain
        ? Number(n.collapsedCount) || 0
        : n.message
          ? 1
          : Number(n.messageCount) || 0;
      fam.minX = Math.min(fam.minX, n.x);
      fam.maxX = Math.max(fam.maxX, n.x + curW);
      fam.minY = Math.min(fam.minY, n.y - curH / 2);
      fam.maxY = Math.max(fam.maxY, n.y + curH / 2);
    }

    for (let i = 0; i < edges.length; i += 1) {
      const e = edges[i];
      const fam = byRoot.get(e.rootFile);
      if (fam) fam.edges.push(e);
    }

    return Array.from(byRoot.values()).map((fam) => ({
      ...fam,
      maxMsg,
    }));
  }, [layout, nodeWidth, nodeHeight]);

  const syncViewportRect = useCallback(
    (curPanX, curPanY, curZoom, curVw, curVh) => {
      const el = vpRectRef.current;
      if (!el) return;
      const z = Math.max(0.05, Number(curZoom) || 1);
      const wx = -curPanX / z;
      const wy = -curPanY / z;
      const ww = (curVw || 1280) / z;
      const wh = (curVh || 800) / z;

      const rx = projection.offsetX + wx * projection.scale;
      const ry = projection.offsetY + wy * projection.scale;
      const rw = Math.max(8, ww * projection.scale);
      const rh = Math.max(6, wh * projection.scale);

      el.setAttribute('x', rx.toFixed(1));
      el.setAttribute('y', ry.toFixed(1));
      el.setAttribute('width', rw.toFixed(1));
      el.setAttribute('height', rh.toFixed(1));
    },
    [projection],
  );

  useImperativeHandle(
    ref,
    () => ({
      updateCamera(nextPanX, nextPanY, nextZoom, nextVw, nextVh) {
        syncViewportRect(nextPanX, nextPanY, nextZoom, nextVw, nextVh);
      },
    }),
    [syncViewportRect],
  );

  useEffect(() => {
    if (!collapsed) {
      syncViewportRect(panX, panY, zoom, viewportWidth, viewportHeight);
    }
  }, [panX, panY, zoom, viewportWidth, viewportHeight, collapsed, syncViewportRect]);

  const isMessageGraph = Boolean(
    layout?.nodes?.[0]?.message || layout?.nodes?.[0]?.isCollapsedChain,
  );
  const messageForkCount = useMemo(() => {
    if (!isMessageGraph) return 0;
    const nodes = layout?.nodes || [];
    let forks = 0;
    for (let i = 0; i < nodes.length; i += 1) {
      if ((nodes[i].children?.length || 0) > 1) forks += 1;
    }
    return forks;
  }, [isMessageGraph, layout]);

  const minimapDragRef = useRef(false);

  const centerFromMinimapClientPoint = useCallback(
    (clientX, clientY) => {
      if (!onCenterWorldPoint || !svgRef.current) return;
      const rect = svgRef.current.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const sx = ((clientX - rect.left) / rect.width) * stageW;
      const sy = ((clientY - rect.top) / rect.height) * stageH;
      const worldX = (sx - projection.offsetX) / projection.scale;
      const worldY = (sy - projection.offsetY) / projection.scale;
      onCenterWorldPoint(worldX, worldY);
    },
    [onCenterWorldPoint, stageW, stageH, projection],
  );

  const handleStageClick = useCallback(
    (e) => {
      centerFromMinimapClientPoint(e.clientX, e.clientY);
    },
    [centerFromMinimapClientPoint],
  );

  const handleStagePointerDown = useCallback(
    (e) => {
      if (!isMessageGraph || e.button !== 0) return;
      e.stopPropagation();
      minimapDragRef.current = true;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      centerFromMinimapClientPoint(e.clientX, e.clientY);
    },
    [isMessageGraph, centerFromMinimapClientPoint],
  );

  const handleStagePointerMove = useCallback(
    (e) => {
      if (!minimapDragRef.current) return;
      centerFromMinimapClientPoint(e.clientX, e.clientY);
    },
    [centerFromMinimapClientPoint],
  );

  const handleStagePointerUp = useCallback((e) => {
    if (!minimapDragRef.current) return;
    minimapDragRef.current = false;
    try {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    } catch {
      // ignore
    }
  }, []);

  if (!families.length) return null;

  const hoveredFam =
    !isMessageGraph && hoveredRootFile
      ? families.find((f) => f.rootFile === hoveredRootFile)
      : null;
  const totalMessageNodes = layout?.totalGraphMessages ?? layout?.nodes?.length ?? 0;

  return (
    <aside
      className={`bb-tl-minimap ${collapsed ? 'is-collapsed' : ''}`.trim()}
      style={collapsed ? undefined : { width: `${dims.width}px` }}
      aria-label="Timeline Overview Map"
      onPointerDown={(e) => e.stopPropagation()}
    >
      {!collapsed && (
        <CornerResizeHandle
          corner="top-left"
          width={dims.width}
          height={dims.stageH}
          minWidth={MINIMAP_MIN_WIDTH}
          maxWidth={dims.maxWidth}
          minHeight={MINIMAP_MIN_STAGE_HEIGHT}
          maxHeight={dims.maxStageHeight}
          formatReadout={({ width: w, height: h }) =>
            `${Math.round(w)} × ${Math.round(h + MINIMAP_CHROME_PAD_Y)} px`
          }
          title="Drag corner to resize overview map • Double-click to reset size"
          ariaLabel="Resize timeline overview map"
          onResize={handleResizeMinimap}
          onResizeEnd={handleResizeMinimapEnd}
          onReset={handleResetMinimapSize}
        />
      )}

      <div className="bb-tl-minimap__header">
        <span className="bb-tl-minimap__title">
          {hoveredFam ? (
            <>
              <span
                className="bb-tl-minimap__swatch"
                style={{ backgroundColor: hoveredFam.color }}
              />
              <span>
                {hoveredFam.title} ({hoveredFam.nodes.length})
              </span>
            </>
          ) : isMessageGraph ? (
            <span>
              Overview · {totalMessageNodes} {totalMessageNodes === 1 ? 'msg' : 'msgs'}
              {messageForkCount > 0
                ? ` · ${messageForkCount} ${messageForkCount === 1 ? 'fork' : 'forks'}`
                : ''}
            </span>
          ) : (
            <span>
              Overview · {families.length} {families.length === 1 ? 'line' : 'lines'}
            </span>
          )}
        </span>
        <Tooltip content={collapsed ? 'Expand timeline overview' : 'Collapse timeline overview'}>
          <button
            type="button"
            className="bb-tl-minimap__toggle"
            onClick={() => setCollapsed((v) => !v)}
          >
            <Icon name={collapsed ? 'expand' : 'chevronDown'} size={13} />
          </button>
        </Tooltip>
      </div>

      {!collapsed && (
        <div
          className="bb-tl-minimap__stage"
          onClick={isMessageGraph ? undefined : handleStageClick}
          onPointerDown={handleStagePointerDown}
          onPointerMove={handleStagePointerMove}
          onPointerUp={handleStagePointerUp}
          onPointerCancel={handleStagePointerUp}
        >
          <svg
            ref={svgRef}
            className={`bb-tl-minimap__svg ${hoveredRootFile ? 'has-hover' : ''}`.trim()}
            viewBox={`0 0 ${stageW} ${stageH}`}
          >
            {families.map((fam) => {
              const isHovered = hoveredRootFile === fam.rootFile;
              const isActive = activeRootFile === fam.rootFile;
              const bx = projection.offsetX + fam.minX * projection.scale - 3;
              const by = projection.offsetY + fam.minY * projection.scale - 3;
              const bw = Math.max(8, (fam.maxX - fam.minX) * projection.scale + 6);
              const bh = Math.max(6, (fam.maxY - fam.minY) * projection.scale + 6);

              const familyContent = (
                  <g
                    className={`bb-tl-minimap__family ${isHovered ? 'is-hovered' : ''} ${
                      isActive ? 'is-active' : ''
                    }`.trim()}
                    style={{ '--bb-tl-family-color': fam.color }}
                    onPointerEnter={
                      isMessageGraph ? undefined : () => setHoveredRootFile(fam.rootFile)
                    }
                    onPointerLeave={
                      isMessageGraph
                        ? undefined
                        : () =>
                            setHoveredRootFile((prev) => (prev === fam.rootFile ? '' : prev))
                    }
                    onClick={
                      isMessageGraph
                        ? undefined
                        : (e) => {
                            e.stopPropagation();
                            onFocusFamily?.(fam.rootFile);
                          }
                    }
                  >
                    {!isMessageGraph && (
                      <rect
                        x={bx}
                        y={by}
                        width={bw}
                        height={bh}
                        rx={3}
                        className="bb-tl-minimap__family-hit"
                      />
                    )}

                  {fam.edges.map((edge) => {
                    let pathD;
                    const fromW = edge.from.width || nodeWidth;
                    const fromH = edge.from.height || nodeHeight;
                    const toW = edge.to.width || nodeWidth;
                    const toH = edge.to.height || nodeHeight;
                    if (layout?.orientation === 'vertical') {
                      const sx =
                        projection.offsetX + (edge.from.x + fromW / 2) * projection.scale;
                      const sy =
                        projection.offsetY + (edge.from.y + fromH / 2) * projection.scale;
                      const tx =
                        projection.offsetX + (edge.to.x + toW / 2) * projection.scale;
                      const ty =
                        projection.offsetY + (edge.to.y - toH / 2) * projection.scale;
                      const midY = Math.max(2, (ty - sy) / 2);
                      pathD = `M ${sx.toFixed(1)} ${sy.toFixed(1)} C ${sx.toFixed(1)} ${(
                        sy + midY
                      ).toFixed(1)}, ${tx.toFixed(1)} ${(ty - midY).toFixed(1)}, ${tx.toFixed(
                        1,
                      )} ${ty.toFixed(1)}`;
                    } else {
                      const sx =
                        projection.offsetX + (edge.from.x + fromW) * projection.scale;
                      const sy = projection.offsetY + edge.from.y * projection.scale;
                      const tx = projection.offsetX + edge.to.x * projection.scale;
                      const ty = projection.offsetY + edge.to.y * projection.scale;
                      const mid = Math.max(2, (tx - sx) / 2);
                      pathD = `M ${sx.toFixed(1)} ${sy.toFixed(1)} C ${(sx + mid).toFixed(
                        1,
                      )} ${sy.toFixed(1)}, ${(tx - mid).toFixed(1)} ${ty.toFixed(
                        1,
                      )}, ${tx.toFixed(1)} ${ty.toFixed(1)}`;
                    }
                    return (
                      <path
                        key={edge.id}
                        d={pathD}
                        className="bb-tl-minimap__edge"
                      />
                    );
                  })}

                  {fam.nodes.map((n) => {
                    const curW = n.width || nodeWidth;
                    const curH = n.height || nodeHeight;
                    const nx = projection.offsetX + n.x * projection.scale;
                    const ny =
                      projection.offsetY + (n.y - curH / 2) * projection.scale;
                    const fullW = Math.max(4, curW * projection.scale);
                    const nh = Math.max(2.6, curH * projection.scale);
                    const msgRatio = Math.max(
                      0.35,
                      Math.min(1, (Number(n.messageCount) || 1) / fam.maxMsg),
                    );
                    const barW = n.message || n.isCollapsedChain ? fullW : Math.max(3, fullW * msgRatio);
                    const isCurrentOrSelected =
                      n.active || n.fileName === activeChatFile || n.fileName === selectedFile;

                  return (
                    <g key={n.fileName}>
                      <rect
                        x={nx}
                        y={ny}
                        width={fullW}
                        height={nh}
                        rx={1.5}
                        className="bb-tl-minimap__node-track"
                      />
                      <rect
                        x={nx}
                        y={ny}
                        width={barW}
                        height={nh}
                        rx={1.5}
                        className="bb-tl-minimap__node-bar"
                      />
                      {isCurrentOrSelected && (
                        <rect
                          x={nx - 1}
                          y={ny - 1}
                          width={fullW + 2}
                          height={nh + 2}
                          rx={2}
                          className="bb-tl-minimap__node-active-ring"
                        />
                      )}
                    </g>
                  );
                })}
                </g>
              );

              if (isMessageGraph) {
                return <React.Fragment key={fam.rootFile}>{familyContent}</React.Fragment>;
              }

              return (
                <Tooltip
                  key={fam.rootFile}
                  content={`${fam.title} — ${fam.nodes.length} branch${
                    fam.nodes.length === 1 ? '' : 'es'
                  }, ${fam.totalMessages} msgs (Click to center timeline)`}
                >
                  {familyContent}
                </Tooltip>
              );
            })}

            <rect
              ref={vpRectRef}
              x="0"
              y="0"
              width={stageW}
              height={stageH}
              rx={3}
              className="bb-tl-minimap__viewport"
            />
          </svg>
        </div>
      )}
    </aside>
  );
});
