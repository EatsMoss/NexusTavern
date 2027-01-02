import { MACRO_CATALOG } from '../../src/core/macros/macroCatalog.js';
import { resolveMacros } from '../../src/core/macros/macroEngine.js';
import {
  findMacroEnd, parseMacroExpression,
} from '../../src/core/macros/macroParser.js';
import { resolveRandomMacro } from '../../src/core/macros/macroRandom.js';
import { resolveValueMacro } from '../../src/core/macros/macroValues.js';
import {
  isVariableMacro, resolveVariableMacro,
} from '../../src/core/macros/macroVariables.js';
import { replaceCardNames } from '../../src/core/messages/cardMacros.js';

export { resolveMacros };

const argumentNames = new Set([
  ...MACRO_CATALOG.filter((m) => m.requiresArgument)
    .map((m) => m.name.toLowerCase()),
  'dice', 'comment', 'charfirstmessage', 'space', 'newline', 'time',
  'hasextension',
]);
const prefix = /\s*(?:\/\/|([a-z]+)(?:\s*::?|\s+(?![\s|.=[<>!])))/iy;

// Leave Liquid filters and property paths to the Liquid parser.
function hasArgument(text, offset = 0) {
  prefix.lastIndex = offset;
  const match = prefix.exec(text);
  return Boolean(match && (!match[1] || argumentNames.has(match[1].toLowerCase())));
}

export function createMacroResolver(context = {}) {
  const ctx = {
    ...context,
    now: context.now ?? new Date(),
    variables: context.variables ?? new Map(),
    globalVariables: context.globalVariables ?? new Map(),
    lastMessageId: context.messageCount == null
      ? context.lastMessageId : context.messageCount - 1,
    greetings: context.firstMessage == null ? context.greetings
      : [context.firstMessage, ...(context.alternateGreetings ?? [])],
  };
  const names = Object.create(null);
  for (const { name, requiresArgument } of MACRO_CATALOG) {
    if (requiresArgument) continue;
    const key = name.toLowerCase();
    const value = resolveValueMacro(key, [], ctx) ?? '';
    names[name] = names[key] = value;
  }
  // History budgeting supplies the final index after template evaluation.
  names.firstIncludedMessageId = names.firstincludedmessageid =
    ctx.firstIncludedMessageId ?? '{{firstIncludedMessageId}}';

  function expand(key) {
    if (key.startsWith('//')) return '';
    const parsed = parseMacroExpression(key);
    if (!parsed) return undefined;
    const { name, args, separator } = parsed;
    if (name === 'comment') return '';
    if (!args.length && Object.hasOwn(names, name)) return names[name];
    if (isVariableMacro(name)) return resolveVariableMacro(name, args, ctx);
    if (name === 'roll' || name === 'dice') {
      const value = args[0]?.trim() || 'd20';
      const dice = /^\d+$/.test(value) ? `d${value}` : value;
      return resolveRandomMacro('roll', [dice], ctx, 0, separator);
    }
    if (name === 'pick' || name === 'random') {
      // The same choice list has one stable pick per chat.
      return resolveRandomMacro(name, args.map((s) => s.trim()), ctx, 0, separator);
    }
    return resolveValueMacro(name, args, ctx);
  }

  function expandText(text) {
    const literal = (s) => replaceCardNames(s, names.user, names.char);
    let output = '';
    let cursor = 0;
    while (cursor < text.length) {
      const start = text.indexOf('{{', cursor);
      if (start < 0) break;
      const end = findMacroEnd(text, start);
      if (end < 0) break;
      output += literal(text.slice(cursor, start));
      const key = text.slice(start + 2, end - 2).trim();
      output += expand(key) ?? text.slice(start, end);
      cursor = end;
    }
    return output + literal(text.slice(cursor));
  }

  return {
    names, expand, expandText, hasArgument,
    trimsWhitespace: (key) => key === 'trim',
  };
}

export function resolveTemplateMacros(input, context) {
  return createMacroResolver(context).expandText(String(input ?? ''));
}

export function estimateTokens(text) {
  const s = String(text || '');
  if (!s) return 0;
  return Math.max(1, Math.ceil(s.length / 3.8));
}

export function stripReasoningFromHistoryText(rawText = '') {
  if (!rawText) return '';
  return String(rawText)
    .replace(/<(?:think|thinking|reasoning|thinking_block|thought)>[\s\S]*?<\/(?:think|thinking|reasoning|thinking_block|thought)>/gi, '')
    .trim();
}

export function parseMesExampleBlocks(rawExamples = '', ctx = {}) {
  const expanded = resolveMacros(rawExamples, ctx).trim();
  if (!expanded) return [];

  const blocks = expanded
    .split(/<START>/i)
    .map((b) => b.trim())
    .filter(Boolean);

  const charName = String(ctx.charName || 'Character');
  const userName = String(ctx.userName || 'User');
  const newExampleHeader = String(ctx.newExampleChatPrompt ?? '[Example Chat]').trim();
  const out = [];

  const userEsc = userName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const charEsc = charName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const speakerRegex = new RegExp(`^(${userEsc}|${charEsc}|user|assistant):\\s*(.*)$`, 'i');

  for (let bIdx = 0; bIdx < blocks.length; bIdx += 1) {
    if (newExampleHeader) {
      out.push({
        role: 'system',
        content: newExampleHeader,
        source: 'dialogueExamples',
        label: `Example Chat #${bIdx + 1} Header`,
      });
    }

    const lines = blocks[bIdx].split(/\r?\n/);
    let current = null;

    for (const line of lines) {
      const m = line.match(speakerRegex);
      if (m) {
        if (current && current.content.trim()) out.push(current);
        const speaker = m[1].toLowerCase();
        const isUser = speaker === userName.toLowerCase() || speaker === 'user';
        current = {
          role: 'system',
          name: isUser ? 'example_user' : 'example_assistant',
          content: m[2] || '',
          source: 'dialogueExamples',
          label: isUser ? `Example (${userName})` : `Example (${charName})`,
        };
      } else if (current) {
        current.content = `${current.content}\n${line}`;
      } else if (line.trim()) {
        current = {
          role: 'system',
          content: line,
          source: 'dialogueExamples',
          label: `Example Note #${bIdx + 1}`,
        };
      }
    }
    if (current && current.content.trim()) out.push(current);
  }

  return out;
}
