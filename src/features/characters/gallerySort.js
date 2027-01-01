export const CHARACTER_SORT_MODES = ['messages', 'messages-asc', 'added', 'added-asc', 'az', 'za'];

export function normalizeCharacterSortMode(sortMode) {
  return CHARACTER_SORT_MODES.includes(sortMode) ? sortMode : 'messages';
}

export function nextCharacterSortMode(sortMode, criterion) {
  const mode = normalizeCharacterSortMode(sortMode);
  if (criterion === 'alphabetical') return mode === 'az' ? 'za' : 'az';
  if (criterion === 'added') return mode === 'added' ? 'added-asc' : 'added';
  return mode === 'messages' ? 'messages-asc' : 'messages';
}

export function characterSortOptions(sortMode, onChange) {
  const mode = normalizeCharacterSortMode(sortMode);
  return [
    {
      id: 'messages',
      label: 'Recent',
      icon: mode === 'messages-asc' ? 'arrowUp' : 'arrowDown',
      active: mode === 'messages' || mode === 'messages-asc',
      title: mode === 'messages-asc' ? 'Last chat: oldest first. Click for newest first.' : 'Last chat: newest first. Click to change order.',
      onClick: () => onChange?.(nextCharacterSortMode(mode, 'messages')),
    },
    {
      id: 'added',
      label: 'Addition',
      icon: mode === 'added-asc' ? 'arrowUp' : 'arrowDown',
      active: mode === 'added' || mode === 'added-asc',
      title: mode === 'added-asc' ? 'Addition: oldest first. Click for newest first.' : 'Addition: newest first. Click to change order.',
      onClick: () => onChange?.(nextCharacterSortMode(mode, 'added')),
    },
    {
      id: 'alphabetical',
      label: mode === 'za' ? 'Z–A' : 'A–Z',
      active: mode === 'az' || mode === 'za',
      title: mode === 'za' ? 'Alphabetical: Z–A. Click for A–Z.' : 'Alphabetical: A–Z. Click to change order.',
      onClick: () => onChange?.(nextCharacterSortMode(mode, 'alphabetical')),
    },
  ];
}