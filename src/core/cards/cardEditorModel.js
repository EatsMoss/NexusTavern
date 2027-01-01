/** Stable editable fields; runtime summaries and private portrait metadata do not dirty the card. */
export function serializeCardEditableSnapshot(card) {
  if (!card) return '';
  return JSON.stringify({
    name: card.name || '',
    description: card.description || '',
    creator_notes: card.creator_notes || '',
    first_mes: card.first_mes || '',
    alternate_greetings: card.alternate_greetings || [],
    group_only_greetings: card.group_only_greetings || [],
    personality: card.personality || '',
    scenario: card.scenario || '',
    mes_example: card.mes_example || '',
    system_prompt: card.system_prompt || '',
    post_history_instructions: card.post_history_instructions || '',
    creator: card.creator || '',
    character_version: card.character_version || '',
    nickname: card.nickname || '',
    talkativeness: String(card.talkativeness ?? '0.5'),
    embeddedTags: Array.isArray(card.embeddedTags) ? card.embeddedTags : [],
    extensions: card.extensions || {},
  });
}
