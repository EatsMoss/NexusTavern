import { MACRO_CATALOG } from '../macros/macroCatalog.js';
import { resolveDateMacro } from '../macros/macroDates.js';

// Structured fields come only from the public projection in data.scope.
const fields = MACRO_CATALOG
  .filter((entry) => !entry.requiresArgument && entry.category !== 'Structured')
  .map((entry) => entry.name);

function dictionary(values) {
  return values instanceof Map ? Object.fromEntries(values) : { ...values };
}

export function templateVariables(data) {
  const char = data.charName || 'Character';
  const user = data.userName || 'User';
  const participants = data.participants ?? [user, char];
  const greetings = data.greetings ?? [];
  const now = data.now ?? new Date();

  // Expose named fields only. The compiler context also contains private data.
  const values = Object.fromEntries(fields.map((key) => [key, data[key]]));
  return {
    ...values,
    char, user,
    group: data.groupMembers?.join(', ') ?? data.groupName ?? char,
    groupNotMuted: data.groupNotMuted?.join(', ')
      ?? (data.isGroup ? data.scope?.characters?.map((c) => c.name).join(', ') : null)
      ?? char,
    charIfNotGroup: data.isGroup ? '' : char,
    notChar: participants.filter((name) => name !== char).join(', '),
    description: data.charDescription ?? '',
    personality: data.charPersonality ?? '',
    scenario: data.charScenario ?? '',
    persona: data.personaDescription ?? '',
    charPrompt: data.charSystemPrompt ?? '',
    charInstruction: data.charPostHistory ?? '',
    charDepthPrompt: data.charDepthPrompt ?? '',
    charCreatorNotes: data.charCreatorNotes ?? '',
    greetings,
    charFirstMessage: greetings[0] ?? data.charFirstMessage ?? '',
    mesExamples: data.mesExamples ?? data.mesExamplesRaw ?? '',
    lastChatMessage: data.lastMessage ?? '',
    allChatRange: `0-${data.lastMessageId ?? -1}`,
    model: data.modelId ?? '',
    variables: dictionary(data.variables),
    globalVariables: dictionary(data.globalVariables),
    noop: '', space: ' ', newline: '\n',
    // Liquid reads these properties only when the template requests them.
    get time() { return resolveDateMacro('time', [], { now }); },
    get date() { return resolveDateMacro('date', [], { now }); },
    get weekday() { return resolveDateMacro('weekday', [], { now }); },
    get isodate() { return resolveDateMacro('isodate', [], { now }); },
    get isotime() { return resolveDateMacro('isotime', [], { now }); },
    get idleDuration() {
      return resolveDateMacro('idleduration', [], {
        now, lastUserMessageDate: data.lastUserMessageDate,
      });
    },
    ...data.scope,
  };
}
