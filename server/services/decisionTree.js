import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import writeFileAtomic from 'write-file-atomic';
import { defaultDecisionTree } from '../../src/core/decisionTree.js';
import { NEXUSTAVERN_DIR } from '../utils/paths.js';
import { recordConsoleLog } from './consoleLogger.js';
import { resolveMacros } from './macroResolver.js';

const file = path.join(NEXUSTAVERN_DIR, 'decision-tree.json');
const defaultTtl = 2;
const isString = (value) => typeof value === 'string';
const hasText = (value) => isString(value) && value.trim().length > 0;
const isRecord = (value) => value !== null && typeof value === 'object' &&
  !Array.isArray(value);

export class DecisionTreeConfigError extends Error {}

function check(valid, at) {
  if (!valid) {
    throw new DecisionTreeConfigError(`Invalid decision tree: ${at}.`);
  }
}

function checkFields(value, at, required, optional = []) {
  check(isRecord(value) && required.every((key) => Object.hasOwn(value, key)) &&
    Object.keys(value).every((key) => required.includes(key) ||
      optional.includes(key)), at);
}

function normalizeActions(actions, at) {
  check(Array.isArray(actions), at);
  return actions.map((action, index) => {
    const item = `${at}[${index}]`;
    switch (action?.type) {
      case 'noop':
      case 'regenerate':
        checkFields(action, item, ['type']);
        return { type: action.type };
      case 'inject': {
        checkFields(action, item, ['type', 'role', 'depth', 'content'], ['ttl']);
        const { role, depth, content, ttl = defaultTtl } = action;
        check(['system', 'user', 'assistant'].includes(role), `${item}.role`);
        check(Number.isSafeInteger(depth) && depth < 0, `${item}.depth`);
        check(isString(content), `${item}.content`);
        check(Number.isSafeInteger(ttl) && ttl > 0, `${item}.ttl`);
        return { type: 'inject', role, depth, content, ttl };
      }
      case 'node':
        checkFields(action, item, ['type', 'node']);
        return { type: 'node', node: normalizeNode(action.node, `${item}.node`) };
      default:
        throw new DecisionTreeConfigError(
          `Invalid decision tree: ${item}.type.`,
        );
    }
  });
}

function checkIds(items, at) {
  check(new Set(items.map(({ id }) => id)).size === items.length, `${at} IDs`);
}

function normalizeQuestion(question, at) {
  checkFields(question, at, [
    'id', 'type', 'instructions', 'options', 'mode', 'threshold', 'then', 'else',
  ]);
  const { id, type, instructions, mode, threshold } = question;
  check(hasText(id), `${at}.id`);
  check(['choice', 'score', 'noul'].includes(type), `${at}.type`);
  check(isString(instructions), `${at}.instructions`);
  check(['options', 'threshold'].includes(mode), `${at}.mode`);
  check(Number.isFinite(threshold), `${at}.threshold`);
  check(Array.isArray(question.options) &&
    (type === 'noul' || question.options.length > 0), `${at}.options`);

  const options = question.options.map((option, index) => {
    const item = `${at}.options[${index}]`;
    checkFields(option, item, ['id', 'label', 'actions']);
    check(hasText(option.id), `${item}.id`);
    check(hasText(option.label), `${item}.label`);
    return {
      ...option, actions: normalizeActions(option.actions, `${item}.actions`),
    };
  });
  checkIds(options, `${at}.options`);
  return {
    id, type, instructions, options, mode, threshold,
    then: normalizeActions(question.then, `${at}.then`),
    else: normalizeActions(question.else, `${at}.else`),
  };
}

function normalizeNode(node, at) {
  checkFields(node, at, ['connectionId', 'state', 'instructions', 'questions']);
  const { connectionId, state, instructions } = node;
  check(isString(connectionId), `${at}.connectionId`);
  check(isString(state), `${at}.state`);
  check(isString(instructions), `${at}.instructions`);
  check(Array.isArray(node.questions), `${at}.questions`);
  const questions = node.questions.map((question, index) =>
    normalizeQuestion(question, `${at}.questions[${index}]`));
  checkIds(questions, `${at}.questions`);
  return { connectionId, state, instructions, questions };
}

function normalizeConfig(config) {
  checkFields(config, 'config', ['enabled', 'root']);
  check(typeof config.enabled === 'boolean', 'enabled');
  return { enabled: config.enabled, root: normalizeNode(config.root, 'root') };
}

export function readDecisionTree() {
  try {
    return normalizeConfig(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch {
    return defaultDecisionTree();
  }
}

export async function saveDecisionTree(value) {
  let config;
  let json;
  try {
    config = normalizeConfig(value);
    json = JSON.stringify(config, null, 2);
  } catch (error) {
    if (error instanceof RangeError) {
      throw new DecisionTreeConfigError('Decision tree nesting is too deep.');
    }
    throw error;
  }

  fs.mkdirSync(NEXUSTAVERN_DIR, { recursive: true });
  await writeFileAtomic(file, json, 'utf8');
  return config;
}

function templateFor(context) {
  const variables = context?.variables instanceof Map
    ? new Map(context.variables) : new Map();
  const macroContext = { ...context, variables };
  const literals = new Map();
  // Restore message text after the resolver completes all expansion passes.
  for (const key of ['lastMessage', 'lastUserMessage', 'lastCharMessage']) {
    if (!macroContext[key]) continue;
    const token = `\u0000${randomUUID()}\u0000`;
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

function warnSkipped(title) {
  recordConsoleLog({
    category: 'error', level: 'warn', scope: 'Decision Tree', title,
  });
}

export async function runDecisionTree({ config, context, signal, decide }) {
  signal?.throwIfAborted();
  const prompts = [];
  if (!config?.enabled) return { prompts, regenerate: false };

  const render = templateFor(context);

  async function visit(node) {
    signal?.throwIfAborted();
    if (!node?.questions?.length) {
      warnSkipped('Decision node skipped: missing node or questions.');
      return false;
    }

    let answers;
    try {
      const input = render(node.state);
      if (!hasText(input)) {
        warnSkipped('Decision node skipped: empty input.');
        return false;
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
      warnSkipped('Decision node skipped: decision failed.');
      return false;
    }

    for (const question of node.questions) {
      const answer = Object.hasOwn(answers, question.id) && answers[question.id];
      const actions = actionsFor(question, answer);
      if (!actions) {
        warnSkipped('Decision question skipped: no applicable answer.');
        continue;
      }
      for (const action of actions) {
        signal?.throwIfAborted();
        if (action.type === 'regenerate') return true;
        if (action.type === 'node' && await visit(action.node)) return true;
        if (action.type === 'inject') {
          const content = render(action.content);
          if (!content.trim()) continue;
          const { role, depth, ttl = defaultTtl } = action;
          prompts.push({ role, depth, content, ttl });
        }
      }
    }
    return false;
  }

  const regenerate = await visit(config.root);
  signal?.throwIfAborted();
  return { prompts, regenerate };
}
