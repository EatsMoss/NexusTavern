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
    ['charVersion', 'Character version'], ['charFirstMessage', 'Character greeting; optional ::index'],
    ['mesExamples', 'Example dialogues'], ['mesExamplesRaw', 'Raw example dialogues'],
    ['original', 'Original text supplied by the caller'],
  ],
  History: [
    ['lastMessage', 'Last chat message'], ['lastChatMessage', 'Alias for lastMessage'],
    ['lastUserMessage', 'Last user message'], ['lastCharMessage', 'Last character message'],
    ['lastMessageId', 'Last message index, starting at zero'], ['allChatRange', 'Full chat message index range'],
    ['currentSwipeId', 'Current swipe number, starting at one'], ['lastSwipeId', 'Last swipe number'],
    ['firstIncludedMessageId', 'First message included in the compiled prompt'],
    ['firstDisplayedMessageId', 'First displayed message; display context only'],
  ],
  Random: [
    ['random', 'Random choice: ::option::option', true],
    ['pick', 'Stable choice: ::option::option', true], ['roll', 'Roll dice: ::d20 or ::2d6+1', true],
  ],
  Dates: [
    ['time', 'Current time; optional ::UTC+3'], ['date', 'Current date'], ['weekday', 'Current weekday'],
    ['isodate', 'Current date as YYYY-MM-DD'], ['isotime', 'Current time as HH:mm'],
    ['datetimeformat', 'Format the current date: ::YYYY-MM-DD', true],
    ['timeDiff', 'Duration between ::date::date', true], ['idleDuration', 'Time since the last user message'],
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
    ['newline', 'Line break; optional ::count'], ['space', 'Space; optional ::count'],
    ['noop', 'Empty text'], ['trim', 'Remove adjacent line breaks'],
    ['reverse', 'Reverse ::text', true], ['outlet', 'Activated World Info outlet: ::key', true],
    ['//', 'Comment removed during expansion', true],
  ],
};

const VARIABLE_OPERATIONS = {
  get: 'Read', set: 'Set ::name::value in', add: 'Add ::name::value to',
  inc: 'Increment', dec: 'Decrement', has: 'Check whether ::name exists in', delete: 'Delete ::name from',
};
FAMILIES.Variables = Object.entries(VARIABLE_OPERATIONS).flatMap(([operation, description]) =>
  ['', 'global'].map((scope) => [
    `${operation}${scope}var`,
    `${description} ${scope ? 'global' : 'chat'} variables${['get', 'inc', 'dec'].includes(operation) ? ': ::name' : ''}`,
    true,
  ]));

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
  entries.map(([name, description, requiresArgument = false]) => Object.freeze({
    name, description, category, requiresArgument,
  }))));