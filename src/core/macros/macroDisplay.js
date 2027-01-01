import { resolveMacros } from './macroEngine.js';

/** Display resolution never writes state or rerolls random values during React renders. */
export function resolveDisplayMacros(text, context = {}) {
  const ctx = { ...context, readOnly: true };
  const seed = `${ctx.chatId || ''}/${ctx.sourceId || ''}`;
  let hash = 2166136261;
  for (const character of seed) hash = Math.imul(hash ^ character.codePointAt(0), 16777619);
  ctx.random = () => {
    hash = Math.imul(hash ^ (hash >>> 16), 2246822507);
    return (hash >>> 0) / 4294967296;
  };
  return resolveMacros(text, ctx);
}