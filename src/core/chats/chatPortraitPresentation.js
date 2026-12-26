export const CHAT_PORTRAIT_SCALE = Object.freeze({ min: 50, max: 100, step: 5, defaultValue: 85 });

/** Keep portrait geometry finite and aligned with the personalization slider. */
export function normalizeChatPortraitScale(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return CHAT_PORTRAIT_SCALE.defaultValue;
  const { min, max, step } = CHAT_PORTRAIT_SCALE;
  return Math.round(Math.max(min, Math.min(max, value)) / step) * step;
}