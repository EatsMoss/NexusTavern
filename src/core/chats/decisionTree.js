import { resolveMacros } from '../../../server/services/macroResolver.js';
import { defaultDecisionTree, defaultDecisionTtl } from '../api/decisionContract.js';

const storageKey = 'nexustavern.decisions';
const hasText = (value) => value?.trim();

export function readDecisionTree() {
  try {
    const tree = JSON.parse(localStorage.getItem(storageKey));
    if (tree?.root?.questions) return tree;
  } catch {
    // Storage can be unavailable in private windows.
  }
  return defaultDecisionTree();
}

export function saveDecisionTree(tree) {
  localStorage.setItem(storageKey, JSON.stringify(tree));
}

function templateFor(context) {
  const variables = new Map(context?.variables instanceof Map ? context.variables : []);
  const macroContext = { ...context, variables };
  const literals = new Map();
  // Restore message text after the resolver completes all expansion passes.
  for (const key of ['lastMessage', 'lastUserMessage', 'lastCharMessage']) {
    if (!macroContext[key]) continue;
    const token = `\u0000${literals.size}\u0000`;
    literals.set(token, String(macroContext[key]));
    macroContext[key] = token;
  }
  return (template) => {
    let text = resolveMacros(template, macroContext);
    for (const [token, literal] of literals) {
      text = text.replaceAll(token, () => literal);
    }
    return text;
  };
}

function decisionQuestion(question, prefix, render) {
  const { type, options } = question;
  const instructions = [prefix, render(question.instructions)]
    .filter(hasText).join('\n\n');
  if (type === 'noul') return { type, instructions };
  const criteria = type === 'choice'
    ? Object.fromEntries(options.map(({ id, label }) => [id, render(label)]))
    : options.map(({ label }) => render(label));
  return { type, ...(instructions && { instructions }), criteria };
}

function actionsFor(question, answer) {
  if (!answer || answer.type === 'refusal') return undefined;
  const { value } = answer;
  if (question.type === 'choice') {
    return question.options.find(({ id }) => id === value)?.actions;
  }
  if (question.type === 'score' && question.mode === 'options') {
    return question.options[value]?.actions;
  }
  return value >= question.threshold ? question.then : question.else;
}

export async function runDecisionTree({
  config, context, signal, decide, onPrompt,
}) {
  signal?.throwIfAborted();
  const prompts = [];
  if (!config?.enabled) return { prompts, regenerate: false };

  const render = templateFor(context);

  async function visit(node) {
    signal?.throwIfAborted();
    if (!node?.questions?.length) {
      console.warn('Decision node skipped: missing node or questions.');
      return null;
    }

    let answers;
    try {
      const input = render(node.state);
      if (!hasText(input)) {
        console.warn('Decision node skipped: empty input.');
        return null;
      }
      const prefix = render(node.instructions);
      const questions = Object.fromEntries(node.questions.map((question) =>
        [question.id, decisionQuestion(question, prefix, render)]));
      const result = await decide({
        ...(node.connectionId && { connectionId: node.connectionId }),
        input, questions,
      }, signal);
      signal?.throwIfAborted();
      answers = result.answers;
    } catch (error) {
      signal?.throwIfAborted();
      if (error?.name === 'AbortError') throw error;
      console.warn('Decision node skipped: decision failed.');
      return null;
    }

    for (const question of node.questions) {
      const answer = Object.hasOwn(answers, question.id) && answers[question.id];
      const actions = actionsFor(question, answer);
      if (!actions) {
        console.warn('Decision question skipped: no applicable answer.');
        continue;
      }
      for (const action of actions) {
        signal?.throwIfAborted();
        if (action.type === 'regenerate') return action;
        if (action.type === 'node') {
          const trigger = await visit(action.node);
          if (trigger) return trigger;
        }
        if (action.type === 'inject') {
          const content = render(action.content);
          if (!content.trim()) continue;
          const { role, depth, ttl = defaultDecisionTtl } = action;
          const prompt = { role, depth, content, ttl };
          prompts.push(prompt);
          onPrompt?.(prompt);
        }
      }
    }
    return null;
  }

  const trigger = await visit(config.root);
  signal?.throwIfAborted();
  return {
    prompts, regenerate: Boolean(trigger), ...(trigger?.yolo && { yolo: true }),
  };
}
