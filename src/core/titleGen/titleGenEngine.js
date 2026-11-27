/**
 * Isomorphic configuration, prompt builder & output sanitizer for the
 * NexusTavern Title Generator extension (`chat` / `branch` & `timeline` naming).
 */

export const DEFAULT_TITLE_GEN_CONTEXT_MESSAGES = 12;
export const MIN_TITLE_GEN_CONTEXT_MESSAGES = 2;
export const MAX_TITLE_GEN_CONTEXT_MESSAGES = 30;

export const DEFAULT_TITLE_GEN_PROMPT = `Generate a concise, evocative title (2 to 6 words) for this {{kind}} between {{char}} and {{user}} based on the conversation excerpt.
Rules:
- Write the title in the SAME language used in the dialogue.
- Capture the central scene, turning point, or mood.
- Output ONLY the plain title text — no quotes, no prefixes like "Title:", no markdown, and no trailing period.`;

export function createDefaultTitleGenConfig(overrides = {}) {
  return {
    enabled: true,
    useCustomModel: false,
    customConnectionId: '',
    customModelId: '',
    contextMessages: DEFAULT_TITLE_GEN_CONTEXT_MESSAGES,
    prompt: DEFAULT_TITLE_GEN_PROMPT,
    ...overrides,
  };
}

export function normalizeTitleGenConfig(raw = null) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const enabled = typeof src.enabled === 'boolean' ? src.enabled : true;
  const useCustomModel =
    typeof src.useCustomModel === 'boolean' ? src.useCustomModel : false;
  const customConnectionId =
    typeof src.customConnectionId === 'string' ? src.customConnectionId.trim() : '';
  const customModelId =
    typeof src.customModelId === 'string' ? src.customModelId.trim() : '';

  const rawCtx = Number(src.contextMessages);
  const contextMessages = Number.isFinite(rawCtx)
    ? Math.max(
        MIN_TITLE_GEN_CONTEXT_MESSAGES,
        Math.min(MAX_TITLE_GEN_CONTEXT_MESSAGES, Math.round(rawCtx)),
      )
    : DEFAULT_TITLE_GEN_CONTEXT_MESSAGES;

  const prompt =
    typeof src.prompt === 'string' && src.prompt.trim().length > 0
      ? src.prompt
      : DEFAULT_TITLE_GEN_PROMPT;

  return {
    enabled,
    useCustomModel,
    customConnectionId,
    customModelId,
    contextMessages,
    prompt,
  };
}

export function stripInternalBlocksForTitleContext(rawText = '') {
  if (!rawText) return '';
  return String(rawText)
    .replace(/<(?:think|thinking|reasoning|recap)>[\s\S]*?<\/(?:think|thinking|reasoning|recap)>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function resolveTitleGenPromptMacros(
  template = DEFAULT_TITLE_GEN_PROMPT,
  { charName = 'Character', userName = 'User', kind = 'chat branch' } = {},
) {
  return String(template || DEFAULT_TITLE_GEN_PROMPT)
    .replace(/\{\{char\}\}/gi, charName || 'Character')
    .replace(/\{\{user\}\}/gi, userName || 'User')
    .replace(/\{\{kind\}\}/gi, kind || 'chat branch');
}

/**
 * Builds compact `[system, user]` wire messages for generating or regenerating a title.
 */
export function buildTitleGenMessages({
  config = null,
  kind = 'branch',
  charName = 'Character',
  userName = 'User',
  messages = [],
  previousTitle = '',
} = {}) {
  const cfg = normalizeTitleGenConfig(config);
  const kindLabel = kind === 'timeline' ? 'story timeline' : 'chat branch';
  const systemInstruction = resolveTitleGenPromptMacros(cfg.prompt, {
    charName,
    userName,
    kind: kindLabel,
  });

  const validTurns = [];
  const list = Array.isArray(messages) ? messages : [];
  for (let i = 0; i < list.length; i += 1) {
    const msg = list[i];
    if (!msg || msg.is_system) continue;
    const cleaned = stripInternalBlocksForTitleContext(msg.mes ?? msg.text ?? '');
    if (!cleaned) continue;
    const speaker =
      msg.name || (msg.is_user || msg.isUser ? userName || 'User' : charName || 'Character');
    const clipped = cleaned.length > 520 ? `${cleaned.slice(0, 520)}…` : cleaned;
    validTurns.push(`${speaker}: ${clipped}`);
  }

  const tailTurns = validTurns.slice(-cfg.contextMessages);
  const transcript =
    tailTurns.length > 0
      ? tailTurns.join('\n\n')
      : `${charName}: (Beginning of scenario with ${userName})`;

  const regenClause = String(previousTitle || '').trim()
    ? `\n\nIMPORTANT: Provide a fresh, distinctly different title than "${String(
        previousTitle,
      ).trim()}".`
    : '';

  return [
    {
      role: 'system',
      content: systemInstruction,
      source: 'titleGenSystem',
    },
    {
      role: 'user',
      content: `<conversation_excerpt>\n${transcript}\n</conversation_excerpt>\n\n${systemInstruction}${regenClause}\n\nReply with the title only:`,
      source: 'titleGenUser',
    },
  ];
}

/**
 * Cleans raw LLM output into a crisp single-line title without quotes or prefixes.
 */
export function sanitizeGeneratedTitle(rawOutput = '', maxLength = 80) {
  if (!rawOutput) return '';
  let text = String(rawOutput)
    .replace(/<(?:think|thinking|reasoning)>[\s\S]*?<\/(?:think|thinking|reasoning)>/gi, '')
    .replace(/<(?:think|thinking|reasoning)>[\s\S]*$/gi, '')
    .trim();

  // Take first non-empty line
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  text = lines[0] || '';

  // Strip common prefixes like `Title: ` or markdown headings/bullets
  text = text
    .replace(/^(?:#+\s*|[-*•]\s*)/, '')
    .replace(/^(?:title|branch title|timeline title|название)\s*[:—-]\s*/i, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .trim();

  // Unwrap matching outer quotation marks
  text = text
    .replace(/^(?:["'“”‘’«»`]+)\s*(.*?)\s*(?:["'“”‘’«»`]+)$/u, '$1')
    .replace(/[.。]+$/u, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (text.length > maxLength) {
    text = text.slice(0, maxLength).trim();
  }
  return text;
}
