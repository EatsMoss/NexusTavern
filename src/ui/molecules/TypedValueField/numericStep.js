export function stepNumericValue(raw, direction, { step = 1, min = -Infinity, max = Infinity } = {}) {
  const value = typeof raw === 'string' && !raw.trim() ? NaN : Number(raw);
  const increment = Number(step);
  if (!Number.isFinite(value) || !Number.isFinite(increment) || increment <= 0) return null;
  const lower = typeof min === 'number' ? min : -Infinity;
  const upper = typeof max === 'number' ? max : Infinity;
  const next = value + (direction > 0 ? increment : -increment);
  // Remove decimal addition noise without truncating large integer seeds.
  const decimalPlaces = Math.min(12, Math.max(0, (String(increment).split('.')[1] || '').length,
    String(increment).includes('e-') ? Number(String(increment).split('e-')[1]) : 0,
    (String(value).split('.')[1] || '').length,
    String(value).includes('e-') ? Number(String(value).split('e-')[1]) : 0));
  const rounded = Number(next.toFixed(decimalPlaces));
  const clamped = Math.max(lower, Math.min(upper, rounded));
  return Number.isFinite(clamped) ? clamped : null;
}