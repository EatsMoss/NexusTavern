import { randomUUID } from 'node:crypto';
import { fileTypeFromBuffer } from 'file-type';
import { DecisionError } from '../../src/core/api/decisionContract.js';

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

function systemOne(input, questions) {
  if (typeof input === 'string') return { state: input, questions };
  const assets = {};
  const state = input.map((block) => {
    if (block.type === 'text') return block.text;
    if (block.type === 'json') return block.value;
    // SystemOne substitutes each asset key wherever it occurs in the input.
    const key = randomUUID();
    assets[key] = {
      type: 'image', format: block.mimeType === 'image/png' ? 'png' : 'jpg',
      data_base64: block.data,
    };
    return key;
  });
  return Object.keys(assets).length
    ? { state, questions, assets } : { state, questions };
}

function gemini(input, questions) {
  if (typeof input === 'string') return { input, questions };
  return {
    input: input.map(({ type, text, mimeType, data }) => type === 'text'
      ? { type, text } : { type, mime_type: mimeType, data }),
    questions,
  };
}

function openAiQuestion([name, { type, instructions, criteria }]) {
  if (type === 'noul') return { name, type: 'predicate', instructions };
  if (type === 'choice') {
    const choices = Object.entries(criteria).map(([value, description]) =>
      ({ value, description }));
    return { name, type, instructions, choices };
  }
  const levels = criteria.map((description, i) =>
    ({ label: String(i), description }));
  return { name, type, instructions, levels };
}

function openAi(input, questions) {
  const blocks = typeof input === 'string' ? [{ type: 'text', text: input }] : input;
  const content = blocks.map((block) => {
    if (block.type === 'text') return { type: 'input_text', text: block.text };
    if (block.type === 'json') return { type: 'input_json', data: block.value };
    return {
      type: 'input_image',
      image_url: `data:${block.mimeType};base64,${block.data}`,
    };
  });
  return {
    input: [{ role: 'user', content }],
    questions: Object.entries(questions).map(openAiQuestion),
  };
}

export const decisionAdapters = {
  typesafe: {
    path: 'v1/systemone', models: 'v1/models', encode: systemOne,
    names: ({ models }) => models.map(({ name }) => name),
  },
  gemini: {
    path: 'v1beta/decisions', models: 'v1beta/models',
    encode: gemini,
    names: ({ models }) => models.map(({ name }) => name.replace(/^models\//, '')),
  },
  openai: {
    path: 'v1/decisions', models: 'v1/models', encode: openAi,
    names: ({ data }) => data.map(({ id }) => id),
  },
};

export function normalizeAnswers(provider, answers) {
  const entries = provider === 'openai'
    ? answers.map((answer) => [answer.name, answer]) : Object.entries(answers);
  return Object.fromEntries(entries.map(([name, answer]) => {
    const { type, confidence, probabilities } = answer;
    if (type === 'refusal') return [name, { type, value: null }];
    const predicate = type === 'predicate';
    return [name, {
      type: predicate ? 'noul' : type,
      value: predicate ? answer.probability : answer[type],
      ...(confidence != null && { confidence }),
      ...(probabilities && { probabilities: provider === 'openai'
        ? Object.fromEntries(probabilities.map(({ value, probability }) =>
          [value, probability])) : probabilities }),
    }];
  }));
}
