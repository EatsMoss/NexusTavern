// Runtime settings are user-owned; presets may carry an optional sampler snapshot.
export const DEFAULT_GENERATION_SETTINGS = Object.freeze({
  temperature: 1, top_p: 1, top_k: 0, min_p: 0, top_a: 0,
  frequency_penalty: 0, presence_penalty: 0, repetition_penalty: 1, seed: -1,
  openai_max_context: 16384, openai_max_tokens: 1000, max_context_unlocked: true,
  new_chat_prompt: 'Start a new chat', new_example_chat_prompt: '',
  new_group_chat_prompt: '[Start a new group RP chat. Group members: {{group}}]',
  group_nudge_prompt: '[Write the next reply only as {{char}}.]',
  continue_nudge_prompt: '[Continue your last message without repeating yourself.]',
  wi_format: '[Details of the fictional world the RP is set in:\n{0}]\n',
  scenario_format: '[Circumstances and context of the dialogue: {{scenario}}]',
  personality_format: "[{{char}}'s personality: {{personality}}]",
  impersonation_prompt: '', send_if_empty: '', names_behavior: 0, names_in_completion: false,
  squash_system_messages: true, custom_prompt_post_processing: '',
  continue_prefill: false, continue_postfix: ' ', media_inlining: true, inline_image_quality: 'auto',
  stream_openai: true, upstream_non_streaming: false,
  use_sysprompt: true, claude_use_sysprompt: true, use_makersuite_sysprompt: true,
  show_thoughts: true, reasoning_hidden: false, reasoning_effort: 'auto', openai_reasoning_effort: 'auto',
  verbosity: 'auto', web_search_mode: 'off', enable_web_search: false, gemini_service_tier: 'standard',
  custom_include_body: '', custom_exclude_body: '', custom_include_headers: '',
  load_samplers_on_preset_change: false,
});
export const SAMPLER_SETTING_KEYS = new Set([
  'temperature', 'top_p', 'top_k', 'min_p', 'top_a', 'frequency_penalty', 'presence_penalty',
  'freq_pen', 'pres_pen', 'repetition_penalty', 'seed', 'openai_max_context', 'openai_max_tokens',
  'max_context_unlocked', 'verbosity', 'gemini_service_tier',
]);

export function pickSamplerSettings(data = {}) {
  const picked = Object.fromEntries(Object.entries(data || {}).filter(([key, value]) =>
    SAMPLER_SETTING_KEYS.has(key) && value !== null && value !== undefined));
  if (picked.freq_pen !== undefined) picked.frequency_penalty = picked.freq_pen;
  if (picked.pres_pen !== undefined) picked.presence_penalty = picked.pres_pen;
  delete picked.freq_pen; delete picked.pres_pen;
  return picked;
}

// Strip only strictly global behavior/templates, retaining portable sampler values.
export function stripGlobalPresetSettings(data = {}) {
  return { ...stripGenerationSettings(data), ...pickSamplerSettings(data) };
}
const aliases = ['freq_pen', 'pres_pen'];
export const GENERATION_SETTING_KEYS = new Set([...Object.keys(DEFAULT_GENERATION_SETTINGS), ...aliases]);

export function pickGenerationSettings(data = {}) {
  return Object.fromEntries(Object.entries(data || {}).filter(([key]) => GENERATION_SETTING_KEYS.has(key)));
}

export function stripGenerationSettings(data = {}) {
  return Object.fromEntries(Object.entries(data || {}).filter(([key]) => !GENERATION_SETTING_KEYS.has(key)));
}

export function normalizeGenerationSettings(data = {}) {
  const picked = pickGenerationSettings(data);
  for (const key of Object.keys(picked)) {
    if (picked[key] === null || picked[key] === undefined) delete picked[key];
  }
  if (picked.freq_pen !== undefined) picked.frequency_penalty = picked.freq_pen;
  if (picked.pres_pen !== undefined) picked.presence_penalty = picked.pres_pen;
  delete picked.freq_pen; delete picked.pres_pen;
  if (!Object.hasOwn(picked, 'web_search_mode') && picked.enable_web_search === true) picked.web_search_mode = 'native';
  return { ...DEFAULT_GENERATION_SETTINGS, ...picked };
}

export function applyGenerationSettings(doc, settings) {
  return doc ? { ...doc, data: { ...stripGenerationSettings(doc.data), ...normalizeGenerationSettings(settings) } } : doc;
}