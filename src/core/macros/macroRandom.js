/** Stable, platform-independent selection for a chat, source position and optional reroll seed. */
function hashText(text) {
  let hash = 2166136261;
  for (const character of text) {
    hash ^= character.codePointAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function resolveRandomMacro(name, args, ctx, position, separator) {
  const random = typeof ctx.random === 'function' ? ctx.random : Math.random;
  if (name === 'roll') {
    const expression = String(args[0] || 'd20').trim().toLowerCase();
    const match = expression.match(/^(\d*)d(\d+)([+-]\d+)?$/);
    if (!match) return undefined;
    const count = Number(match[1] || 1);
    const sides = Number(match[2]);
    const modifier = Number(match[3] || 0);
    if (!Number.isSafeInteger(count) || count < 1 || count > 1000 ||
        !Number.isSafeInteger(sides) || sides < 1 || !Number.isSafeInteger(modifier)) return undefined;
    let total = modifier;
    for (let i = 0; i < count; i += 1) total += Math.floor(random() * sides) + 1;
    return String(total);
  }
  const choices = args.length === 1 && separator !== '::'
    ? args[0].split(/(?<!\\),/).map((value) => value.replace(/\\,/g, ','))
    : args;
  if (choices.length === 0) return '';
  const index = name === 'pick'
    ? hashText(JSON.stringify([ctx.chatId || '', ctx.sourceId || '', position, ctx.pickSeed || '', choices])) % choices.length
    : Math.floor(random() * choices.length);
  return choices[index].trim();
}