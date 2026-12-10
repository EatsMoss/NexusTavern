const MAX_PROMPT_LENGTH = 16000;

export function normalizeImagePromptInstruction(value = '') {
  if (typeof value !== 'string' || value.length > MAX_PROMPT_LENGTH) {
    throw new Error('Image prompt instruction must be text no longer than 16,000 characters.');
  }
  return value;
}

export function createGenerateImageTool(instruction = '', aspectRatios = null) {
  normalizeImagePromptInstruction(instruction);
  const tool = {
    ...GENERATE_IMAGE_TOOL,
    parameters: structuredClone(GENERATE_IMAGE_TOOL.parameters),
  };
  if (aspectRatios !== null) {
    if (aspectRatios.length) tool.parameters.properties.aspect_ratio.enum = [...aspectRatios];
    else delete tool.parameters.properties.aspect_ratio;
    tool.validateArguments = (args) => {
      GENERATE_IMAGE_TOOL.validateArguments(args);
      if (Object.hasOwn(args, 'aspect_ratio') && !aspectRatios.includes(args.aspect_ratio)) {
        throw new Error('This image aspect ratio is not available in the workflow.');
      }
      return args;
    };
  }
  return tool;
}

export const GENERATE_IMAGE_TOOL = {
  name: 'generate_image',
  description: 'Generate an image using the configured workflow. Describe the requested image with a positive prompt and an optional negative prompt.',
  parameters: {
    type: 'object',
    properties: {
      positive_prompt: { type: 'string', description: 'Description of the requested image.', minLength: 1, maxLength: MAX_PROMPT_LENGTH },
      negative_prompt: { type: 'string', description: 'Optional elements to exclude.', maxLength: MAX_PROMPT_LENGTH },
      aspect_ratio: { type: 'string', description: 'Optional width:height ratio, such as 1:1 or 2:3. Honor an explicitly requested ratio; otherwise choose a suitable available ratio.', pattern: '^[1-9][0-9]{0,3}:[1-9][0-9]{0,3}$', maxLength: 9 },
    },
    required: ['positive_prompt'],
    additionalProperties: false,
  },
  validateArguments(args) {
    if (Object.keys(args).some((key) => !['positive_prompt', 'negative_prompt', 'aspect_ratio'].includes(key))) {
      throw new Error('Unknown image tool argument');
    }
    if (typeof args.positive_prompt !== 'string' || !args.positive_prompt.trim()
      || args.positive_prompt.length > MAX_PROMPT_LENGTH) {
      throw new Error('Invalid positive prompt');
    }
    if (Object.hasOwn(args, 'negative_prompt') && (typeof args.negative_prompt !== 'string'
      || args.negative_prompt.length > MAX_PROMPT_LENGTH)) {
      throw new Error('Invalid negative prompt');
    }
    if (Object.hasOwn(args, 'aspect_ratio') && (typeof args.aspect_ratio !== 'string'
      || !/^[1-9]\d{0,3}:[1-9]\d{0,3}$/.test(args.aspect_ratio))) throw new Error('Invalid image aspect ratio');
    return args;
  },
};