import { useCallback, useEffect, useRef } from 'react';
import { useMacroAutocomplete } from './useMacroAutocomplete.js';
import { getTextControlCaretRect } from './macroCaretGeometry.js';

/** Native editor adapter with explicit undo steps for autocomplete and ordinary typing. */
export function useMacroTextControl({ value = '', onValueChange, inputRef, enabled = true }) {
  const text = String(value ?? '');
  const historyRef = useRef({ entries: [{ text, start: text.length, end: text.length }], index: 0 });
  const committedRef = useRef(text);
  const lastTypingRef = useRef(0);

  useEffect(() => {
    if (text !== committedRef.current) {
      historyRef.current = { entries: [{ text, start: text.length, end: text.length }], index: 0 };
      committedRef.current = text;
      lastTypingRef.current = 0;
    }
  }, [text]);

  const restoreSelection = useCallback((edit) => {
    inputRef.current?.focus({ preventScroll: true });
    window.requestAnimationFrame(() => {
      const element = inputRef.current;
      if (element) element.setSelectionRange(edit.start, edit.end);
    });
  }, [inputRef]);

  const recordEdit = useCallback((edit, kind = 'typing') => {
    const next = edit.text;
    const history = historyRef.current;
    committedRef.current = next;
    if (kind !== 'restore' && next !== history.entries[history.index].text) {
      const entry = edit;
      const coalesce = kind === 'typing' && lastTypingRef.current && Date.now() - lastTypingRef.current < 450 &&
        history.index === history.entries.length - 1 && history.index > 0 &&
        Math.abs(next.length - history.entries[history.index].text.length) <= 2 &&
        !next.slice(Math.max(0, entry.start - 1), entry.start).includes('\n');
      if (coalesce) history.entries[history.index] = entry;
      else {
        history.entries = history.entries.slice(0, history.index + 1);
        history.entries.push(entry);
        if (history.entries.length > 120) history.entries.shift();
        history.index = history.entries.length - 1;
      }
    }
    lastTypingRef.current = kind === 'typing' ? Date.now() : 0;
  }, []);

  const apply = useCallback((edit) => {
    recordEdit(edit, 'command');
    onValueChange(edit.text);
    restoreSelection(edit);
  }, [onValueChange, restoreSelection, recordEdit]);
  const macros = useMacroAutocomplete({ value: text, onApply: apply, enabled });
  const { updateSelection, onKeyDown: handleMacroKeyDown, deactivate } = macros;
  const captureSelection = useCallback(() => {
    const element = inputRef.current;
    if (element && document.activeElement === element) {
      updateSelection(element.selectionStart, element.selectionEnd);
    }
  }, [inputRef, updateSelection]);

  const recordChange = useCallback((event) => {
    const element = event.currentTarget;
    recordEdit({ text: element.value, start: element.selectionStart, end: element.selectionEnd });
    captureSelection();
  }, [recordEdit, captureSelection]);

  const onKeyDown = useCallback((event) => {
    if (handleMacroKeyDown(event)) return true;
    if (!enabled || event.nativeEvent?.isComposing || event.keyCode === 229 || event.altKey) return false;
    if (event.ctrlKey || event.metaKey) {
      const key = event.key.toLowerCase();
      if (key !== 'z' && key !== 'y') return false;
      event.preventDefault();
      const history = historyRef.current;
      const nextIndex = history.index + (key === 'y' || event.shiftKey ? 1 : -1);
      if (nextIndex >= 0 && nextIndex < history.entries.length) {
        history.index = nextIndex;
        recordEdit(history.entries[nextIndex], 'restore');
        onValueChange(history.entries[nextIndex].text);
        deactivate();
        restoreSelection(history.entries[nextIndex]);
      }
      return true;
    }
    return false;
  }, [handleMacroKeyDown, deactivate, enabled, onValueChange, restoreSelection, recordEdit]);
  const getAnchorRect = useCallback(() => getTextControlCaretRect(inputRef.current), [inputRef]);
  return { macros, captureSelection, recordChange, onKeyDown, getAnchorRect };
}