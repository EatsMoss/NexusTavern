/** Applies persisted lore fields while retaining every unrelated local card edit. */
export function mergeCardLoreBindings(card, savedCard) {
  if (!card || card.avatar !== savedCard?.avatar) return card;
  return {
    ...card,
    extensions: { ...(card.extensions || {}), world: String(savedCard.extensions?.world || '') },
    auxWorlds: Array.isArray(savedCard.auxWorlds) ? savedCard.auxWorlds : [],
  };
}