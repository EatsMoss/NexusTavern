import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  BACKDROP_BLEND_MODE_OPTIONS,
  buildLinearPreviewGradientCss,
  distributeBackdropGradientStops,
  normalizeBackdropGradient,
  resizeBackdropGradientStops,
  reverseBackdropGradientStops,
} from '@core/customization/stageBackdropMath.js';
import { hexToRgba } from '@core/customization/paletteEngine.js';
import { Button } from '@ui/atoms/Button/Button.jsx';
import { Tooltip } from '@ui/atoms/Tooltip/Tooltip.jsx';
import { ToggleGroup } from '@ui/molecules/ToggleGroup/ToggleGroup.jsx';
import { Slider } from '@ui/molecules/Slider/Slider.jsx';
import { ColorField } from '@ui/molecules/ColorField/ColorField.jsx';
import { Dropdown } from '@ui/molecules/Dropdown/Dropdown.jsx';
import { GradientTrack } from './GradientTrack.jsx';
import './GradientStopsEditor.css';

const COUNT_OPTIONS = [
  { value: '2', label: '2' },
  { value: '3', label: '3' },
  { value: '4', label: '4' },
  { value: '5', label: '5' },
  { value: '6', label: '6' },
];

const SHAPE_OPTIONS = [
  { value: 'linear', label: 'Linear' },
  { value: 'radial', label: 'Radial (Edges)' },
];

const DIRECTION_PRESETS = [
  { angle: 180, label: '↓ Bottom', title: 'Fade toward bottom (180°)' },
  { angle: 0, label: '↑ Top', title: 'Fade toward top (0°)' },
  { angle: 90, label: '→ Right', title: 'Fade toward right (90°)' },
  { angle: 270, label: '← Left', title: 'Fade toward left (270°)' },
  { angle: 135, label: '↘ Diagonal', title: 'Diagonal top-left to bottom-right (135°)' },
];

export function GradientStopsEditor({
  value,
  onChange,
  swatches,
  fallbackColor = '#111115',
  blendModeOptions = BACKDROP_BLEND_MODE_OPTIONS,
  disabled = false,
  className = '',
}) {
  const grad = useMemo(() => normalizeBackdropGradient(value), [value]);
  const stops = grad.stops;

  const [selectedStopId, setSelectedStopId] = useState(
    () => stops[stops.length - 1]?.id || stops[0]?.id,
  );

  useEffect(() => {
    if (!stops.some((s) => s.id === selectedStopId)) {
      setSelectedStopId(stops[stops.length - 1]?.id || stops[0]?.id || '');
    }
  }, [stops, selectedStopId]);

  const activeStopIndex = useMemo(() => {
    const idx = stops.findIndex((s) => s.id === selectedStopId);
    return idx >= 0 ? idx : 0;
  }, [stops, selectedStopId]);

  const activeStop = stops[activeStopIndex] || stops[0];

  const emitPatch = useCallback(
    (patch) => {
      if (disabled) return;
      onChange?.(normalizeBackdropGradient({ ...grad, ...patch }));
    },
    [disabled, grad, onChange],
  );

  const patchStopById = useCallback(
    (targetId, stopPatch) => {
      if (disabled) return;
      emitPatch({
        stops: stops.map((st) => (st.id === targetId ? { ...st, ...stopPatch } : st)),
      });
    },
    [disabled, stops, emitPatch],
  );

  const handleAddStopAt = useCallback(
    (position) => {
      const newId = `stop-${Date.now().toString(36)}`;
      const nextStops = [
        ...stops,
        {
          id: newId,
          color: activeStop?.color || fallbackColor,
          opacity: activeStop?.opacity ?? 80,
          position,
        },
      ];
      setSelectedStopId(newId);
      emitPatch({ stops: nextStops });
    },
    [stops, activeStop, fallbackColor, emitPatch],
  );

  const previewCss = useMemo(
    () => buildLinearPreviewGradientCss(stops, grad.spread),
    [stops, grad.spread],
  );
  const sortedStops = useMemo(
    () => [...stops].sort((a, b) => a.position - b.position),
    [stops],
  );

  return (
    <div className={`bb-grad-editor ${className}`.trim()}>
      <div className="bb-grad-editor__bar-head">
        <span className="bb-grad-editor__bar-label">Color Stops</span>
        <div className="bb-grad-editor__bar-actions">
          <ToggleGroup
            size="sm"
            value={String(stops.length)}
            onChange={(raw) =>
              emitPatch({ stops: resizeBackdropGradientStops(stops, Number(raw), fallbackColor) })
            }
            options={COUNT_OPTIONS}
            disabled={disabled}
          />
          <Tooltip content="Space color stops evenly across 0% – 100%">
            <Button
              variant="b2"
              size="sm"
              icon="sliders"
              disabled={disabled}
              onClick={() => emitPatch({ stops: distributeBackdropGradientStops(stops) })}
            >
              Distribute
            </Button>
          </Tooltip>
          <Tooltip content="Reverse stop order along gradient">
            <Button
              variant="b2"
              size="sm"
              icon="refresh"
              disabled={disabled}
              onClick={() => emitPatch({ stops: reverseBackdropGradientStops(stops) })}
            >
              Reverse
            </Button>
          </Tooltip>
        </div>
      </div>

      <GradientTrack
        stops={stops}
        sortedStops={sortedStops}
        activeStopId={activeStop?.id}
        previewCss={previewCss}
        fallbackColor={fallbackColor}
        disabled={disabled}
        onSelectStop={setSelectedStopId}
        onAddStopAtPosition={handleAddStopAt}
        onMoveStop={(id, position) => patchStopById(id, { position })}
      />

      {activeStop && (
        <div className="bb-grad-editor__stop-card">
          <div className="bb-grad-editor__stop-tabs">
            <div className="bb-grad-editor__stop-pills" role="tablist" aria-label="Select gradient stop">
              {sortedStops.map((st, idx) => {
                const selected = st.id === activeStop.id;
                return (
                  <button
                    key={st.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    className={`bb-grad-editor__stop-pill ${selected ? 'is-active' : ''}`.trim()}
                    onClick={() => setSelectedStopId(st.id)}
                  >
                    <span
                      className="bb-grad-editor__stop-dot"
                      style={{ backgroundColor: hexToRgba(st.color, st.opacity / 100) }}
                    />
                    <span>
                      #{idx + 1} · {Math.round(st.position)}%
                    </span>
                  </button>
                );
              })}
            </div>

            {stops.length > 2 && (
              <Button
                variant="b4"
                size="sm"
                icon="trash"
                disabled={disabled}
                title="Remove selected color stop"
                onClick={() => emitPatch({ stops: stops.filter((s) => s.id !== activeStop.id) })}
              >
                Remove
              </Button>
            )}
          </div>

          <ColorField
            label="Stop Color"
            description="Hue & tone for the selected gradient point"
            value={activeStop.color}
            defaultValue={fallbackColor}
            swatches={swatches}
            disabled={disabled}
            onChange={(color) => patchStopById(activeStop.id, { color })}
          />

          <Slider
            variant="flat"
            label="Stop Opacity"
            value={activeStop.opacity}
            min={0}
            max={100}
            defaultValue={activeStopIndex === 0 ? 0 : 92}
            unit="%"
            disabled={disabled}
            onChange={(opacity) => patchStopById(activeStop.id, { opacity })}
          />

          <Slider
            variant="flat"
            label="Stop Position"
            value={Math.round(activeStop.position)}
            min={0}
            max={100}
            defaultValue={activeStopIndex === 0 ? 35 : 100}
            unit="%"
            disabled={disabled}
            onChange={(position) => patchStopById(activeStop.id, { position })}
          />
        </div>
      )}

      <div className="bb-grad-editor__dir-row">
        <span className="bb-grad-editor__bar-label">Gradient Direction</span>
        <ToggleGroup
          size="sm"
          value={grad.shape}
          onChange={(shape) => emitPatch({ shape })}
          options={SHAPE_OPTIONS}
          disabled={disabled}
        />
      </div>

      {grad.shape === 'linear' && (
        <>
          <div className="bb-grad-editor__presets">
            {DIRECTION_PRESETS.map((preset) => (
              <Button
                key={preset.angle}
                variant={grad.angle === preset.angle ? 'b1' : 'b2'}
                emphasis={grad.angle === preset.angle ? 'tonal' : undefined}
                size="sm"
                title={preset.title}
                disabled={disabled}
                onClick={() => emitPatch({ angle: preset.angle })}
              >
                {preset.label}
              </Button>
            ))}
          </div>

          <Slider
            variant="flat"
            label="Direction Angle"
            value={grad.angle}
            min={0}
            max={360}
            defaultValue={180}
            unit="°"
            disabled={disabled}
            onChange={(angle) => emitPatch({ angle })}
          />
        </>
      )}

      <Slider
        variant="flat"
        label="Gradient Spread"
        description="Positive tightens edge coverage inward; negative softens & widens transition"
        value={grad.spread}
        min={-50}
        max={50}
        defaultValue={0}
        unit="%"
        disabled={disabled}
        onChange={(spread) => emitPatch({ spread })}
      />

      <Slider
        variant="flat"
        label="Gradient Layer Opacity"
        value={grad.opacity}
        min={0}
        max={100}
        defaultValue={85}
        unit="%"
        disabled={disabled}
        onChange={(opacity) => emitPatch({ opacity })}
      />

      <div className="bb-grad-editor__blend-row">
        <div className="bb-grad-editor__blend-label">
          <span className="bb-grad-editor__blend-title">Blend Mode</span>
          <span className="bb-grad-editor__blend-desc">
            Optical compositing over the background image
          </span>
        </div>
        <Dropdown
          options={blendModeOptions}
          value={grad.blendMode}
          onChange={(blendMode) => emitPatch({ blendMode })}
          allowStars={false}
          searchable={false}
          disabled={disabled}
        />
      </div>
    </div>
  );
}
