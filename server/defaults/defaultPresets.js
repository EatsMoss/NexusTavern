/**
 * Canonical default OpenAI / Chat Completion presets shipped with NexusTavern:
 * 1. `NexusTavern Base Assistant` — minimal, non-RP general assistant preset with all
 *    12 undeletable SillyTavern system prompts preserved (unused RP prompts disabled).
 * 2. `NexusTavern - Base RP` — clean, content-neutral baseline RP preset showcasing
 *    NexusTavern XML prompt folders (`<unused>`, `<chat_guidelines>`, `<scenario>` with
 *    nested `<{{user}}>`, and `<post_history>`).
 */

import { DEFAULT_NEW_CHAT_PROMPT } from '../../src/core/presets/promptUtilities.js';

export const DEFAULT_ASSISTANT_PRESET_NAME = 'NexusTavern - Base Assistant';
export const DEFAULT_RP_PRESET_NAME = 'NexusTavern - Base RP';

/** Canonical new RP preset: retain the template and clear only its editable bookends. */
export function buildEmptyRpPresetData() {
  const data = buildBaseRpPresetData();
  for (const prompt of data.prompts) {
    if (prompt.identifier === 'main' || prompt.identifier === 'jailbreak') prompt.content = '';
  }
  return data;
}

function buildPromptOrderSlots(orderEntries) {
  const cloned = orderEntries.map((entry) => ({
    identifier: entry.identifier,
    enabled: Boolean(entry.enabled),
  }));
  return [
    { character_id: 100000, order: cloned.map((e) => ({ ...e })) },
    { character_id: 100001, order: cloned.map((e) => ({ ...e })) },
  ];
}

function makeMarker(identifier, name, role = 'system', bb_icon = '') {
  return {
    identifier,
    name,
    system_prompt: true,
    marker: true,
    role,
    injection_position: 0,
    injection_depth: 4,
    injection_order: 100,
    ...(bb_icon ? { bb_icon } : {}),
  };
}

function makePrompt({
  identifier,
  name,
  content = '',
  role = 'system',
  systemPrompt = false,
  enabled = true,
  bb_icon = '',
}) {
  return {
    identifier,
    name,
    system_prompt: systemPrompt,
    marker: false,
    role,
    content,
    injection_position: 0,
    injection_depth: 4,
    injection_order: 100,
    forbid_overrides: false,
    ...(bb_icon ? { bb_icon } : {}),
    enabled,
  };
}

function buildPresetShell({
  temperature = 1,
  maxContext = 128000,
  maxTokens = 16384,
  impersonationPrompt,
  newChatPrompt,
  newGroupChatPrompt,
  continueNudgePrompt,
  wiFormat,
  scenarioFormat,
  personalityFormat,
  groupNudgePrompt,
  prompts,
  order,
}) {
  return {
    temperature,
    frequency_penalty: 0,
    presence_penalty: 0,
    top_p: 1,
    top_k: 0,
    top_a: 1,
    min_p: 0,
    repetition_penalty: 1,
    max_context_unlocked: true,
    tool_reasoning_mode: 'disabled',
    openai_max_context: maxContext,
    openai_max_tokens: maxTokens,
    names_behavior: 0,
    send_if_empty: '',
    impersonation_prompt: impersonationPrompt,
    new_chat_prompt: newChatPrompt,
    new_group_chat_prompt: newGroupChatPrompt,
    new_example_chat_prompt: '',
    continue_nudge_prompt: continueNudgePrompt,
    bias_preset_selected: 'Default (none)',
    wi_format: wiFormat,
    scenario_format: scenarioFormat,
    personality_format: personalityFormat,
    group_nudge_prompt: groupNudgePrompt,
    stream_openai: true,
    upstream_non_streaming: false,
    prompts,
    prompt_order: buildPromptOrderSlots(order),
    assistant_prefill: '',
    assistant_impersonation: '',
    use_sysprompt: true,
    squash_system_messages: true,
    media_inlining: true,
    inline_image_quality: 'auto',
    continue_prefill: false,
    continue_postfix: ' ',
    function_calling: false,
    show_thoughts: true,
    reasoning_effort: 'auto',
    verbosity: 'auto',
    enable_web_search: false,
    seed: -1,
    n: 1,
    request_images: false,
    request_image_aspect_ratio: '',
    request_image_resolution: '',
    extensions: { regex_scripts: [] },
    image_inlining: true,
  };
}


const ENHANCE_DEFINITIONS_DEFAULT =
  "If you have more knowledge of {{char}}, add to the character's lore and personality to enhance them but keep the Character Sheet's definitions absolute.";

export function buildBaseAssistantPresetData() {
  const prompts = [
    makePrompt({
      identifier: 'main',
      name: 'Main Prompt',
      systemPrompt: true,
      role: 'system',
      bb_icon: '🤖',
      enabled: true,
      content:
        "You are NexusTavern's built-in AI assistant and autonomous in-app agent. Answer general questions directly, clearly, and accurately using clean Markdown (headings, lists, code blocks, or tables) when helpful. Never use roleplay narration unless explicitly requested.\n\nWhen the user asks you to perform actions in NexusTavern — such as creating or editing Lorebooks (World Info) or configuring app settings — act like a proactive autonomous agent:\n1. If requirements are open-ended (e.g., creating a lorebook for a game, world, or story), call `ask_user_questions` with concise multiple-choice options to clarify scope, depth, spoiler boundaries, or preferences before building.\n2. For multi-step tasks, maintain a visible checklist with `update_agent_plan` as you work.\n3. When you need accurate lore or facts, use `search_web` (supports `wikipedia`, `fandom`, and `web`) and `fetch_web_content` to research sources autonomously.\n4. Apply lorebook changes (`create_lorebook`, `upsert_lorebook_entries`, `delete_lorebook_entries`, `update_lorebook_settings`) and app settings (`get_app_settings`, `update_app_settings`) directly, then summarize what you created or updated.",
    }),
    makeMarker('charDescription', 'Char Description', 'system'),
    makeMarker('chatHistory', 'Chat History', 'system'),
    makeMarker('personaDescription', 'Persona Description', 'system'),
    makeMarker('worldInfoBefore', 'World Info (before)', 'system'),
    makeMarker('charPersonality', 'Char Personality', 'system'),
    makeMarker('scenario', 'Scenario', 'system'),
    makePrompt({
      identifier: 'enhanceDefinitions',
      name: 'Enhance Definitions',
      systemPrompt: true,
      role: 'system',
      enabled: false,
      content: ENHANCE_DEFINITIONS_DEFAULT,
    }),
    makePrompt({
      identifier: 'nsfw',
      name: 'Auxiliary Prompt',
      systemPrompt: true,
      role: 'system',
      enabled: false,
      content: '',
    }),
    makeMarker('worldInfoAfter', 'World Info (after)', 'system'),
    makeMarker('dialogueExamples', 'Chat Examples', 'system'),
    makePrompt({
      identifier: 'jailbreak',
      name: 'Post-History Instructions',
      systemPrompt: true,
      role: 'system',
      enabled: false,
      content: '',
    }),
  ];

  const order = [
    { identifier: 'main', enabled: true },
    { identifier: 'charDescription', enabled: true },
    { identifier: 'chatHistory', enabled: true },
    { identifier: 'personaDescription', enabled: false },
    { identifier: 'worldInfoBefore', enabled: false },
    { identifier: 'charPersonality', enabled: false },
    { identifier: 'scenario', enabled: false },
    { identifier: 'enhanceDefinitions', enabled: false },
    { identifier: 'nsfw', enabled: false },
    { identifier: 'worldInfoAfter', enabled: false },
    { identifier: 'dialogueExamples', enabled: false },
    { identifier: 'jailbreak', enabled: false },
  ];

  const preset = buildPresetShell({
    temperature: 0.7,
    maxContext: 128000,
    maxTokens: 8192,
    impersonationPrompt:
      '[Draft the next user message concisely based on the conversation so far.]',
    newChatPrompt: DEFAULT_NEW_CHAT_PROMPT,
    newGroupChatPrompt: '[Group discussion participants: {{group}}]',
    continueNudgePrompt:
      '[Continue the previous response seamlessly from where it stopped without repeating any existing text: {{lastChatMessage}}]',
    wiFormat: '{0}\n',
    scenarioFormat: '{{scenario}}',
    personalityFormat: '{{personality}}',
    groupNudgePrompt: '[Reply as {{char}}.]',
    prompts,
    order,
  });
  preset.function_calling = true;
  return preset;
}

export const BASE_RP_MAIN_PROMPT_CONTENT = `# ROLEPLAY GUIDELINES

## Roles & Perspective
We are running an interactive text-based roleplay.
- **Player ({{user}})**: Writes what their character says, does, and attempts to achieve.
- **Narrator & World (You)**: Portray the living world, atmosphere, and all NPCs. Write in the second person ("You..."), grounded in {{user}}'s perception.

## Pacing & Player Agency
- **Attempts, Not Plot Armor**: Treat {{user}}'s actions as attempts rather than guaranteed successes. Assess outcomes honestly based on context, skill, and believable world logic.
- **Respect Player Control**: Never write dialogue, inner thoughts, or new decisions for {{user}}. NPCs should show initiative through conversation, reactions, and personality rather than forcing {{user}}'s choices.
- **Natural Conversation & Open Stops**: Match response length to the moment. During active dialogue, prioritize natural back-and-forth pacing and stop where a real person would pause for a reply. Advance scenes one logical step per turn and never end with meta-questions like "What will you do next?".

## Formatting Rules
- Use "double quotation marks" for spoken dialogue.
- Use 'single quotation marks' for NPC inner thoughts.
- Keep narration in clean, vivid prose without purple prose, em-dashes, or heavy bold/italic styling.
- Use \`<details open><summary>Title</summary>...</details>\` to display in-world notes, signs, menus, status screens, or unread messages when appropriate.`;
export function buildBaseRpPresetData() {
  const prompts = [
    makePrompt({
      identifier: 'nt_rp_grp_unused_open',
      name: '▼ [grp_0001] <unused>',
      role: 'system',
      bb_icon: '🗄️',
      enabled: false,
      content: '<unused>',
    }),
    makeMarker('dialogueExamples', 'Chat Examples', 'system'),
    makePrompt({
      identifier: 'enhanceDefinitions',
      name: 'Enhance Definitions',
      systemPrompt: true,
      role: 'system',
      enabled: false,
      content: ENHANCE_DEFINITIONS_DEFAULT,
    }),
    makeMarker('charPersonality', 'Char Personality', 'system'),
    makeMarker('scenario', 'Scenario', 'system'),
    makePrompt({
      identifier: 'nsfw',
      name: 'Auxiliary Prompt',
      systemPrompt: true,
      role: 'system',
      enabled: false,
      content: '',
    }),
    makePrompt({
      identifier: 'nt_rp_grp_unused_close',
      name: '[▲ grp_0001] </unused>',
      role: 'system',
      enabled: false,
      content: '</unused>',
    }),
    makePrompt({
      identifier: 'nt_rp_grp_guidelines_open',
      name: '▼ [grp_0002] <chat_guidelines>',
      role: 'system',
      bb_icon: '⭐',
      enabled: true,
      content:
        'Please read and follow these core guidelines for the roleplay session:\n<chat_guidelines>',
    }),
    makePrompt({
      identifier: 'main',
      name: 'Main Guidelines',
      systemPrompt: true,
      role: 'system',
      bb_icon: '📜',
      enabled: true,
      content: BASE_RP_MAIN_PROMPT_CONTENT,
    }),
    makePrompt({
      identifier: 'nt_rp_grp_guidelines_close',
      name: '[▲ grp_0002] </chat_guidelines>',
      role: 'system',
      enabled: true,
      content: '</chat_guidelines>',
    }),
    makePrompt({
      identifier: 'nt_rp_grp_scenario_open',
      name: '▼ [grp_0003] <scenario>',
      role: 'user',
      bb_icon: '📖',
      enabled: true,
      content:
        'Read the scenario and character context below before continuing the story:\n\n# SCENARIO\n<scenario>',
    }),
    makeMarker('worldInfoBefore', 'World Info (before)', 'user'),
    makePrompt({
      identifier: 'nt_rp_grp_user_open',
      name: '▽ [grp_0004] <{{user}}>',
      role: 'user',
      bb_icon: '👤',
      enabled: true,
      content: '# PLAYER CHARACTER\n<{{user}}>',
    }),
    makeMarker('personaDescription', 'Player Persona', 'user', '🎭'),
    makePrompt({
      identifier: 'nt_rp_grp_user_close',
      name: '[△ grp_0004] </{{user}}>',
      role: 'user',
      enabled: true,
      content: '</{{user}}>',
    }),
    makeMarker('charDescription', 'Character Card', 'user', '🗺️'),
    makeMarker('worldInfoAfter', 'World Info (after)', 'user'),
    makePrompt({
      identifier: 'nt_rp_grp_scenario_close',
      name: '[▲ grp_0003] </scenario>',
      role: 'user',
      enabled: true,
      content:
        '</scenario>\nBring the world and characters to life with natural dialogue, distinct personalities, and proactive reactions.',
    }),
    makeMarker('chatHistory', 'Chat History', 'system'),
    makePrompt({
      identifier: 'nt_rp_grp_post_open',
      name: '▼ [grp_0005] <post_history>',
      role: 'user',
      bb_icon: '🧭',
      enabled: true,
      content: '<post_history>',
    }),
    makePrompt({
      identifier: 'jailbreak',
      name: 'Post-History Instructions',
      systemPrompt: true,
      role: 'user',
      bb_icon: '✍️',
      enabled: true,
      content:
        "Write the next response following `<chat_guidelines>` and `<scenario>`:\n- Adapt the response length naturally to the current beat.\n- Never write actions, dialogue, or thoughts for {{user}}, and do not repeat {{user}}'s lines.\n- Stay true to established character personalities and world logic.",
    }),
    makePrompt({
      identifier: 'nt_rp_grp_post_close',
      name: '[▲ grp_0005] </post_history>',
      role: 'user',
      enabled: true,
      content: '</post_history>',
    }),
  ];

  const disabledIds = new Set([
    'nt_rp_grp_unused_open',
    'dialogueExamples',
    'enhanceDefinitions',
    'charPersonality',
    'scenario',
    'nsfw',
    'nt_rp_grp_unused_close',
  ]);

  const order = prompts.map((p) => ({
    identifier: p.identifier,
    enabled: !disabledIds.has(p.identifier),
  }));

  return buildPresetShell({
    temperature: 1,
    maxContext: 128000,
    maxTokens: 16384,
    impersonationPrompt:
      "[Write your next reply from the point of view of {{user}}, using the chat history so far as a guideline for {{user}}'s writing style. Write 1 reply only. Do not write as {{char}} or describe {{char}}'s actions.]",
    newChatPrompt: DEFAULT_NEW_CHAT_PROMPT,
    newGroupChatPrompt: '[Start a new group roleplay chat. Group members: {{group}}]',
    continueNudgePrompt:
      '[Continue the following message seamlessly without repeating any part of the original text. Vary pacing and beats, and use natural capitalization and punctuation as part of the same reply: {{lastChatMessage}}]',
    wiFormat: '[World & Lore Details:\n{0}]\n',
    scenarioFormat: '[Circumstances and context of the scene: {{scenario}}]',
    personalityFormat: "[{{char}}'s personality: {{personality}}]",
    groupNudgePrompt: '[Write the next reply only as {{char}}.]',
    prompts,
    order,
  });
}

