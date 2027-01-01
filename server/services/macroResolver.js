import { resolveMacros } from '../../src/core/macros/macroEngine.js';

export { resolveMacros };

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
