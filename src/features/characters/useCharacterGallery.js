import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useViewport } from '@core/hooks/useViewport.js';
import { DESKTOP_CARD_SIZE_DEFAULT } from './galleryDensity.js';
import { CHARACTER_SORT_MODES } from './gallerySort.js';
export { CHARACTER_SORT_MODES } from './gallerySort.js';

/**
 * NexusTavern — character gallery view state.
 *
 * Owns everything the ALL tab needs to render but which is not server data:
 * the search query, the OR/AND/NOT tag chips, sorting, grid density, card aspect
 * and the entity filter. Density and aspect persist to localStorage the way the
 * reference extension persisted them, so the layout survives a reload.
 */

const STORAGE_KEYS = {
  cardSize: 'nexustavern_char_card_size',
  desktopCardSize: 'nexustavern_char_desktop_card_size',
  layoutMode: 'nexustavern_char_layout_mode',
  sort: 'nexustavern_char_sort',
  entity: 'nexustavern_char_entity',
  splitView: 'nexustavern_char_split_view',
};

const VALID_LAYOUT_MODES = ['grid', 'list'];
const VALID_ENTITIES = ['characters', 'pinned', 'groups', 'tags'];

export const CARD_SIZE_MIN = 56;
export const CARD_SIZE_MAX = 150;
export const CARD_SIZE_DEFAULT = 88;

export const CARD_SIZE_PRESETS = {
  small: 60,
  medium: 74,
  big: 88,
};

export function resolveCardSizePreset(px) {
  const num = Number(px) || CARD_SIZE_DEFAULT;
  if (num <= 67) return 'small';
  if (num <= 81) return 'medium';
  return 'big';
}

function readStored(key, allowed, fallback) {
  if (typeof localStorage === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(key);
    return allowed.includes(raw) ? raw : fallback;
  } catch {
    return fallback;
  }
}

function readStoredCardSize(key = STORAGE_KEYS.cardSize, fallback = CARD_SIZE_DEFAULT) {
  if (typeof localStorage === 'undefined') return fallback;
  try {
    const raw = Number(localStorage.getItem(key));
    if (Number.isFinite(raw) && raw >= CARD_SIZE_MIN && raw <= CARD_SIZE_MAX) {
      return Math.round(raw);
    }
  } catch {
    // ignore
  }
  return fallback;
}

export function useCharacterGallery() {
  const { isMobile } = useViewport();
  const [query, setQuery] = useState('');
  const [chipState, setChipState] = useState({}); // { [tagId]: 'or'|'and'|'not' }
  const [mobileCardSize, setMobileCardSize] = useState(() => readStoredCardSize());
  const [desktopCardSize, setDesktopCardSize] = useState(() =>
    readStoredCardSize(STORAGE_KEYS.desktopCardSize, DESKTOP_CARD_SIZE_DEFAULT),
  );
  const cardSize = isMobile ? mobileCardSize : desktopCardSize;
  const setCardSizeState = isMobile ? setMobileCardSize : setDesktopCardSize;
  const [layoutMode, setLayoutModeState] = useState(() =>
    readStored(STORAGE_KEYS.layoutMode, VALID_LAYOUT_MODES, 'grid'),
  );
  const [sortMode, setSortModeState] = useState(() => {
    if (typeof localStorage !== 'undefined') {
      try {
        const raw = localStorage.getItem(STORAGE_KEYS.sort);
        if (raw === 'recent') return 'messages';
        if (CHARACTER_SORT_MODES.includes(raw)) return raw;
      } catch {
        // ignore
      }
    }
    return 'messages';
  });

  const setSortMode = useCallback((nextSort) => {
    const normalized = nextSort === 'recent' ? 'messages' : nextSort;
    if (CHARACTER_SORT_MODES.includes(normalized)) {
      setSortModeState(normalized);
    }
  }, []);
  const [splitView, setSplitViewState] = useState(
    () => readStored(STORAGE_KEYS.splitView, ['1', '0'], '0') === '1',
  );
  const [entityFilter, setEntityFilter] = useState(() => {
    let rawEntity = 'characters';
    if (typeof localStorage !== 'undefined') {
      try {
        const storedRaw = localStorage.getItem(STORAGE_KEYS.entity);
        if (storedRaw === 'scenarios') {
          rawEntity = 'characters';
        } else if (VALID_ENTITIES.includes(storedRaw)) {
          rawEntity = storedRaw;
        }
      } catch {
        rawEntity = 'characters';
      }
    }
    const isSplit = readStored(STORAGE_KEYS.splitView, ['1', '0'], '0') === '1';
    return isSplit && rawEntity === 'pinned' ? 'characters' : rawEntity;
  });

  const setSplitView = useCallback((nextVal) => {
    setSplitViewState((prev) => {
      const resolved = typeof nextVal === 'function' ? Boolean(nextVal(prev)) : Boolean(nextVal);
      if (resolved) {
        setEntityFilter((cur) => (cur === 'pinned' ? 'characters' : cur));
      }
      return resolved;
    });
  }, []);

  const setLayoutMode = useCallback((nextMode) => {
    if (VALID_LAYOUT_MODES.includes(nextMode)) {
      setLayoutModeState(nextMode);
    }
  }, []);

  const setCardSize = useCallback((val) => {
    const num = Number(val);
    if (!Number.isFinite(num)) return;
    const clamped = Math.max(CARD_SIZE_MIN, Math.min(CARD_SIZE_MAX, Math.round(num)));
    setCardSizeState(clamped);
  }, [setCardSizeState]);

  const setCardSizePreset = useCallback((presetKey) => {
    const targetPx = CARD_SIZE_PRESETS[presetKey];
    if (targetPx) {
      setCardSizeState(targetPx);
    }
  }, [setCardSizeState]);

  const cardSizePreset = useMemo(() => resolveCardSizePreset(cardSize), [cardSize]);
  const firstRunRef = useRef(true);
  useEffect(() => {
    if (firstRunRef.current) {
      firstRunRef.current = false;
      return;
    }
    try {
      localStorage.setItem(STORAGE_KEYS.cardSize, String(mobileCardSize));
      localStorage.setItem(STORAGE_KEYS.desktopCardSize, String(desktopCardSize));
      localStorage.setItem(STORAGE_KEYS.layoutMode, layoutMode);
      localStorage.setItem(STORAGE_KEYS.sort, sortMode);
      localStorage.setItem(STORAGE_KEYS.entity, entityFilter);
      localStorage.setItem(STORAGE_KEYS.splitView, splitView ? '1' : '0');
    } catch {
      // Storage can be unavailable in private mode; the layout still works.
    }
  }, [mobileCardSize, desktopCardSize, layoutMode, sortMode, entityFilter, splitView]);

  /**
   * Cycles a tag chip through OR -> AND -> NOT -> OR, or adds it as OR when it is
   * not active yet. Clicking the same chip never has to be a two-step gesture.
   */
  const toggleTagChip = useCallback((tagId) => {
    const id = String(tagId);
    setChipState((prev) => {
      const current = prev[id];
      if (!current) return { ...prev, [id]: 'or' };
      if (current === 'or') return { ...prev, [id]: 'and' };
      if (current === 'and') return { ...prev, [id]: 'not' };
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }, []);

  /** Sets a chip to an explicit mode (used by the picker's checkbox list). */
  const setTagChipMode = useCallback((tagId, mode) => {
    const id = String(tagId);
    setChipState((prev) => {
      if (!mode) {
        const next = { ...prev };
        delete next[id];
        return next;
      }
      return { ...prev, [id]: mode };
    });
  }, []);

  const removeTagChip = useCallback((tagId) => {
    const id = String(tagId);
    setChipState((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }, []);

  const clearTagChips = useCallback(() => setChipState({}), []);

  const activeChipIds = useMemo(() => Object.keys(chipState), [chipState]);

  const gridStyle = useMemo(() => {
    return {
      '--bb-char-card-size': `${cardSize}px`,
      '--bb-char-aspect': '2 / 3',
    };
  }, [cardSize]);

  return {
    query,
    setQuery,
    chipState,
    activeChipIds,
    toggleTagChip,
    setTagChipMode,
    removeTagChip,
    clearTagChips,
    cardSize,
    setCardSize,
    cardSizePreset,
    setCardSizePreset,
    layoutMode,
    setLayoutMode,
    sortMode,
    setSortMode,
    entityFilter,
    setEntityFilter,
    splitView,
    setSplitView,
    gridStyle,
  };
}
