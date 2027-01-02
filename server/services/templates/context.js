import { resolveMacros } from '../macroResolver.js';
import {
  cardText, replaceCardNames,
} from '../../../src/core/messages/cardMacros.js';

export function characterName(card) {
  return String(card.nickname || '').trim() || card.name || 'Character';
}

function cardContext(card, base, personaDescription = '') {
  const charName = characterName(card);
  const field = (value) => replaceCardNames(cardText(value), base.userName, charName);
  const ctx = {
    ...base,
    charName,
    firstMessage: field(card.first_mes),
    alternateGreetings: Array.isArray(card.alternate_greetings)
      ? card.alternate_greetings.map(field) : [],
    mesExamplesRaw: field(card.mes_example),
    charSystemPrompt: field(card.system_prompt),
    charPostHistory: field(card.post_history_instructions),
  };
  return {
    ...ctx,
    charDescription: resolveMacros(card.description, ctx).trim(),
    charPersonality: resolveMacros(card.personality, ctx).trim(),
    charScenario: resolveMacros(card.scenario, ctx).trim(),
    personaDescription: resolveMacros(personaDescription, ctx).trim(),
  };
}

function templateCard(card, ctx) {
  return {
    name: card.name || 'Character',
    description: ctx.charDescription,
    personality: ctx.charPersonality,
    scenario: ctx.charScenario,
    first_mes: ctx.firstMessage,
    mes_example: ctx.mesExamplesRaw,
    system_prompt: ctx.charSystemPrompt,
    post_history_instructions: ctx.charPostHistory,
    alternate_greetings: ctx.alternateGreetings,
  };
}

export function createPromptContext({
  card, group, persona, history, loadCard, initialMacroContext = {},
  variables, chatId, modelId,
  maxContextTokens, maxResponseTokens, maxPrompt,
}) {
  const base = {
    ...initialMacroContext,
    userName: persona.userName,
    variables: initialMacroContext.variables ?? new Map(
      Object.entries(variables ?? {}).map(([key, value]) => [key, String(value)]),
    ),
    chatId, modelId, maxContextTokens, maxResponseTokens, maxPrompt,
    groupName: group?.name,
    messageCount: history.length,
    lastMessage: cardText(history.at(-1)?.rawContent),
    lastUserMessage: cardText(history.findLast((m) => m.role === 'user')?.rawContent),
    lastCharMessage: cardText(history.findLast((m) => m.role === 'assistant')?.rawContent),
  };
  const macroCtx = cardContext(card, base, persona.description);
  const activeCard = templateCard(card, macroCtx);
  const roster = new Map();
  for (const avatar of group?.members ?? [card.avatar]) {
    if (group?.disabledMembers?.includes(avatar)) continue;
    if (avatar === card.avatar) {
      roster.set(avatar, activeCard);
      continue;
    }
    const member = loadCard(avatar);
    if (!member) continue;
    const ctx = cardContext(member, {
      ...base, variables: new Map(base.variables),
      globalVariables: new Map(base.globalVariables),
    });
    roster.set(avatar, templateCard(member, ctx));
  }

  // Index only present cards. Never expose filenames as character IDs.
  const indexes = new Map([...roster.keys()].map((key, i) => [key, i]));
  const scope = {
    char: macroCtx.charName,
    user: persona.userName,
    card: activeCard,
    characters: [...roster.values()],
    profile: {
      name: persona.userName,
      avatar: persona.avatar,
      description: macroCtx.personaDescription,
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
      text: cardText(m.rawContent),
    })),
  };
  return { macroCtx, scope };
}
