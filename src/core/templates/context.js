import { buildMacroContext } from '../macros/macroContext.js';
import { renderTemplate } from './engine.js';

export function characterName(card) {
  return String(card.nickname || '').trim() || card.name || 'Character';
}

function cardContext(card, base, personaDescription = '') {
  const ctx = { ...base, charName: characterName(card) };
  const field = (source) => renderTemplate(source, ctx);
  const greetings = [
    field(card.first_mes),
    ...(Array.isArray(card.alternate_greetings)
      ? card.alternate_greetings.map(field) : []),
  ];
  const details = {
    ...ctx, greetings,
    mesExamplesRaw: field(card.mes_example),
    // Overrides require the original preset, which is only available later.
    charSystemPrompt: card.system_prompt ?? '',
    charPostHistory: card.post_history_instructions ?? '',
  };
  const description = (source) => renderTemplate(source, details).trim();
  return {
    ...details,
    charDescription: description(card.description),
    charPersonality: description(card.personality),
    charScenario: description(card.scenario),
    personaDescription: description(personaDescription),
  };
}

// Project the V2 prompt fields instead of publishing the entire stored card.
function templateCard(card, ctx) {
  return {
    name: card.name || 'Character',
    description: ctx.charDescription,
    personality: ctx.charPersonality,
    scenario: ctx.charScenario,
    first_mes: ctx.greetings[0],
    mes_example: ctx.mesExamplesRaw,
    system_prompt: ctx.charSystemPrompt,
    post_history_instructions: ctx.charPostHistory,
    alternate_greetings: ctx.greetings.slice(1),
  };
}

export function createPromptContext({
  card, group, persona, history, loadCard, initialMacroContext = {},
  chatId, modelId, maxContextTokens, maxResponseTokens, maxPrompt,
}) {
  const lastByRole = (role) =>
    history.findLast((m) => m.role === role)?.rawContent ?? '';
  const base = {
    ...initialMacroContext,
    userName: persona.userName,
    chatId, modelId, maxContextTokens, maxResponseTokens, maxPrompt,
    groupName: group?.name, isGroup: Boolean(group),
    lastMessageId: history.length - 1,
    lastMessage: history.at(-1)?.rawContent ?? '',
    lastUserMessage: lastByRole('user'),
    lastCharMessage: lastByRole('assistant'),
  };
  const active = cardContext(card, base, persona.description);
  const scope = templateScope({
    active, card, group, persona, history,
    memberContext: (member) => cardContext(member, base), loadCard,
  });
  return { macroCtx: { ...active, scope }, scope };
}

// The browser has only the visible history and local card summaries.
export function createDisplayContext({
  card, messages, userName, persona, chatId, modelId, metadata,
  globalVariables, group, cards = [],
}) {
  const active = {
    ...buildMacroContext({
      card, messages, userName, chatId, modelId, metadata,
      settings: { extension_settings: { variables: { global: globalVariables } } },
    }),
    personaDescription: persona?.description || '',
    groupName: group?.name, isGroup: Boolean(group),
  };
  const scope = templateScope({
    active, card, group, persona: { ...persona, userName },
    history: messages.map((m) => ({
      role: m.isUser ? 'user' : 'assistant', speakerName: m.sender,
      avatar: m.original_avatar ?? m.avatar, rawContent: m.text,
    })),
    loadCard: (id) => cards.find((item) => item.id === id),
    memberContext: (member) => buildMacroContext({ card: member }),
  });
  return { ...active, scope };
}

function templateScope({
  active, card, group, persona, history, memberContext, loadCard,
}) {
  const activeCard = templateCard(card, active);
  const roster = new Map();
  for (const avatar of group?.members ?? [card.avatar]) {
    if (group?.disabledMembers?.includes(avatar)) continue;
    if (avatar === card.avatar) {
      roster.set(avatar, activeCard);
      continue;
    }
    const member = loadCard(avatar);
    if (member) roster.set(avatar, templateCard(member, memberContext(member)));
  }

  // Index present cards by avatar, not by potentially duplicate display names.
  const indexes = new Map([...roster.keys()].map((key, i) => [key, i]));
  return {
    card: activeCard,
    characters: [...roster.values()],
    profile: {
      name: persona.userName,
      avatar: persona.avatar,
      description: active.personaDescription,
      role: persona.role,
      lorebook: persona.lorebook,
    },
    messages: history.map((m, index) => ({
      index,
      number: index + 1,
      role: m.role,
      sender: m.speakerName,
      characterIndex: m.role === 'user' ? -1 : group
        ? indexes.get(m.avatar) ?? -1 : 0,
      // A message supplied as a value is not another template source.
      text: m.rawContent ?? '',
    })),
  };
}
