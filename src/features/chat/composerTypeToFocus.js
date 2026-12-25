const KEYBOARD_CONTROL_SELECTOR = [
  'input', 'textarea', 'select', 'button', 'a[href]', 'summary',
  '[contenteditable]:not([contenteditable="false"])',
  '[role="textbox"]', '[role="combobox"]', '[role="slider"]',
  '[role="spinbutton"]', '[role="button"]', '[role="menuitem"]',
  '[role="option"]', '[role="tree"]', '[role="grid"]',
].join(',');

const OVERLAY_SELECTOR = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], dialog[open]';
const UNAVAILABLE_SELECTOR = '[inert], [hidden], [aria-hidden="true"]';

function isAvailable(element) {
  return Boolean(element?.isConnected && !element.closest(UNAVAILABLE_SELECTOR) &&
    element.getClientRects().length);
}

/** Redirect only unclaimed printable input; native controls keep keyboard ownership. */
export function attachComposerTypeToFocus({ textarea, getSelection, onChange }) {
  const doc = textarea.ownerDocument;
  const handleKeyDown = (event) => {
    const altGraph = event.getModifierState?.('AltGraph');
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229 ||
      event.metaKey || ((event.ctrlKey || event.altKey) && !altGraph) ||
      typeof event.key !== 'string' || [...event.key].length !== 1) return;

    if (textarea.disabled || textarea.readOnly || !isAvailable(textarea)) return;
    const path = event.composedPath?.() || [event.target];
    if (path.some((element) => element?.isContentEditable || element?.closest?.(KEYBOARD_CONTROL_SELECTOR)) ||
      doc.activeElement?.isContentEditable || doc.activeElement?.closest?.(KEYBOARD_CONTROL_SELECTOR)) return;
    if (Array.from(doc.querySelectorAll(OVERLAY_SELECTOR)).some(isAvailable)) return;

    const selection = getSelection();
    const start = Math.max(0, Math.min(selection.start, textarea.value.length));
    const end = Math.max(start, Math.min(selection.end, textarea.value.length));
    textarea.focus({ preventScroll: true });
    if (doc.activeElement !== textarea) return;

    event.preventDefault();
    textarea.setRangeText(event.key, start, end, 'end');
    onChange(textarea);
  };

  doc.defaultView.addEventListener('keydown', handleKeyDown);
  return () => doc.defaultView.removeEventListener('keydown', handleKeyDown);
}