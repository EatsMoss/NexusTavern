import { fileTypeFromBuffer } from 'file-type';

export class DecisionError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const text = (value) => typeof value === 'string' && value.trim().length > 0;
const record = (value) => value !== null && typeof value === 'object' &&
  !Array.isArray(value);

export function decisionQuestions(questions) {
  const entries = record(questions) ? Object.entries(questions) : [];
  if (!entries.length) throw new DecisionError('Supply at least one question.');

  return Object.fromEntries(entries.map(([name, question]) => {
    if (!text(name) || !record(question)) {
      throw new DecisionError('Supply named questions.');
    }
    const { type, instructions, criteria } = question;
    if ((instructions !== undefined || type === 'noul') && !text(instructions)) {
      throw new DecisionError('Supply text instructions.');
    }
    if (type === 'noul' && criteria === undefined) {
      return [name, { type, instructions }];
    }
    const choice = type === 'choice' && record(criteria);
    const score = type === 'score' && Array.isArray(criteria);
    if (!choice && !score) {
      throw new DecisionError('Use noul, choice or score with matching criteria.');
    }
    const values = Object.values(criteria);
    if (!values.length || !values.every(text) ||
        (choice && !Object.keys(criteria).every(text))) {
      throw new DecisionError('Supply nonempty criteria.');
    }
    return [name, { type, instructions, criteria }];
  }));
}

const mediaTypes = {
  image: ['image/jpeg', 'image/png'],
  document: ['application/pdf'],
  video: ['video/mp4', 'video/webm', 'video/quicktime'],
  audio: ['audio/mp4', 'audio/webm', 'audio/wav', 'audio/ogg', 'audio/flac',
    'audio/mpeg', 'audio/mp3'],
};

async function matchesMedia(type, mime, bytes) {
  if (!Object.hasOwn(mediaTypes, type) || !mediaTypes[type].includes(mime)) {
    return false;
  }
  const detected = await fileTypeFromBuffer(bytes).catch(() => undefined);
  return detected?.mime === (mime === 'audio/mp3' ? 'audio/mpeg' : mime);
}

export async function decisionInput(provider, input) {
  if (text(input)) return input;
  if (!Array.isArray(input) || !input.length) {
    throw new DecisionError('Supply text or an ordered list of input blocks.');
  }
  for (const block of input) {
    if (!record(block)) throw new DecisionError('Invalid input block.');
    const { type, mimeType, data } = block;
    if (type === 'text' && text(block.text)) continue;
    if (type === 'json' && provider !== 'gemini' && block.value !== undefined) {
      continue;
    }
    if (!text(type) || (provider !== 'gemini' && type !== 'image') || !text(data)) {
      throw new DecisionError('Unsupported input for this decision provider.');
    }
    const bytes = Buffer.from(data, 'base64');
    if (bytes.toString('base64') !== data ||
        !await matchesMedia(type, mimeType, bytes)) {
      throw new DecisionError('Check the media type and inline base64 data.');
    }
  }
  return input;
}
