import React, { useState, useRef, useEffect, useLayoutEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useViewport } from '@core/hooks/useViewport.js';
import {
  MODEL_FAMILY_CATALOG,
  normalizePromptModelFilter,
  resolveCanonicalModelFamily,
  resolveFamilyDisplayMeta,
  resolvePromptModelFilterBadgeMeta,
  stripRoutePrefixFromModelId,
} from '@core/presets/promptModelFilter.js';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { Checkbox } from '../../atoms/Checkbox/Checkbox.jsx';
import { SearchInput } from '../../atoms/Input/Input.jsx';
import { ModelIcon } from '../../atoms/ModelIcon/ModelIcon.jsx';
import { OverlayScrollArea } from '../../atoms/OverlayScrollArea/OverlayScrollArea.jsx';
import { Tooltip } from '../../atoms/Tooltip/Tooltip.jsx';
import { FilterChipStrip } from '../FilterChipStrip/FilterChipStrip.jsx';
import { BottomSheet } from '../../organisms/BottomSheet/BottomSheet.jsx';
import '../Dropdown/Dropdown.css';
import './PromptModelScopePicker.css';

const PRIMARY_FAMILY_IDS = new Set([
  'claude',
  'gemini',
  'deepseek',
  'gpt',
  'grok',
  'mistral',
  'llama',
  'qwen',
]);

/**
 * Reusable M3 Prompt Model & Family Scope Picker Molecule.
 * Allows scoping a prompt or XML group to one or more AI model families
 * (e.g. `Gemini`, `Claude`) and/or specific model IDs (e.g. `gemini-4-argon`).
 */
export function PromptModelScopePicker({
  value,
  onChange,
  activeModelMeta = null,
  connections = [],
  customFamilies = [],
  disabled = false,
}) {
  const { isMobile } = useViewport();
  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTab] = useState('families'); // 'families' | 'models'
  const [searchOrManual, setSearchOrManual] = useState('');
  const [coords, setCoords] = useState({ top: 0, left: 0, ready: false });
  const rootRef = useRef(null);
  const popoverRef = useRef(null);

  const normalizedFilter = useMemo(() => normalizePromptModelFilter(value), [value]);
  const resolvedCustomFamilies = useMemo(() => {
    if (Array.isArray(customFamilies) && customFamilies.length > 0) return customFamilies;
    if (Array.isArray(activeModelMeta?.customFamilies)) return activeModelMeta.customFamilies;
    return [];
  }, [customFamilies, activeModelMeta]);

  const badgeMeta = useMemo(
    () =>
      resolvePromptModelFilterBadgeMeta(
        normalizedFilter,
        activeModelMeta,
        resolvedCustomFamilies,
      ),
    [normalizedFilter, activeModelMeta, resolvedCustomFamilies],
  );

  const allFamilyOptions = useMemo(() => {
    const base = MODEL_FAMILY_CATALOG.filter(
      (f) => PRIMARY_FAMILY_IDS.has(f.id) || normalizedFilter.families.includes(f.id),
    );
    const seen = new Set(base.map((f) => f.id));
    for (const cf of resolvedCustomFamilies) {
      const id = String(cf?.id || '').trim().toLowerCase();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const meta = resolveFamilyDisplayMeta(id, resolvedCustomFamilies);
      base.push(meta);
    }
    return base;
  }, [resolvedCustomFamilies, normalizedFilter.families]);

  const catalogModels = useMemo(() => {
    const map = new Map();
    const activeClean = stripRoutePrefixFromModelId(
      activeModelMeta?.modelId || activeModelMeta?.rawModelId || '',
    );
    if (activeClean) {
      map.set(activeClean.toLowerCase(), {
        id: activeClean,
        name: activeModelMeta?.modelName || activeClean,
        isCurrent: true,
      });
    }
    for (const selectedId of normalizedFilter.models) {
      const cleanSel = stripRoutePrefixFromModelId(selectedId);
      if (!cleanSel) continue;
      const key = cleanSel.toLowerCase();
      if (!map.has(key)) {
        map.set(key, {
          id: cleanSel,
          name: cleanSel,
          isCurrent: false,
        });
      }
    }
    for (const conn of connections || []) {
      const list = Array.isArray(conn?.models)
        ? conn.models
        : [
            ...(Array.isArray(conn?.catalogModels) ? conn.catalogModels : []),
            ...(Array.isArray(conn?.customModels) ? conn.customModels : []),
          ];
      for (const m of list) {
        const cleanId = stripRoutePrefixFromModelId(m?.upstreamModelId || m?.id || '');
        if (!cleanId) continue;
        const key = cleanId.toLowerCase();
        if (!map.has(key)) {
          map.set(key, {
            id: cleanId,
            name: m?.name || cleanId,
            isCurrent: activeClean && key === activeClean.toLowerCase(),
          });
        }
      }
    }
    return Array.from(map.values());
  }, [connections, activeModelMeta, normalizedFilter.models]);

  const filteredCatalogModels = useMemo(() => {
    const q = searchOrManual.trim().toLowerCase();
    const list = q
      ? catalogModels.filter(
          (m) =>
            m.id.toLowerCase().includes(q) ||
            String(m.name || '').toLowerCase().includes(q),
        )
      : catalogModels;
    return list.slice(0, 60);
  }, [catalogModels, searchOrManual]);

  const activeChatModelCleanId = useMemo(
    () =>
      stripRoutePrefixFromModelId(
        activeModelMeta?.modelId || activeModelMeta?.rawModelId || '',
      ),
    [activeModelMeta],
  );

  const activeChatFamilyId = useMemo(() => {
    if (!activeChatModelCleanId && !activeModelMeta?.family && !activeModelMeta?.routeId) {
      return '';
    }
    const fam = resolveCanonicalModelFamily(
      activeChatModelCleanId,
      activeModelMeta?.routeId || '',
      activeModelMeta?.family || '',
      resolvedCustomFamilies,
    );
    return fam && fam !== 'other' ? fam : '';
  }, [activeChatModelCleanId, activeModelMeta, resolvedCustomFamilies]);

  const toggleFamily = useCallback(
    (familyId) => {
      const nextSet = new Set(normalizedFilter.families);
      if (nextSet.has(familyId)) {
        nextSet.delete(familyId);
      } else {
        nextSet.add(familyId);
      }
      onChange?.({
        families: Array.from(nextSet),
        models: normalizedFilter.models,
      });
    },
    [normalizedFilter, onChange],
  );

  const toggleModelId = useCallback(
    (rawModelId) => {
      const clean = stripRoutePrefixFromModelId(rawModelId);
      if (!clean) return;
      const lower = clean.toLowerCase();
      const exists = normalizedFilter.models.some((m) => m.toLowerCase() === lower);
      const nextModels = exists
        ? normalizedFilter.models.filter((m) => m.toLowerCase() !== lower)
        : [...normalizedFilter.models, clean];
      onChange?.({
        families: normalizedFilter.families,
        models: nextModels,
      });
    },
    [normalizedFilter, onChange],
  );

  const handleAddManualModel = useCallback(() => {
    const clean = stripRoutePrefixFromModelId(searchOrManual);
    if (!clean) return;
    const lower = clean.toLowerCase();
    if (!normalizedFilter.models.some((m) => m.toLowerCase() === lower)) {
      onChange?.({
        families: normalizedFilter.families,
        models: [...normalizedFilter.models, clean],
      });
    }
    setSearchOrManual('');
  }, [searchOrManual, normalizedFilter, onChange]);

  const handleClearAll = useCallback(
    (e) => {
      e?.stopPropagation?.();
      onChange?.({ families: [], models: [] });
    },
    [onChange],
  );

  const updatePosition = useCallback(() => {
    const anchor = rootRef.current;
    const popEl = popoverRef.current;
    if (!anchor || !popEl) return;

    const rect = anchor.getBoundingClientRect();
    const pRect = popEl.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let left = rect.left;
    let top = rect.bottom + 6;

    if (left + pRect.width > vw - 8) {
      left = Math.max(8, vw - pRect.width - 8);
    }
    if (left < 8) left = 8;
    if (top + pRect.height > vh - 8) {
      top = Math.max(8, rect.top - pRect.height - 6);
    }

    setCoords({
      top: Math.round(top),
      left: Math.round(left),
      ready: true,
    });
  }, []);

  useLayoutEffect(() => {
    if (!open || isMobile) {
      setCoords((prev) => (prev.ready ? { top: 0, left: 0, ready: false } : prev));
      return;
    }
    updatePosition();
  }, [open, isMobile, updatePosition, normalizedFilter]);

  useEffect(() => {
    if (!open || isMobile) return undefined;

    const handlePointerDown = (e) => {
      if (
        rootRef.current &&
        !rootRef.current.contains(e.target) &&
        (!popoverRef.current || !popoverRef.current.contains(e.target))
      ) {
        setOpen(false);
      }
    };

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('resize', updatePosition);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('resize', updatePosition);
    };
  }, [open, isMobile, updatePosition]);

  const canOfferCustomQuery = useMemo(() => {
    const clean = stripRoutePrefixFromModelId(searchOrManual);
    if (!clean) return false;
    const lower = clean.toLowerCase();
    return !catalogModels.some((m) => m.id.toLowerCase() === lower);
  }, [searchOrManual, catalogModels]);

  const sheetBody = (
    <>
      <div className="bb-dropdown-toolbar">
        <FilterChipStrip
          fullWidth
          ariaLabel="Model scope mode"
          value={activeTab}
          onChange={setActiveTab}
          items={[
            {
              id: 'families',
              label: 'Family',
              count: normalizedFilter.families.length,
            },
            {
              id: 'models',
              label: 'Model',
              count: normalizedFilter.models.length,
            },
          ]}
        />
      </div>

      {activeTab === 'models' && (
        <div className="bb-starred-dropdown-search">
          <SearchInput
            value={searchOrManual}
            onChange={setSearchOrManual}
            placeholder="Search or type model ID..."
          />
        </div>
      )}

      <OverlayScrollArea
        className="bb-starred-dropdown-list-wrap"
        viewportClassName="bb-starred-dropdown-list bb-pm-model-scope__list"
        watchValue={activeTab}
      >
        {activeTab === 'families' ? (
          allFamilyOptions.map((fam) => {
            const isSelected = normalizedFilter.families.includes(fam.id);
            const isCurrentFamily = activeChatFamilyId === fam.id;
            return (
              <div
                key={fam.id}
                role="option"
                aria-selected={isSelected}
                className={`bb-starred-dropdown-item ${isSelected ? 'is-selected' : ''}`.trim()}
                onClick={() => toggleFamily(fam.id)}
              >
                <Checkbox size="sm" checked={isSelected} onChange={() => {}} />
                <ModelIcon icon={fam.icon} model={fam.id} size={15} />
                <span className="bb-starred-dropdown-item-label">{fam.label}</span>
                {isCurrentFamily && (
                  <span className="bb-pm-model-scope__active-tag">Active</span>
                )}
              </div>
            );
          })
        ) : (
          <>
            {canOfferCustomQuery && (
              <div
                role="option"
                aria-selected={false}
                className="bb-starred-dropdown-item bb-pm-model-scope__item--mono"
                onClick={handleAddManualModel}
              >
                <Icon name="plus" size={14} />
                <ModelIcon model={searchOrManual.trim()} size={14} />
                <span className="bb-starred-dropdown-item-label">
                  {stripRoutePrefixFromModelId(searchOrManual)}
                </span>
              </div>
            )}

            {filteredCatalogModels.map((m) => {
              const isSelected = normalizedFilter.models.some(
                (item) => item.toLowerCase() === m.id.toLowerCase(),
              );
              return (
                <div
                  key={m.id}
                  role="option"
                  aria-selected={isSelected}
                  className={`bb-starred-dropdown-item bb-pm-model-scope__item--mono ${
                    isSelected ? 'is-selected' : ''
                  }`.trim()}
                  onClick={() => toggleModelId(m.id)}
                >
                  <Checkbox size="sm" checked={isSelected} onChange={() => {}} />
                  <ModelIcon model={m.id} size={14} />
                  <span className="bb-starred-dropdown-item-label">{m.id}</span>
                  {m.isCurrent && (
                    <span className="bb-pm-model-scope__active-tag">Active</span>
                  )}
                </div>
              );
            })}
          </>
        )}
      </OverlayScrollArea>
    </>
  );

  return (
    <div ref={rootRef} className="bb-pm-model-scope">
      <Tooltip
        content={
          badgeMeta
            ? badgeMeta.tooltipText
            : 'Sent to all models — click to restrict to specific model families or model IDs'
        }
      >
        <button
          type="button"
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={open}
          className={[
            'bb-custom-select-trigger',
            open ? 'is-open' : '',
            badgeMeta ? 'is-filtered' : '',
            badgeMeta ? (badgeMeta.isMatch ? 'is-match' : 'is-standby') : '',
          ]
            .filter(Boolean)
            .join(' ')}
          onClick={() =>
            setOpen((prev) => {
              const next = !prev;
              if (
                next &&
                normalizedFilter.models.length > 0 &&
                normalizedFilter.families.length === 0
              ) {
                setActiveTab('models');
              }
              return next;
            })
          }
        >
          <span className="bb-custom-select-trigger-text">
            {badgeMeta ? (
              <>
                <span className="bb-pm-model-scope__icons">
                  {badgeMeta.icons.map((ic) => (
                    <ModelIcon
                      key={ic.key}
                      icon={ic.api || ic.key}
                      model={ic.model}
                      size={13}
                    />
                  ))}
                </span>
                <span className="bb-custom-select-trigger-label">{badgeMeta.primaryLabel}</span>
              </>
            ) : (
              <span className="bb-custom-select-trigger-label">All Models</span>
            )}
          </span>

          <span className="bb-pm-model-scope__tail">
            {badgeMeta && (
              <span
                role="button"
                tabIndex={-1}
                className="bb-pm-model-scope__clear"
                title="Clear model restriction (Send to all models)"
                onClick={handleClearAll}
              >
                <Icon name="close" size={12} />
              </span>
            )}
            <Icon
              name="chevronDown"
              size={15}
              className="bb-custom-select-trigger-caret"
            />
          </span>
        </button>
      </Tooltip>

      {isMobile ? (
        <BottomSheet
          open={open}
          onClose={() => setOpen(false)}
          title="Target Models"
          icon="cpu"
          zIndex={9988}
        >
          {sheetBody}
        </BottomSheet>
      ) : (
        open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            role="listbox"
            aria-label="Target Models"
            className="bb-starred-dropdown-popover bb-pm-model-scope__popover"
            style={{
              top: `${coords.top}px`,
              left: `${coords.left}px`,
              visibility: coords.ready ? 'visible' : 'hidden',
              zIndex: 9988,
            }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            {sheetBody}
          </div>,
          document.body,
        )
      )}
    </div>
  );
}



