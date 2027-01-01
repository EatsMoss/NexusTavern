/** Shared bounds and normalization for server-managed streaming waits and retries. */
export const DEFAULT_STREAMING_TIMEOUT_SETTINGS = {
  streamingInitialWaitSeconds: 15,
  streamingRetryCountdownSeconds: 5,
  streamingMaxRetries: 3,
  streamingInactivityTimeoutSeconds: 240,
};

export const STREAMING_TIMEOUT_LIMITS = {
  streamingInitialWaitSeconds: { min: 1, max: 600 },
  streamingRetryCountdownSeconds: { min: 1, max: 60 },
  streamingMaxRetries: { min: 0, max: 10 },
  streamingInactivityTimeoutSeconds: { min: 1, max: 3600 },
};

export function normalizeStreamingTimeoutSettings(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const normalized = {};
  for (const [field, { min, max }] of Object.entries(STREAMING_TIMEOUT_LIMITS)) {
    const value = source[field];
    const isNumeric = typeof value === 'number'
      || (typeof value === 'string' && value.trim() !== '');
    const number = isNumeric ? Number(value) : NaN;
    normalized[field] = Number.isFinite(number)
      ? Math.max(min, Math.min(max, Math.round(number)))
      : DEFAULT_STREAMING_TIMEOUT_SETTINGS[field];
  }
  return normalized;
}