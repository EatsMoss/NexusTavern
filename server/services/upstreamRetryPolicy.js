/** Only an explicit active-request conflict is retryable, not a generic 429/5xx. */
export function isUpstreamRequestBusy(error) {
  if (error?.upstreamRequestBusy) return true;
  const details = error?.bodyJson?.error;
  const code = String(details?.code || details?.type || error?.code || '').toLowerCase();
  if (/^(?:request|generation)_(?:already_)?(?:in_progress|in_flight|pending|active)$/.test(code)) return true;
  const message = String(details?.message || (typeof details === 'string' ? details : '') || error?.message || '');
  return /\b(?:already|still|currently)\b.{0,80}\b(?:request|generation)\b.{0,40}\b(?:in[ -]progress|processing|running|active|pending)\b/i.test(message)
    || /\b(?:request|generation)\b.{0,40}\b(?:already|still|currently)\b.{0,40}\b(?:in[ -]progress|processing|running|active|pending)\b/i.test(message)
    || /\b(?:another|previous|existing)\s+(?:request|generation)\s+(?:is\s+)?(?:in[ -]progress|processing|running|active|pending)\b/i.test(message)
    || /\b(?:have|has)\s+(?:an?\s+)?(?:active|pending|ongoing)\s+request\b/i.test(message)
    || /\b(?:already|still|currently)\s+(?:processing|running)\s+(?:an?\s+)?request\b/i.test(message)
    || /\b(?:token|key|account)\b.{0,40}\b(?:already|currently)\b.{0,60}\b(?:used|using)\b.{0,40}\brequest\b/i.test(message)
    || /\bonly\s+(?:one|1)\s+(?:active\s+|concurrent\s+)?request\b.{0,60}\bat a time\b/i.test(message)
    || /(?:запрос|генераци[яю]).{0,60}(?:уже|ещ[её]).{0,40}(?:выполня|обрабатыва|в процессе)/i.test(message)
    || /(?:уже|ещ[её]).{0,40}(?:есть|выполня|обрабатыва).{0,40}запрос/i.test(message);
}

export function parseRetryAfterSeconds(value, now = Date.now()) {
  const text = String(value ?? '').trim();
  if (!text) return 0;
  const seconds = /^\d+(?:\.\d+)?$/.test(text) ? Number(text) : (Date.parse(text) - now) / 1000;
  return Number.isFinite(seconds) ? Math.max(0, Math.ceil(seconds)) : 0;
}

export function annotateUpstreamRequestBusy(error, retryAfter = null) {
  if (isUpstreamRequestBusy(error)) {
    error.upstreamRequestBusy = true;
    error.retryAfterSeconds = parseRetryAfterSeconds(retryAfter);
  }
  return error;
}