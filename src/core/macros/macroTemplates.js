const INSTRUCT_FIELDS = {
  StoryStringPrefix: 'story_string_prefix', StoryStringSuffix: 'story_string_suffix',
  UserPrefix: 'input_sequence', UserSuffix: 'input_suffix', AssistantPrefix: 'output_sequence',
  AssistantSuffix: 'output_suffix', Separator: 'separator_sequence', SystemPrefix: 'system_sequence',
  SystemSuffix: 'system_suffix', FirstAssistantPrefix: 'first_output_sequence',
  LastAssistantPrefix: 'last_output_sequence', FirstUserPrefix: 'first_input_sequence',
  LastUserPrefix: 'last_input_sequence', Stop: 'stop_sequence', UserFiller: 'user_alignment_message',
  SystemInstructionPrefix: 'system_instruction',
};

/** Reads template data only; this does not enable a Text Completion backend. */
export function buildMacroTemplateContext({ instruct = {}, context = {}, sysprompt = {}, reasoning = {} } = {}) {
  return {
    ...Object.fromEntries(Object.entries(INSTRUCT_FIELDS).map(([suffix, field]) => [`instruct${suffix}`, String(instruct[field] ?? '')])),
    defaultSystemPrompt: String(sysprompt.content ?? ''),
    chatSeparator: String(context.example_separator ?? ''), chatStart: String(context.chat_start ?? ''),
    reasoningPrefix: String(reasoning.prefix ?? ''), reasoningSuffix: String(reasoning.suffix ?? ''),
    reasoningSeparator: String(reasoning.separator ?? ''),
  };
}