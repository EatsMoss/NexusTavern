import { randomUUID } from 'node:crypto';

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
    path: 'v1beta/decisions', models: 'v1beta/models?pageSize=1000',
    encode: gemini,
    names: ({ models }) => models.map(({ name }) => name.replace(/^models\//, ''))
      .filter((id) => id.startsWith('gemini-decision-')),
  },
  openai: {
    path: 'v1/decisions', models: 'v1/models', encode: openAi,
    names: ({ data }) => data.map(({ id }) => id)
      .filter((id) => id === 'gpt-6-luna' || id.startsWith('gpt-6-luna-')),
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
