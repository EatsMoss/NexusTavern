import { resolveDateMacro } from './macroDates.js';

const CONTEXT_KEYS = {
  original: 'original', model: 'modelId', persona: 'personaDescription',
  description: 'charDescription', personality: 'charPersonality', scenario: 'charScenario',
  mesexamples: 'mesExamples', mesexamplesraw: 'mesExamplesRaw', charprompt: 'charSystemPrompt',
  charinstruction: 'charPostHistory', chardepthprompt: 'charDepthPrompt',
  charcreatornotes: 'charCreatorNotes', charversion: 'charVersion',
  lastmessage: 'lastMessage', lastchatmessage: 'lastMessage', lastusermessage: 'lastUserMessage',
  lastcharmessage: 'lastCharMessage', lastmessageid: 'lastMessageId',
  firstincludedmessageid: 'firstIncludedMessageId', firstdisplayedmessageid: 'firstDisplayedMessageId',
  lastswipeid: 'lastSwipeId', currentswipeid: 'currentSwipeId', input: 'input',
  maxprompt: 'maxPrompt', maxcontexttokens: 'maxContextTokens', maxresponsetokens: 'maxResponseTokens',
  lastgenerationtype: 'lastGenerationType', systemprompt: 'systemPrompt', defaultsystemprompt: 'defaultSystemPrompt',
  authorsnote: 'authorsNote', charauthorsnote: 'charAuthorsNote', defaultauthorsnote: 'defaultAuthorsNote',
  chatseparator: 'chatSeparator', chatstart: 'chatStart', reasoningprefix: 'reasoningPrefix',
  reasoningsuffix: 'reasoningSuffix', reasoningseparator: 'reasoningSeparator',
  charprefix: 'charPrefix', charnegativeprefix: 'charNegativePrefix',
};

const INSTRUCT_KEYS = [
  'StoryStringPrefix', 'StoryStringSuffix', 'UserPrefix', 'UserSuffix', 'AssistantPrefix',
  'AssistantSuffix', 'Separator', 'SystemPrefix', 'SystemSuffix', 'FirstAssistantPrefix',
  'LastAssistantPrefix', 'FirstUserPrefix', 'LastUserPrefix', 'Stop', 'UserFiller', 'SystemInstructionPrefix',
];
for (const suffix of INSTRUCT_KEYS) CONTEXT_KEYS[`instruct${suffix.toLowerCase()}`] = `instruct${suffix}`;

export function resolveValueMacro(name, args, ctx) {
  const charName = String(ctx.charName || 'Character');
  const userName = String(ctx.userName || 'User');
  if (name === 'char') return charName;
  if (name === 'user') return userName;
  if (name === 'group') return String(ctx.groupMembers?.join(', ') ?? ctx.groupName ?? charName);
  if (name === 'groupnotmuted') return String(ctx.groupNotMuted?.join(', ') ?? charName);
  if (name === 'charifnotgroup') return ctx.isGroup ? '' : charName;
  if (name === 'notchar') return (ctx.participants || [userName, charName]).filter((value) => value !== charName).join(', ');
  if (name === 'ismobile') return ctx.isMobile === undefined ? undefined : String(Boolean(ctx.isMobile));
  if (name === 'allchatrange') return `0-${ctx.lastMessageId ?? -1}`;
  if (name === 'charfirstmessage') {
    const index = Number(args[0] || 0);
    return String(ctx.greetings?.[index] ?? (index === 0 ? ctx.charFirstMessage : '') ?? '');
  }
  if (name === 'hasextension') {
    if (!Array.isArray(ctx.extensions)) return undefined;
    return String((ctx.extensions || []).some((value) => value.toLowerCase() === String(args[0] || '').trim().toLowerCase()));
  }
  if (name === 'outlet') {
    if (!ctx.outlets) return undefined;
    const key = String(args[0] || '').trim();
    return String(ctx.outlets && Object.hasOwn(ctx.outlets, key) ? ctx.outlets[key] : '');
  }
  if (name === 'newline' || name === 'space') {
    const count = args.length ? Number(args[0]) : 1;
    if (!Number.isInteger(count) || count < 0 || count > 10000) return undefined;
    return (name === 'newline' ? '\n' : ' ').repeat(count);
  }
  if (name === 'reverse') return Array.from(args.join('::')).reverse().join('');
  if (name === 'noop') return '';
  if (Object.hasOwn(CONTEXT_KEYS, name)) {
    const value = ctx[CONTEXT_KEYS[name]];
    if (value === undefined && name !== 'mesexamples') return undefined;
    return String(value ?? (name === 'mesexamples' ? ctx.mesExamplesRaw : '') ?? '');
  }
  return resolveDateMacro(name, args, ctx);
}