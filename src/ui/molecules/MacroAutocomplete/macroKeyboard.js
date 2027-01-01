/** Parent capture handlers must let the focused editor dismiss its suggestions first. */
export function hasOpenMacroSuggestions(target) {
  const id = target?.getAttribute?.('aria-controls');
  return Boolean(id && target.ownerDocument.getElementById(id)?.hasAttribute('data-macro-suggestions'));
}