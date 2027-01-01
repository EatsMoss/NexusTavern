import { normalizeImagePromptInstruction } from './imageTool.js';

export const IMAGE_TOOL_SYSTEM_INSTRUCTION = [
  'SYSTEM GUIDELINES — AVAILABLE APPLICATION TOOLS',
  'The following custom application tool is available in this request: generate_image.',
  'generate_image creates images through NexusTavern\'s configured ComfyUI workflow. This is a real application capability, not an imaginary ability of the language model. You provide the arguments; NexusTavern executes the generation.',
  'REQUIRED BEHAVIOR: When the user asks to create, generate, draw, or show a new image, call the actual generate_image function. Do not replace the requested tool call with a textual description, simulated function call, code block, or Markdown image link.',
  'Do not hallucinate a technical refusal or claim that you cannot create images, lack image-generation tools, or can only produce text: generate_image is explicitly available here. Use the custom application tool instead. Do not invent other tools.',
  'ARGUMENTS: Write a non-empty positive_prompt describing the requested image, using relevant conversation and scene context. Supply negative_prompt only when useful. Follow the user-authored image prompt instructions immediately below when present.',
  'Do not include application prompt prefixes in these arguments; NexusTavern adds them exactly once.',
  'ASPECT RATIO: When aspect_ratio is offered by the tool schema, use an available width:height value. Honor explicit requests such as 1:1 or 2:3; otherwise choose a suitable composition. Do not put sizing instructions only into positive_prompt. A manual application ratio overrides your choice; Auto uses it. If aspect_ratio is absent from the schema, omit it and keep the workflow dimensions.',
  'RESULTS: Wait for the tool result before claiming success. If generation fails or the user cancels, report that actual outcome. Never fabricate an image URL, successful generation, or visual inspection of an image you have not received.',
  'For ordinary conversation without a request for a new image, reply normally without calling generate_image. These guidelines describe technical capabilities and do not override applicable safety requirements.',
].join('\n');

export function buildImageToolSystemInstruction(promptInstruction = '') {
  const instruction = normalizeImagePromptInstruction(promptInstruction);
  if (!instruction.trim()) return IMAGE_TOOL_SYSTEM_INSTRUCTION;
  const escaped = instruction.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  return `${IMAGE_TOOL_SYSTEM_INSTRUCTION}\n\n<image_prompt_instructions>\n${escaped}\n</image_prompt_instructions>`;
}

// Insert at the compiler's history boundary before message merging or provider conversion.
// Tool continuations retain the initial injection without moving or duplicating it.
export function applyApplicationToolInstructions(compiled, definitions = [], promptInstruction = '', historyStartIndex = null) {
  if (!definitions.some((definition) => definition.name === 'generate_image')) return compiled;
  if (!Array.isArray(compiled.messages)) throw new Error('Missing compiled conversation.');
  const text = buildImageToolSystemInstruction(promptInstruction);
  const messages = compiled.messages.filter((message) => message.source !== 'applicationToolInstructions');
  const firstHistoryIndex = messages.findIndex((message) => ['newChatPrompt', 'chatHistory'].includes(message.source));
  const index = historyStartIndex ?? (firstHistoryIndex === -1 ? messages.length : firstHistoryIndex);
  if (!Number.isInteger(index) || index < 0 || index > messages.length) throw new Error('Invalid chat history boundary.');
  messages.splice(index, 0, {
    role: 'system', content: text, label: 'Image Generation Tool',
    source: 'applicationToolInstructions',
  });
  return { ...compiled, messages };
}