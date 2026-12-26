export const MESSAGE_DISCLOSURE_WIDTHS = Object.freeze(['full-width', 'fit-content']);

/** A null width preserves each host's existing disclosure presentation. */
export function normalizeMessageDisclosureWidth(value) {
  return MESSAGE_DISCLOSURE_WIDTHS.includes(value) ? value : null;
}