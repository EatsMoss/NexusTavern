/** Measures a native text control caret using its own typography, wrapping and scroll offsets. */
export function getTextControlCaretRect(element) {
  if (!element) return null;
  const rect = element.getBoundingClientRect();
  const style = window.getComputedStyle(element);
  const mirror = document.createElement('div');
  const properties = [
    'boxSizing', 'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'letterSpacing',
    'lineHeight', 'textTransform', 'textIndent', 'tabSize', 'paddingTop', 'paddingRight',
    'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth',
  ];
  for (const property of properties) mirror.style[property] = style[property];
  Object.assign(mirror.style, {
    position: 'fixed', top: '0', left: '0', visibility: 'hidden', pointerEvents: 'none',
    width: `${rect.width}px`, borderStyle: 'solid',
    whiteSpace: element.tagName === 'INPUT' ? 'pre' : 'pre-wrap', overflowWrap: 'break-word',
  });
  mirror.textContent = element.value.slice(0, element.selectionStart ?? element.value.length);
  const marker = document.createElement('span');
  marker.textContent = element.value.slice(element.selectionStart ?? element.value.length) || '\u200b';
  mirror.appendChild(marker);
  document.body.appendChild(mirror);
  try {
    const caret = marker.getClientRects()[0];
    if (!caret) return rect;
    const left = Math.max(rect.left, Math.min(rect.right, rect.left + caret.left - element.scrollLeft));
    const top = Math.max(rect.top, Math.min(rect.bottom, rect.top + caret.top - element.scrollTop));
    const height = Math.min(caret.height || parseFloat(style.fontSize) * 1.4, rect.bottom - top);
    return { left, right: left + 1, top, bottom: top + height, width: 1, height };
  } finally {
    mirror.remove();
  }
}

export function getRichCaretRect(element) {
  const selection = window.getSelection();
  if (!element || !selection?.rangeCount || !element.contains(selection.anchorNode)) return null;
  const range = selection.getRangeAt(0).cloneRange();
  range.collapse(false);
  const rect = range.getClientRects()[0];
  return rect?.height ? rect : element.getBoundingClientRect();
}