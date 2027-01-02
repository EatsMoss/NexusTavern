import { useCallback, useId, useMemo, useRef, useState } from 'react';
import { findMacroCompletion, getMacroSuggestions, applyMacroCompletion } from '@core/macros/macroCompletion.js';

/** Editor adapters own text, selection, history and positioning; this hook owns discovery. */
export function useMacroAutocomplete({ value, onApply, enabled = true }) {
  const id = useId();
  const [selection, setSelection] = useState(null);
  const [dismissed, setDismissed] = useState(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [composing, setComposing] = useState(false);
  const selectionRef = useRef(null);
  const completion = useMemo(() => enabled && selection
    ? findMacroCompletion(value, selection.start, selection.end) : null, [enabled, value, selection]);
  const signature = completion ? JSON.stringify([value, completion.from, completion.to, selection.start]) : null;
  const suggestions = useMemo(() => completion
    ? getMacroSuggestions(completion.query, completion.filter) : [], [completion]);
  const open = Boolean(!composing && completion && suggestions.length && signature !== dismissed);
  const index = Math.min(activeIndex, Math.max(0, suggestions.length - 1));

  const close = useCallback(() => setDismissed(signature), [signature]);
  const updateSelection = useCallback((start, end = start) => {
    if (selectionRef.current?.start === start && selectionRef.current?.end === end) return;
    selectionRef.current = { start, end };
    setSelection(selectionRef.current);
    setActiveIndex(0);
  }, []);
  const deactivate = useCallback(() => {
    selectionRef.current = null;
    setSelection(null);
  }, []);
  const select = useCallback((entry) => {
    if (!completion) return;
    const edit = applyMacroCompletion(value, completion, entry);
    selectionRef.current = null;
    setSelection(null);
    setDismissed(null);
    onApply(edit);
  }, [completion, value, onApply]);
  const onKeyDown = useCallback((event) => {
    if (!open || event.shiftKey || event.isComposing || event.nativeEvent?.isComposing || event.keyCode === 229 ||
        event.ctrlKey || event.metaKey || event.altKey) return false;
    if (!['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape'].includes(event.key)) return false;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') close();
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      setActiveIndex((index + (event.key === 'ArrowDown' ? 1 : -1) + suggestions.length) % suggestions.length);
    } else select(suggestions[index]);
    return true;
  }, [open, close, select, suggestions, index]);

  return {
    open, suggestions, activeIndex: index, setActiveIndex, select, close, deactivate, updateSelection, onKeyDown,
    onCompositionStart: () => setComposing(true),
    onCompositionEnd: () => setComposing(false),
    listId: `${id}-macros`,
    positioningKey: signature,
    editorProps: {
      'aria-autocomplete': 'list',
      'aria-controls': open ? `${id}-macros` : undefined,
      'aria-activedescendant': open ? `${id}-macros-${index}` : undefined,
    },
  };
}