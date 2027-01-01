/** Shared sentence boundaries for chunking, facet proxies and sentence selection. */
export const SENTENCE_BREAK_RE = /(?<=[.!?…]["'”’)\]]*)\s+/g;

export function splitPassageSentences(text = '') {
  return String(text ?? '').split(SENTENCE_BREAK_RE).map((sentence) => sentence.trim()).filter(Boolean);
}