const FAMILIES = {
  Names: [
    ['user', 'Active user name'], ['char', 'Character name'], ['group', 'Group member names'],
    ['groupNotMuted', 'Unmuted group member names'], ['charIfNotGroup', 'Character name outside group chats'],
    ['notChar', 'Participant names except the character'],
  ],
  Character: [
    ['description', 'Character description'], ['personality', 'Character personality'],
    ['scenario', 'Character scenario'], ['persona', 'Active persona description'],
    ['charPrompt', 'Character system prompt'], ['charInstruction', 'Character post-history instructions'],
    ['charDepthPrompt', 'Character depth prompt'], ['charCreatorNotes', 'Character creator notes'],
    ['charVersion', 'Character version'], ['charFirstMessage', 'First character greeting'],
    ['greetings', 'Character greetings by index', false, 'greetings[0]'],
    ['mesExamples', 'Example dialogues'], ['mesExamplesRaw', 'Raw example dialogues'],
    ['original', 'Original text supplied by the caller'],
  ],
  Structured: [
    ['card', 'Active character card', false, 'card.name'],
    ['characters', 'Active participants', false, 'characters[0].name'],
    ['profile', 'Active persona', false, 'profile.name'],
    ['messages', 'Chat history', false, 'messages.last.text'],
  ],
  History: [
    ['lastMessage', 'Last chat message'], ['lastChatMessage', 'Alias for lastMessage'],
    ['lastUserMessage', 'Last user message'], ['lastCharMessage', 'Last character message'],
    ['lastMessageId', 'Last message index, starting at zero'], ['allChatRange', 'Full chat message index range'],
    ['currentSwipeId', 'Current swipe number, starting at one'], ['lastSwipeId', 'Last swipe number'],
    ['firstIncludedMessageId', 'First message included in the compiled prompt'],
    ['firstDisplayedMessageId', 'First displayed message; display context only'],
  ],

  Dates: [
    ['time', 'Local time; as a filter, time at a UTC offset', false, 'time', true],
    ['date', 'Current date'], ['weekday', 'Current weekday'],
    ['isodate', 'Current date as YYYY-MM-DD'], ['isotime', 'Current time as HH:mm'],
    ['datetimeformat', 'Format the current date', true, "'YYYY-MM-DD' | datetimeformat"],
    ['timeDiff', 'Duration between dates', true, "'2026-01-02' | timeDiff: '2026-01-01'"],
    ['idleDuration', 'Time since the last user message'],
  ],
  Runtime: [
    ['model', 'Selected model ID'], ['maxPrompt', 'Available prompt token budget'],
    ['maxContextTokens', 'Context token limit'], ['maxResponseTokens', 'Response token limit'],
    ['lastGenerationType', 'Current generation type'], ['input', 'Input supplied by the caller'],
    ['isMobile', 'Mobile state when supplied by the client'],
  ],
  Templates: [
    ['systemPrompt', 'Selected system prompt'], ['defaultSystemPrompt', 'Default system prompt'],
    ['authorsNote', 'Active author note'], ['charAuthorsNote', 'Character author note'],
    ['defaultAuthorsNote', 'Default author note'], ['chatSeparator', 'Example dialogue separator'],
    ['chatStart', 'Chat start template'], ['reasoningPrefix', 'Reasoning prefix template'],
    ['reasoningSuffix', 'Reasoning suffix template'], ['reasoningSeparator', 'Reasoning separator template'],
  ],
  Utilities: [
    ['newline', 'Insert line breaks', false, 'newline', true],
    ['space', 'Insert spaces', false, 'space', true],
    ['noop', 'Empty text'],
    ['reverse_text', 'Reverse text', true, "'text' | reverse_text"],
    ['hasExtension', 'Check for an extension', true, "'extension' | hasExtension"],
    ['outlet', 'Read a World Info outlet', true, "'key' | outlet"],
  ],
  Variables: [
    ['variables', 'Read a chat variable', false, "variables['key']"],
    ['globalVariables', 'Read a global variable', false, "globalVariables['key']"],
  ],
};

const VARIABLE_OPERATIONS = {
  add: 'Add to', inc: 'Increment', dec: 'Decrement', has: 'Check for', delete: 'Delete',
};
for (const [operation, description] of Object.entries(VARIABLE_OPERATIONS)) {
  for (const scope of ['', 'global']) {
    const name = `${operation}${scope}var`;
    FAMILIES.Variables.push([
      name, `${description} a ${scope || 'chat'} variable`, true,
      `'key' | ${name}${operation === 'add' ? ': 2' : ''}`,
    ]);
  }
}

const INSTRUCT_SUFFIXES = [
  'StoryStringPrefix', 'StoryStringSuffix', 'UserPrefix', 'UserSuffix', 'AssistantPrefix',
  'AssistantSuffix', 'Separator', 'SystemPrefix', 'SystemSuffix', 'FirstAssistantPrefix',
  'LastAssistantPrefix', 'FirstUserPrefix', 'LastUserPrefix', 'Stop', 'UserFiller', 'SystemInstructionPrefix',
];
FAMILIES.Templates.push(...INSTRUCT_SUFFIXES.map((suffix) => [
  `instruct${suffix}`, `Selected Instruct template: ${suffix}; prompt context only`,
]));

/** Discovery metadata only: listing macros never evaluates them or mutates variables. */
export const MACRO_CATALOG = Object.freeze(Object.entries(FAMILIES).flatMap(([category, entries]) =>
  entries.map(([name, description, requiresArgument = false, , filter = requiresArgument]) => Object.freeze({
    name, description, category, requiresArgument, filter,
  }))));

export const MACRO_EXAMPLES = Object.freeze(Object.fromEntries(Object.values(FAMILIES)
  .flatMap((entries) => entries.map(([name, , , example = name]) => [name, example]))));