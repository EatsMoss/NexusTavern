import React, { useState, useEffect, useMemo } from 'react';
import { buildTimelineEnterMapModel } from './timelineEnterMapMath.js';
import './TimelineEnterVisual.css';

export { buildTimelineEnterMapModel };

const DEMO_FALLBACK_CHATS = {
  main: [
    { fileName: 'Root.jsonl', messageCount: 24 },
    { fileName: 'Root - Branch #1.jsonl', parentChat: 'Root.jsonl', messageCount: 11 },
  ],
  branch: [
    { fileName: 'Root.jsonl', messageCount: 18 },
    { fileName: 'Root - Branch #1.jsonl', parentChat: 'Root.jsonl', messageCount: 14 },
    { fileName: 'Root - Branch #2.jsonl', parentChat: 'Root.jsonl', messageCount: 9 },
    { fileName: 'Root - Branch #3.jsonl', parentChat: 'Root - Branch #1.jsonl', messageCount: 22 },
  ],
};

/**
 * TimelineEnterVisual — M3 Simplified Real Timeline Map Atom (`118×52px`)
 * Renders the character's actual timeline graph (all branches already existing in place,
 * without drawing fake new branches) and smoothly pans/zooms the camera from a full-map
 * overview onto the real coordinates of `activeChatFile`.
 */
export function TimelineEnterVisual({
  chats = null,
  activeChatFile = '',
  loading = false,
  frameless = false,
  variant = 'main',
  replayKey = 0,
  className = '',
}) {
  const stageW = frameless ? 680 : 118;
  const stageH = frameless ? 124 : 52;

  const effectiveChats = useMemo(() => {
    if (Array.isArray(chats)) return chats;
    if (variant === 'intro') return [];
    return variant === 'branch' ? DEMO_FALLBACK_CHATS.branch : DEMO_FALLBACK_CHATS.main;
  }, [chats, variant]);

  const effectiveActiveFile =
    activeChatFile ||
    (!Array.isArray(chats)
      ? variant === 'branch'
        ? 'Root - Branch #3.jsonl'
        : variant === 'main'
          ? 'Root.jsonl'
          : ''
      : '');

  const mapModel = useMemo(
    () =>
      buildTimelineEnterMapModel({
        chats: effectiveChats,
        activeChatFile: effectiveActiveFile,
        stageWidth: stageW,
        stageHeight: stageH,
        loading,
      }),
    [effectiveChats, effectiveActiveFile, stageW, stageH, loading],
  );

  const cycleSignature = `${frameless ? 'wide' : 'chip'}::${mapModel.status}::${effectiveActiveFile}::${effectiveChats.length}::${replayKey}`;
  const [focusedSig, setFocusedSig] = useState('');
  const isFocused = focusedSig === cycleSignature;

  useEffect(() => {
    if (mapModel.status === 'loading') return undefined;
    const timer = setTimeout(() => {
      setFocusedSig(cycleSignature);
    }, 170);
    return () => clearTimeout(timer);
  }, [mapModel.status, cycleSignature]);

  const inactiveEdges = mapModel.edges.filter((e) => !e.isOnActivePath);
  const activeEdges = mapModel.edges.filter((e) => e.isOnActivePath);
  const inactiveNodes = mapModel.nodes.filter((n) => !n.isActive);
  const activeNode = mapModel.activeNode;
  const haloPad = frameless ? 6 : 3.5;
  const reticlePad = frameless ? 3.2 : 2;
  const dotR = frameless ? 2.4 : 1.65;

  return (
    <span
      className={[
        'bb-tl-enter-visual',
        frameless ? 'bb-tl-enter-visual--frameless' : '',
        `bb-tl-enter-visual--${mapModel.status}`,
        isFocused ? 'is-focused' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      aria-hidden="true"
    >
      <svg
        viewBox={`0 0 ${mapModel.stageWidth} ${mapModel.stageHeight}`}
        width={mapModel.stageWidth}
        height={mapModel.stageHeight}
        fill="none"
        preserveAspectRatio="xMidYMid meet"
        className="bb-tl-enter-visual__svg"
      >
        {mapModel.status !== 'loading' && (
          <g
            className="bb-tl-enter-visual__camera"
            style={{
              transform: isFocused ? mapModel.focusTransform : mapModel.overviewTransform,
            }}
          >
            {inactiveEdges.map((edge) => (
              <path
                key={edge.id}
                d={edge.d}
                className="bb-tl-enter-visual__edge bb-tl-enter-visual__edge--muted"
              />
            ))}

            {activeEdges.map((edge) => (
              <path
                key={edge.id}
                d={edge.d}
                className="bb-tl-enter-visual__edge bb-tl-enter-visual__edge--active"
              />
            ))}

            {inactiveNodes.map((node) => (
              <rect
                key={node.id}
                x={node.x}
                y={node.y}
                width={node.w}
                height={node.h}
                rx={node.h / 2}
                className={
                  node.isOnActivePath
                    ? 'bb-tl-enter-visual__node bb-tl-enter-visual__node--lineage'
                    : 'bb-tl-enter-visual__node bb-tl-enter-visual__node--muted'
                }
              />
            ))}

            {activeNode && (
              <g>
                <rect
                  x={activeNode.x - haloPad}
                  y={activeNode.y - haloPad}
                  width={activeNode.w + haloPad * 2}
                  height={activeNode.h + haloPad * 2}
                  rx={(activeNode.h + haloPad * 2) / 2}
                  className="bb-tl-enter-visual__active-halo"
                />
                <rect
                  x={activeNode.x - reticlePad}
                  y={activeNode.y - reticlePad}
                  width={activeNode.w + reticlePad * 2}
                  height={activeNode.h + reticlePad * 2}
                  rx={(activeNode.h + reticlePad * 2) / 2}
                  className="bb-tl-enter-visual__focus-reticle"
                />
                <rect
                  x={activeNode.x}
                  y={activeNode.y}
                  width={activeNode.w}
                  height={activeNode.h}
                  rx={activeNode.h / 2}
                  className="bb-tl-enter-visual__node bb-tl-enter-visual__node--active"
                />
                <circle
                  cx={
                    activeNode.x +
                    Math.min(activeNode.w - 4.5, Math.max(4.5, activeNode.w * 0.74))
                  }
                  cy={activeNode.cy}
                  r={dotR}
                  className="bb-tl-enter-visual__active-dot"
                />
              </g>
            )}
          </g>
        )}
      </svg>
    </span>
  );
}


