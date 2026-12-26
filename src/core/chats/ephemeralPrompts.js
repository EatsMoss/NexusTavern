// Number gaps from the start at 0 or from the end at -1.
export function promptGap(depth, length) {
  const gap = depth < 0 ? length + depth + 1 : depth;
  return Math.max(0, Math.min(gap, length));
}

export function promptRows({ prompts, preview }, end, mode) {
  const count = mode === 'reply' || mode === 'swipe' ? Math.max(0, end - 1) : end;
  const rows = new Map();
  for (const prompt of prompts.concat(preview?.prompts ?? [])) {
    const gap = promptGap(prompt.depth, count);
    if (!rows.has(gap)) rows.set(gap, []);
    rows.get(gap).push(prompt);
  }
  return rows;
}

export function advancePromptTurn({ prompts }, expiredInjections = []) {
  return {
    expiredPrompts: prompts.filter(({ ttl }) => ttl === 1)
      .concat(expiredInjections),
    prompts: prompts.filter(({ ttl }) => ttl > 1)
      .map((prompt) => ({ ...prompt, ttl: prompt.ttl - 1 })),
  };
}

export function injectPrompts(preset, prompts) {
  if (!prompts.length) return preset;
  const entries = prompts.map(({ role, content, depth }) => ({
    identifier: 'ephemeralPrompt', name: 'Ephemeral Prompt', enabled: true,
    role, content, injection_position: 1, injection_order: 111,
    injection_depth: depth,
  }));
  return { ...preset, orderedPrompts: [...(preset?.orderedPrompts ?? []), ...entries] };
}
