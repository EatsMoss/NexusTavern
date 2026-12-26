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

// Advance immediately: two saved messages can precede the next server read.
export function advancePromptTurn({ prompts }, expiredInjections = []) {
  return {
    expiredPrompts: prompts.filter(({ ttl }) => ttl === 1)
      .concat(expiredInjections),
    prompts: prompts.filter(({ ttl }) => ttl > 1)
      .map((prompt) => ({ ...prompt, ttl: prompt.ttl - 1 })),
  };
}

export function updatePromptPreview(preview, requestId, event) {
  if (event?.type === 'decision_prompt') {
    const prior = preview?.requestId === requestId ? preview.prompts : [];
    return { requestId, prompts: [...prior, event.prompt] };
  }
  if (preview?.requestId !== requestId) return preview;
  if (!event?.message || event.stopped) return null;

  // Keep survivors visible until the server returns their saved IDs and TTLs.
  const expired = new Set(event.expiredPrompts?.map(({ id }) => id));
  const prompts = preview.prompts.filter(({ id }) => !expired.has(id));
  return prompts.length ? { prompts } : null;
}

export function refreshPromptList({ expiredPrompts, preview }, prompts, deletedId) {
  const visible = deletedId ? prompts.filter(({ id }) => id !== deletedId) : prompts;
  const active = new Set(visible.map(({ id }) => id));
  return {
    prompts: visible,
    ...(preview && !preview.requestId && { preview: null }),
    expiredPrompts: expiredPrompts.filter(({ id }) =>
      id !== deletedId && !active.has(id)),
  };
}
