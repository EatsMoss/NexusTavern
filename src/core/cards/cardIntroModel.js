/** Pure intro selection and native/private metadata conversion. */
export function padIntroMetaArray(rawList, length) {
  const arr = Array.isArray(rawList) ? rawList : [];
  return Array.from({ length }, (_, idx) => {
    const item = arr[idx];
    return {
      title: typeof item?.title === 'string' ? item.title : '',
      portraitUrl: item?.portraitUrl || null,
      rawPortraitUrl: item?.rawPortraitUrl || item?.portraitUrl || null,
    };
  });
}

export function toServerIntroMetaPayload(uiList) {
  return uiList.map((m) => ({
    title: String(m?.title || ''),
    portraitUrl: m?.rawPortraitUrl || null,
  }));
}

export function resolveIntroEditorTargetData(card, selection) {
  if (!card || !selection) return null;
  const cardId = card.avatar || card.id || '';
  if (selection.cardId && selection.cardId !== cardId) return null;

  const isGroup = selection.kind === 'group';
  const standardTexts = [
    String(card.first_mes ?? ''),
    ...(Array.isArray(card.alternate_greetings)
      ? card.alternate_greetings.map((g) => String(g ?? ''))
      : []),
  ];
  const groupTexts = Array.isArray(card.group_only_greetings)
    ? card.group_only_greetings.map((g) => String(g ?? ''))
    : [];

  const list = isGroup ? groupTexts : standardTexts;
  if (list.length === 0) return null;

  const metaList = isGroup
    ? padIntroMetaArray(card.characterMeta?.groupIntrosMeta, groupTexts.length)
    : padIntroMetaArray(card.characterMeta?.introsMeta, standardTexts.length);

  const safeIdx = Math.max(0, Math.min(Number(selection.index ?? 0) || 0, list.length - 1));
  return {
    cardId,
    kind: isGroup ? 'group' : 'standard',
    index: safeIdx,
    totalCount: list.length,
    text: list[safeIdx] ?? '',
    title: metaList[safeIdx]?.title ?? '',
    portraitUrl: metaList[safeIdx]?.portraitUrl ?? null,
    rawPortraitUrl: metaList[safeIdx]?.rawPortraitUrl ?? null,
  };
}
