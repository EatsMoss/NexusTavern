import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import writeFileAtomic from 'write-file-atomic';
import {
  defaultDecisionTree, defaultDecisionTtl,
} from '../../src/core/decisionTree.js';
import { NEXUSTAVERN_DIR } from '../utils/paths.js';
import { recordConsoleLog } from './consoleLogger.js';
import { resolveMacros } from './macroResolver.js';

const file = path.join(NEXUSTAVERN_DIR, 'decision-tree.json');

const isString = (value) => typeof value === 'string';
const hasText = (value) => isString(value) && value.trim().length > 0;
const isRecord = (value) => value !== null && typeof value === 'object' &&
  !Array.isArray(value);

export class DecisionTreeConfigError extends Error {}

function check(valid, at) {
  if (!valid) throw new DecisionTreeConfigError(`Invalid decision tree: ${at}.`);
}

function checkFields(value, at, required, optional = []) {
  check(isRecord(value) && required.every((key) => Object.hasOwn(value, key)) &&
    Object.keys(value).every((key) => required.includes(key) ||
      optional.includes(key)), at);
}

function normalizeActions(actions, at, before) {
  check(Array.isArray(actions), at);
  return actions.map((action, index) => {
    const item = `${at}[${index}]`;
    const type = action?.type;
    if (type === 'node') {
      checkFields(action, item, ['type', 'node']);
      return { type, node: normalizeNode(action.node, `${item}.node`, before) };
    }
    if (type === 'regenerate') {
      check(!before, `${item}.type (regenerate requires a reply)`);
      checkFields(action, item, ['type'], ['yolo']);
      if (!Object.hasOwn(action, 'yolo')) return { type };
      check(typeof action.yolo === 'boolean', `${item}.yolo`);
      return { type, yolo: action.yolo };
    }
    if (type === 'noop') {
      checkFields(action, item, ['type']);
      return { type };
    }
    check(type === 'inject', `${item}.type`);
    checkFields(action, item, ['type', 'role', 'depth', 'content'], ['ttl']);
    const { role, depth, content, ttl = defaultDecisionTtl } = action;
    check(['system', 'user', 'assistant'].includes(role), `${item}.role`);
    check(Number.isSafeInteger(depth), `${item}.depth`);
    check(isString(content), `${item}.content`);
    check(Number.isSafeInteger(ttl) && ttl > 0, `${item}.ttl`);
    return { type, role, depth, content, ttl };
  });
}

function namedItems(items, at, normalize, allowEmpty = true) {
  check(Array.isArray(items) && (allowEmpty || items.length), at);
  const ids = new Set();
  return items.map((item, i) => {
    const path = `${at}[${i}]`;
    check(hasText(item?.id), `${path}.id`);
    check(!ids.has(item.id), `${at} IDs`);
    ids.add(item.id);
    return normalize(item, path);
  });
}

function normalizeQuestion(question, at, before) {
  checkFields(question, at, [
    'id', 'type', 'instructions', 'options', 'mode', 'threshold', 'then', 'else',
  ]);
  const { type, instructions, mode, threshold } = question;
  check(['choice', 'score', 'noul'].includes(type), `${at}.type`);
  check(isString(instructions), `${at}.instructions`);
  check(['options', 'threshold'].includes(mode), `${at}.mode`);
  check(Number.isFinite(threshold), `${at}.threshold`);
  const options = namedItems(question.options, `${at}.options`, (option, item) => {
    checkFields(option, item, ['id', 'label', 'actions']);
    check(hasText(option.label), `${item}.label`);
    const actions = normalizeActions(option.actions, `${item}.actions`, before);
    return { ...option, actions };
  }, type === 'noul');
  return {
    ...question, options,
    then: normalizeActions(question.then, `${at}.then`, before),
    else: normalizeActions(question.else, `${at}.else`, before),
  };
}

function normalizeNode(node, at, before) {
  checkFields(node, at, ['connectionId', 'state', 'instructions', 'questions']);
  for (const key of ['connectionId', 'state', 'instructions']) {
    check(isString(node[key]), `${at}.${key}`);
  }
  const questions = namedItems(node.questions, `${at}.questions`,
    (question, path) => normalizeQuestion(question, path, before));
  return { ...node, questions };
}

function normalizeConfig(config, before = false) {
  const at = before ? 'before' : 'config';
  checkFields(config, at, ['enabled', 'root'], before ? [] : ['before']);
  check(typeof config.enabled === 'boolean', `${at}.enabled`);
  return {
    enabled: config.enabled,
    root: normalizeNode(config.root, `${at}.root`, before),
    ...(Object.hasOwn(config, 'before') && {
      before: normalizeConfig(config.before, true),
    }),
  };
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
  const variables = new Map(context?.variables instanceof Map ? context.variables : []);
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

export function warnDecision(title) {
  recordConsoleLog({ category: 'error', level: 'warn', scope: 'Decision Tree', title });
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
      warnDecision('Decision node skipped: missing node or questions.');
      return null;
    }

    let answers;
    try {
      const input = render(node.state);
      if (!hasText(input)) {
        warnDecision('Decision node skipped: empty input.');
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
      warnDecision('Decision node skipped: decision failed.');
      return null;
    }

    for (const question of node.questions) {
      const answer = Object.hasOwn(answers, question.id) && answers[question.id];
      const actions = actionsFor(question, answer);
      if (!actions) {
        warnDecision('Decision question skipped: no applicable answer.');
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
