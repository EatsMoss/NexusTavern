import { randomUUID } from 'node:crypto';
import { DecisionError } from '../../src/core/chats/decisionContract.js';

export function systemOne({ input, questions }) {
  const path = 'v1/systemone';
  if (typeof input === 'string') return { path, body: { state: input, questions } };

  // SystemOne replaces asset IDs in the state with the corresponding images.
  const assets = {};
  const state = input.map((block) => {
    if (block.type === 'text') return block.text;
    if (block.type === 'json') return block.value;
    const key = randomUUID();
    assets[key] = {
      type: 'image', format: block.mimeType === 'image/png' ? 'png' : 'jpg',
      data_base64: block.data,
    };
    return key;
  });
  const body = { state, questions };
  if (Object.keys(assets).length) body.assets = assets;
  return { path, body };
}

export function gemini({ input, questions }) {
  const blocks = typeof input === 'string' ? input : input.map(
    ({ type, text, mimeType, data }) => type === 'text'
      ? { type, text } : { type, mime_type: mimeType, data },
  );
  return { path: 'v1beta/decisions', body: { input: blocks, questions } };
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

export function openAi({ input, questions }) {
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
    path: 'v1/decisions',
    body: {
      input: [{ role: 'user', content }],
      questions: Object.entries(questions).map(openAiQuestion),
    },
  };
}

// OpenAI returns named rows. Other providers key answers by question ID.
export function normalizeAnswers(provider, answers) {
  if (!answers || typeof answers !== 'object' ||
      (provider === 'openai' && !Array.isArray(answers))) {
    throw new DecisionError('Expected answers in the provider response.', 502);
  }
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
