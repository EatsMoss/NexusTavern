import { resolveMacros } from '../../../server/services/macroResolver.js';
import { defaultDecisionTree, defaultDecisionTtl } from '../api/decisionContract.js';

const storageKey = 'nexustavern.decisions';
const hasText = (value) => value?.trim();

export function readDecisionTree() {
  try {
    const tree = JSON.parse(localStorage.getItem(storageKey));
    if (tree?.root?.questions) return tree;
  } catch (error) {
    // Parser messages can quote private text from the saved tree.
    console.warn(`Cannot load the saved decision tree: ${error.name}.`);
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
  // Keep macros inside chat messages literal across all expansion passes.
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

function decisionQuestion(question, render) {
  const { type, options } = question;
  const instructions = render(question.instructions);
  if (type === 'noul') return { type, instructions };
  const criteria = type === 'choice'
    ? Object.fromEntries(options.map(({ id, label }) => [id, render(label)]))
    : options.map(({ label }) => render(label));
  return { type, ...(hasText(instructions) && { instructions }), criteria };
}

function actionsFor(question, answer) {
  if (!answer || answer.type === 'refusal') return undefined;
  const { value } = answer;
  const { type, mode, options } = question;
  if (type === 'choice') return options.find(({ id }) => id === value)?.actions;
  if (type !== 'score' || mode !== 'options') {
    return value >= question.threshold ? question.then : question.else;
  }
  if (!Number.isFinite(value) || value < 0 || value > options.length - 1) return;
  return options[Math.round(value)].actions;
}

export async function runDecisionTree({
  config, context, signal, decide, onPrompt, onWarning = console.warn,
}) {
  const prompts = [];
  if (!config?.enabled) return { prompts, regenerate: false };

  const render = templateFor(context);
  // Each node sends one request for all its questions. Actions run locally.
  async function visit(node) {
    signal?.throwIfAborted();
    if (!node?.questions?.length) {
      onWarning('Decision skipped. Check the node and its questions.');
      return null;
    }

    let answers;
    try {
      const input = render(node.state);
      if (!hasText(input)) {
        onWarning('Decision skipped. The State field produced no text.');
        return null;
      }
      const questions = Object.fromEntries(node.questions.map((question) =>
        [question.id, decisionQuestion(question, render)]));
      const result = await decide({
        ...(node.connectionId && { connectionId: node.connectionId }),
        input, questions,
      }, signal);
      signal?.throwIfAborted();
      answers = result.answers;
    } catch (error) {
      signal?.throwIfAborted();
      if (error?.name === 'AbortError') throw error;
      // The decision route sanitizes HTTP errors. Local errors can contain input.
      const reason = Number.isInteger(error.status)
        ? error.message : `${error.name}: Check the decision connection.`;
      onWarning(`Decision skipped. ${reason}`);
      return null;
    }
    // Follow editor order, regardless of the order of the answer keys.
    for (const question of node.questions) {
      const answer = Object.hasOwn(answers, question.id) && answers[question.id];
      const actions = actionsFor(question, answer);
      if (!actions) {
        onWarning(answer?.type === 'refusal'
          ? 'Decision skipped. The model declined a question.'
          : 'Decision skipped. The model gave no usable answer.');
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
          if (!content.trim()) {
            onWarning('Decision skipped an empty prompt. Check its text and macros.');
            continue;
          }
          const { role, depth, ttl = defaultDecisionTtl } = action;
          const prompt = { role, depth, content, ttl };
          prompts.push(prompt);
          onPrompt?.(prompt);
        }
      }
    }
    return null;
  }
  // A regenerate action ends the entire traversal, even in a child node.
  const trigger = await visit(config.root);
  return { prompts, regenerate: !!trigger, ...(trigger?.yolo && { yolo: true }) };
}
