export class DecisionError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const text = (value) => typeof value === 'string' && value.trim().length > 0;
const record = (value) => value !== null && typeof value === 'object' &&
  !Array.isArray(value);

export function decisionQuestions(provider, questions) {
  const entries = record(questions) ? Object.entries(questions) : [];
  if (!entries.length) throw new DecisionError('Supply at least one question.');
  if ((provider === 'openai' && entries.length > 400) ||
      (provider === 'gemini' && entries.length > 1000)) {
    throw new DecisionError('Too many questions for this provider.');
  }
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
    const max = score && provider !== 'gemini' ? 10 : 255;
    if (values.length < 2 || values.length > max || !values.every(text) ||
        (choice && !Object.keys(criteria).every(text))) {
      throw new DecisionError(`Supply 2 to ${max} nonempty criteria.`);
    }
    return [name, { type, instructions, criteria }];
  }));
}

function matchesMedia(type, mime, bytes) {
  const starts = (prefix) => bytes.subarray(0, prefix.length).equals(prefix);
  const tag = (offset) => bytes.toString('latin1', offset, offset + 4);
  if (type === 'image') {
    return (mime === 'image/jpeg' && starts(Buffer.from('ffd8ff', 'hex'))) ||
      (mime === 'image/png' && starts(Buffer.from('89504e470d0a1a0a', 'hex')));
  }
  if (type === 'document') {
    return mime === 'application/pdf' && starts(Buffer.from('%PDF-'));
  }
  if (type !== 'audio' && type !== 'video') return false;
  if (mime === `${type}/mp4`) return tag(4) === 'ftyp';
  if (mime === `${type}/webm`) return starts(Buffer.from('1a45dfa3', 'hex'));
  if (type === 'video') return mime === 'video/quicktime' && tag(4) === 'ftyp';
  switch (mime) {
    case 'audio/wav': return tag(0) === 'RIFF' && tag(8) === 'WAVE';
    case 'audio/ogg': return tag(0) === 'OggS';
    case 'audio/flac': return tag(0) === 'fLaC';
    case 'audio/mp3':
    case 'audio/mpeg':
      return starts(Buffer.from('ID3')) ||
        (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0);
    default: return false;
  }
}

export function decisionInput(provider, input) {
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
    if ((provider !== 'gemini' && type !== 'image') || !text(data)) {
      throw new DecisionError('Unsupported input for this decision provider.');
    }
    const bytes = Buffer.from(data, 'base64');
    if (bytes.toString('base64') !== data || !matchesMedia(type, mimeType, bytes)) {
      throw new DecisionError('Check the media type and inline base64 data.');
    }
  }
  return input;
}
