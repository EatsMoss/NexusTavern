/** Builds macro context from ST-compatible records without mutating source data. */
export function buildMacroContext({ card = {}, messages = [], metadata = {}, settings = {},
  userName = 'User', modelId = '', chatId = '', input = '', generationType = 'normal',
  maxContextTokens = 0, maxResponseTokens = 0, now = new Date() } = {}) {
  const last = messages.at(-1);
  const textOf = (message) => String(message?.swipes?.[message.swipe_id ?? message.swipeId ?? 0]
    ?? message?.mes ?? message?.text ?? '');
  const lastUser = messages.findLast((message) => !message.is_system && (message.is_user ?? message.isUser ?? message.role === 'user'));
  const lastChar = messages.findLast((message) => !message.is_system && message.role !== 'system' && !(message.is_user ?? message.isUser ?? message.role === 'user'));
  const main = settings.power_user?.sysprompt?.content || '';
  const noteSettings = settings.extension_settings?.note || {};
  return {
    charName: card.nickname || card.name || 'Character', userName, modelId, chatId, input, now,
    variables: new Map(Object.entries(metadata.variables || {})),
    globalVariables: new Map(Object.entries(settings.extension_settings?.variables?.global || {})),
    pickSeed: metadata.pickSeed || '', lastGenerationType: generationType,
    lastMessage: textOf(last), lastUserMessage: textOf(lastUser), lastCharMessage: textOf(lastChar),
    lastMessageId: messages.length - 1, lastUserMessageDate: lastUser?.send_date ?? lastUser?.sendDate,
    currentSwipeId: Number(last?.swipe_id ?? last?.swipeId ?? 0) + 1,
    lastSwipeId: Math.max(1, last?.swipes?.length || last?.swipeCount || 0),
    maxContextTokens, maxResponseTokens, maxPrompt: Math.max(0, maxContextTokens - maxResponseTokens),
    charDescription: card.description || '', charPersonality: card.personality || '', charScenario: card.scenario || '',
    charDepthPrompt: card.extensions?.depth_prompt?.prompt || '', charCreatorNotes: card.creator_notes || '',
    charVersion: card.character_version || '', charSystemPrompt: card.system_prompt || '',
    charPostHistory: card.post_history_instructions || '', mesExamplesRaw: card.mes_example || '',
    greetings: [card.first_mes || '', ...(card.alternate_greetings || [])],
    defaultSystemPrompt: main, systemPrompt: card.system_prompt || main,
    authorsNote: metadata.note_prompt || '', charAuthorsNote: card.extensions?.depth_prompt?.prompt || '',
    defaultAuthorsNote: noteSettings.default || '',
    reasoningPrefix: settings.power_user?.reasoning?.prefix || '',
    reasoningSuffix: settings.power_user?.reasoning?.suffix || '',
    reasoningSeparator: settings.power_user?.reasoning?.separator || '',
  };
}