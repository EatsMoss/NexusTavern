import { decisionLogView } from '../../src/core/chats/decisionContract.js';

import { estimateTokens } from './macroResolver.js';
import {
  isSensitiveLogKey,
  redactSecretsForLog,
  redactLogSecret,
} from '../../src/core/security/logSecrets.js';

const MAX_LOG_ENTRIES = 250;

const logBuffer = [];
let nextSeq = 1;
const SERVER_BOOT_ID = Date.now().toString(36);
const subscribers = new Set();

const USE_COLOR = !process.env.NO_COLOR;
const ANSI = {
  reset: USE_COLOR ? '\x1b[0m' : '',
  bold: USE_COLOR ? '\x1b[1m' : '',
  dim: USE_COLOR ? '\x1b[2m' : '',
  cyan: USE_COLOR ? '\x1b[36m' : '',
  green: USE_COLOR ? '\x1b[32m' : '',
  yellow: USE_COLOR ? '\x1b[33m' : '',
  red: USE_COLOR ? '\x1b[31m' : '',
  magenta: USE_COLOR ? '\x1b[35m' : '',
  blue: USE_COLOR ? '\x1b[34m' : '',
  gray: USE_COLOR ? '\x1b[90m' : '',
};

export function maskSecretString(raw = '') {
  const str = String(raw || '').trim();
  if (!str) return '';
  if (str.toLowerCase().startsWith('bearer ')) {
    const token = str.slice(7).trim();
    return `Bearer ${maskSecretString(token)}`;
  }
  if (str.length <= 6) return '••••••';
  return `••••${str.slice(-4)}`;
}

export function maskUrlSecrets(rawUrl = '') {
  return redactSecretsForLog(String(rawUrl || '').trim());
}

function formatBase64Placeholder(b64 = '', mime = 'binary') {
  const approxBytes = Math.round((String(b64).length * 3) / 4);
  const kb = (approxBytes / 1024).toFixed(1);
  return `<base64 ${mime} • ${kb} KB>`;
}

/**
 * Deep-clones a request/response object while masking any secret headers/fields
 * and replacing multi-kilobyte base64 image payloads with readable placeholders.
 */
export function sanitizePayloadForLog(value, keyHint = '', depth = 0) {
  if (depth > 12) return '[Max Depth]';
  if (value === null || value === undefined) return value;
  if (isSensitiveLogKey(keyHint)) return redactLogSecret();

  if (typeof value === 'string') {
    const dataUriMatch = value.match(/^data:([^;]+);base64,([A-Za-z0-9+/=\s]+)$/);
    if (dataUriMatch && value.length > 256) {
      return formatBase64Placeholder(dataUriMatch[2], dataUriMatch[1]);
    }
    if (
      (keyHint === 'data' || keyHint === 'base64Data') &&
      value.length > 512 &&
      /^[A-Za-z0-9+/=\r\n]+$/.test(value.slice(0, 256))
    ) {
      return formatBase64Placeholder(value, 'inline-media');
    }
    return redactSecretsForLog(value);
  }

  if (typeof value !== 'object') return value;
  if (value instanceof Error) {
    return sanitizePayloadForLog({ name: value.name, message: value.message, stack: value.stack }, '', depth + 1);
  }

  if (Array.isArray(value)) {
    return value.map((item) => sanitizePayloadForLog(item, '', depth + 1));
  }

  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (isSensitiveLogKey(k)) {
      out[k] = redactLogSecret();
    } else if (
      k === 'inlineData' &&
      v &&
      typeof v === 'object' &&
      typeof v.data === 'string'
    ) {
      out[k] = {
        mimeType: redactSecretsForLog(v.mimeType || 'image/*'),
        data: formatBase64Placeholder(v.data, redactSecretsForLog(v.mimeType || 'image/*')),
      };
    } else if (
      k === 'source' &&
      v &&
      typeof v === 'object' &&
      v.type === 'base64' &&
      typeof v.data === 'string'
    ) {
      out[k] = {
        ...sanitizePayloadForLog(v, k, depth + 1),
        data: formatBase64Placeholder(v.data, redactSecretsForLog(v.media_type || 'image/*')),
      };
    } else {
      out[k] = sanitizePayloadForLog(v, k, depth + 1);
    }
  }
  return out;
}

/**
 * Extracts normalized readable turn blocks from OpenAI, Anthropic, or Gemini wire payloads.
 */
export function extractWireMessagesForLog(protocol, payload = {}) {
  if (!payload || typeof payload !== 'object') return [];
  const turns = [];

  if (protocol === 'anthropic') {
    if (payload.system) {
      const sysText =
        typeof payload.system === 'string'
          ? payload.system
          : Array.isArray(payload.system)
            ? payload.system.map((p) => p?.text || '').join('\n\n')
            : '';
      if (sysText) {
        turns.push({
          index: 0,
          role: 'system',
          content: sysText,
          tokens: estimateTokens(sysText),
          chars: sysText.length,
          images: 0,
        });
      }
    }
    const msgs = Array.isArray(payload.messages) ? payload.messages : [];
    for (const m of msgs) {
      let text = '';
      let images = 0;
      if (typeof m?.content === 'string') {
        text = m.content;
      } else if (Array.isArray(m?.content)) {
        const textParts = [];
        for (const part of m.content) {
          if (part?.type === 'text' && part.text) textParts.push(part.text);
          else if (part?.type === 'image') images += 1;
        }
        text = textParts.join('\n\n');
      }
      turns.push({
        index: turns.length,
        role: m?.role || 'user',
        content: text,
        tokens: estimateTokens(text),
        chars: text.length,
        images,
      });
    }
    return turns;
  }

  if (protocol === 'gemini') {
    const sysParts = payload.systemInstruction?.parts;
    if (Array.isArray(sysParts) && sysParts.length > 0) {
      const sysText = sysParts
        .map((p) => p?.text || '')
        .filter(Boolean)
        .join('\n\n');
      if (sysText) {
        turns.push({
          index: 0,
          role: 'system',
          content: sysText,
          tokens: estimateTokens(sysText),
          chars: sysText.length,
          images: 0,
        });
      }
    }
    const contents = Array.isArray(payload.contents) ? payload.contents : [];
    for (const c of contents) {
      const parts = Array.isArray(c?.parts) ? c.parts : [];
      const textParts = [];
      let images = 0;
      for (const p of parts) {
        if (typeof p?.text === 'string' && p.text) textParts.push(p.text);
        else if (p?.inlineData) images += 1;
      }
      const text = textParts.join('\n\n');
      turns.push({
        index: turns.length,
        role: c?.role === 'model' ? 'assistant' : 'user',
        wireRole: c?.role || 'user',
        content: text,
        tokens: estimateTokens(text),
        chars: text.length,
        images,
      });
    }
    return turns;
  }

  // OpenAI / Chat Completions
  const msgs = Array.isArray(payload.messages) ? payload.messages : [];
  for (const m of msgs) {
    let text = '';
    let images = 0;
    if (typeof m?.content === 'string') {
      text = m.content;
    } else if (Array.isArray(m?.content)) {
      const textParts = [];
      for (const part of m.content) {
        if (part?.type === 'text' && part.text) textParts.push(part.text);
        else if (part?.type === 'image_url') images += 1;
      }
      text = textParts.join('\n\n');
    }
    turns.push({
      index: turns.length,
      role: m?.role || 'user',
      ...(m?.name ? { name: m.name } : {}),
      content: text,
      tokens: estimateTokens(text),
      chars: text.length,
      images,
    });
  }
  return turns;
}

/**
 * Extracts active wire-level generation parameters without the messages array.
 * Flattens Gemini `generationConfig` / `thinkingConfig` into readable sampler keys.
 */
export function extractWireSamplersForLog(payload = {}) {
  if (!payload || typeof payload !== 'object') return {};
  const out = {};
  for (const [k, v] of Object.entries(payload)) {
    if (k === 'messages' || k === 'system' || k === 'contents' || k === 'systemInstruction') {
      continue;
    }
    if (k === 'generationConfig' && v && typeof v === 'object' && !Array.isArray(v)) {
      for (const [gk, gv] of Object.entries(v)) {
        out[gk] = sanitizePayloadForLog(gv, gk);
      }
      continue;
    }
    out[k] = sanitizePayloadForLog(v, k);
  }
  return out;
}

const STREAMING_LABELS = {
  on: 'On (SSE)',
  off_sse: 'Off (Buffered SSE)',
  off_no_sse: 'Off (No SSE)',
};

export function resolveStreamingLogState({
  clientStream = true,
  upstreamStream = true,
  status = 'in_progress',
} = {}) {
  const modeKey = !clientStream
    ? upstreamStream
      ? 'off_sse'
      : 'off_no_sse'
    : 'on';
  const modeLabel = STREAMING_LABELS[modeKey] || 'On (SSE)';
  const statusText =
    status === 'finished'
      ? 'streaming request finished'
      : status === 'stopped'
        ? 'streaming request stopped'
        : status === 'error'
          ? 'streaming request failed'
          : 'streaming request in progress...';
  return {
    modeKey,
    modeLabel,
    clientStream: Boolean(clientStream),
    upstreamStream: Boolean(upstreamStream),
    status,
    statusText,
  };
}


function formatSamplerLineValue(val) {
  if (val === null || val === undefined) return 'null';
  if (typeof val === 'object') return JSON.stringify(val);
  return String(val);
}

export function buildSamplerEntriesForLog(wireSamplers = {}, compiledSamplers = null) {
  const seen = new Set();
  const entries = [];
  const pushEntry = (key, val) => {
    if (!key || seen.has(key)) return;
    seen.add(key);
    entries.push([key, val]);
  };

  if (wireSamplers && typeof wireSamplers === 'object') {
    for (const [k, v] of Object.entries(wireSamplers)) {
      if (k === 'model' || k === 'stream' || k === 'safetySettings' || k === 'safety_settings') {
        continue;
      }
      pushEntry(k, v);
    }
  }

  if (compiledSamplers && typeof compiledSamplers === 'object') {
    const fallbackKeys = [
      'max_context',
      'max_tokens',
      'temperature',
      'top_p',
      'top_k',
      'min_p',
      'top_a',
      'frequency_penalty',
      'presence_penalty',
      'repetition_penalty',
      'seed',
      'reasoning_effort',
      'verbosity',
      'show_thoughts',
      'enable_web_search',
    ];
    for (const k of fallbackKeys) {
      if (compiledSamplers[k] === undefined) continue;
      // Map Gemini camelCase keys if already present
      if (
        (k === 'max_tokens' && seen.has('maxOutputTokens')) ||
        (k === 'top_p' && seen.has('topP')) ||
        (k === 'top_k' && seen.has('topK'))
      ) {
        continue;
      }
      pushEntry(k, compiledSamplers[k]);
    }
  }

  return entries;
}

function resolveUseSyspromptFlagForLog(d = {}) {
  const compiledSamplers = d.compiledSamplers && typeof d.compiledSamplers === 'object'
    ? d.compiledSamplers
    : null;
  if (compiledSamplers && typeof compiledSamplers.use_sysprompt === 'boolean') {
    return compiledSamplers.use_sysprompt;
  }
  const hasNativeSys =
    d.rawPayload &&
    typeof d.rawPayload === 'object' &&
    (Boolean(d.rawPayload.system) ||
      Boolean(d.rawPayload.systemInstruction) ||
      (Array.isArray(d.rawPayload.messages) &&
        d.rawPayload.messages.some((m) => m?.role === 'system')));
  if (d.rawPayload) return hasNativeSys;
  return null;
}

function formatExecutionFooterLines(d = {}, { fallbackStatusText = '' } = {}) {
  const requestedModel = d.requestedModel || d.modelId || d.modelName || '(unknown)';
  const respondedModel =
    d.respondedModel ||
    (d.streaming?.status === 'in_progress'
      ? '(pending...)'
      : '(not reported by provider)');
  const streamingInfo = d.streaming && typeof d.streaming === 'object' ? d.streaming : {};
  const streamingLabel =
    streamingInfo.modeLabel ||
    (d.wireSamplers?.stream === false ? 'Off (No SSE)' : 'On (SSE)');
  const useSyspromptFlag = resolveUseSyspromptFlagForLog(d);
  const systemPromptLabel =
    useSyspromptFlag === true
      ? 'On (Native API system)'
      : useSyspromptFlag === false
        ? 'Off (Converted to user)'
        : '(unknown)';
  const statusText =
    streamingInfo.statusText ||
    fallbackStatusText ||
    '';

  const samplerEntries = buildSamplerEntriesForLog(d.wireSamplers, d.compiledSamplers);
  const lines = [
    `  ${ANSI.dim}Requested model:${ANSI.reset} ${requestedModel}`,
    `  ${ANSI.dim}Responded model:${ANSI.reset} ${respondedModel}`,
  ];
  if (samplerEntries.length > 0) {
    lines.push(`  ${ANSI.dim}Samplers:${ANSI.reset}`);
    for (const [k, v] of samplerEntries) {
      lines.push(`    ${ANSI.dim}${k}:${ANSI.reset} ${formatSamplerLineValue(v)}`);
    }
  } else if (d.mode !== 'decision') {
    lines.push(`  ${ANSI.dim}Samplers:${ANSI.reset} (none)`);
  }
  if (d.mode !== 'decision') {
    lines.push(`  ${ANSI.dim}System Prompt:${ANSI.reset} ${systemPromptLabel}`);
  }
  lines.push(`  ${ANSI.dim}Streaming:${ANSI.reset} ${streamingLabel}`);
  if (statusText) {
    lines.push('');
    lines.push(`  ${ANSI.cyan}${ANSI.bold}${statusText}${ANSI.reset}`);
  }
  return lines;
}

function formatClockTime(isoString) {
  const d = new Date(isoString);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  const ms = String(d.getMilliseconds()).padStart(3, '0');
  return `${hh}:${mm}:${ss}.${ms}`;
}

function getCategoryStyle(category, level) {
  if (level === 'error' || category === 'error') {
    return { tag: 'ERROR', color: ANSI.red };
  }
  if (category === 'prompt') {
    return { tag: 'PROMPT', color: ANSI.cyan };
  }
  if (category === 'output') {
    return { tag: 'OUTPUT', color: ANSI.green };
  }
  if (category === 'change') {
    return { tag: 'CHANGE', color: ANSI.magenta };
  }
  if (level === 'warn') {
    return { tag: 'WARN', color: ANSI.yellow };
  }
  return { tag: 'SYSTEM', color: ANSI.blue };
}

function indentMultiline(text = '', prefix = '  │ ') {
  return String(text || '')
    .split(/\r?\n/)
    .map((line) => `${prefix}${line}`)
    .join('\n');
}


function printEntryToWindowsConsole(entry) {
  const timeStr = formatClockTime(entry.timestamp);
  const { tag, color } = getCategoryStyle(entry.category, entry.level);
  const divider = `${ANSI.gray}${'─'.repeat(74)}${ANSI.reset}`;
  const badgeText =
    Array.isArray(entry.badges) && entry.badges.length > 0
      ? ` ${ANSI.dim}[${entry.badges.map((b) => b.label).join(' • ')}]${ANSI.reset}`
      : '';

  const decision = entry.details?.mode === 'decision';
  const d = decision ? decisionLogView(entry.details) : entry.details;
  const label = decision && entry.category === 'prompt' ? 'DECISION' : tag;
  const header = `${ANSI.gray}[${timeStr}]${ANSI.reset} ` +
    `${color}${ANSI.bold}[${label}]${ANSI.reset} ` +
    `${ANSI.bold}${entry.title}${ANSI.reset}${badgeText}`;

  if (entry.category === 'prompt' && d) {
    const msgs = Array.isArray(d.messages) ? d.messages : [];
    const context = decision ? `Connection="${d.decisionConnection}"`
      : `Character="${d.character || 'Character'}" • Persona="${d.user || 'User'}"` +
        ` • Preset="${d.presetName || 'Default'}"`;
    const heading = decision ? `Decision Input (${entry.summary})`
      : `Compiled Prompt Messages (${msgs.length} turns • ~${d.totalTokens || 0} tokens)`;
    const lines = [
      divider, header,
      `  ${ANSI.dim}Endpoint:${ANSI.reset} POST ${d.endpoint || '(resolved upstream)'} (${d.protocol || 'openai'})`,
      `  ${ANSI.dim}Context :${ANSI.reset} ${context}`,
      `  ${ANSI.cyan}${ANSI.bold}${heading}:${ANSI.reset}`,
    ];
    for (const m of msgs) {
      const roleLabel = String(m.wireRole || m.role || 'user').toUpperCase();
      const nameSuffix = m.name ? (decision ? ` ${m.name}` : ` (${m.name})`) : '';
      const imgSuffix = m.images > 0 ? `, ${m.images} image(s)` : '';
      const tokens = m.tokens == null ? '' : `~${m.tokens} tok, `;
      lines.push(`  ${ANSI.yellow}┌── #${m.index} [${roleLabel}${nameSuffix}] ` +
        `(${tokens}${m.chars} chars${imgSuffix})${ANSI.reset}`);
      lines.push(indentMultiline(m.content || '(empty)', `  ${ANSI.gray}│${ANSI.reset} `));
    }
    lines.push(
      ...formatExecutionFooterLines(d, {
        fallbackStatusText: 'streaming request in progress...',
      }),
    );
    lines.push(divider);
    console.log(lines.join('\n'));
    return;
  }

  if (entry.category === 'output' && d) {
    const result = decision ? Object.keys(d.decision?.answers ?? {}).length : 0;
    const output = decision ? `Answers=${result}` : `Output=~${d.outputTokens ?? 0} tok`;
    const lines = [
      divider, header,
      `  ${ANSI.dim}Metrics :${ANSI.reset} Status=${d.status || 'completed'} • Duration=${d.durationMs ?? 0}ms${
        d.ttftMs ? ` • TTFT=${d.ttftMs}ms` : ''
      } • ${output}${d.tokensPerSec ? ` (${d.tokensPerSec} tok/s)` : ''
      }${d.savedFile ? ` • File="${d.savedFile}"` : ''}`,
    ];
    if (d.fallbackInfo) {
      lines.push(
        `  ${ANSI.yellow}Fallback:${ANSI.reset} Redirected from ${d.fallbackInfo.fromModel || 'primary'} -> ${d.modelName}`,
      );
    }
    if (d.reasoning) {
      lines.push(
        `  ${ANSI.magenta}${ANSI.bold}┌── [CHAIN OF THOUGHT / REASONING] (~${d.reasoningTokens || estimateTokens(d.reasoning)} tok${
          d.reasoningDurationMs ? `, ${d.reasoningDurationMs}ms` : ''
        })${ANSI.reset}`,
      );
      lines.push(indentMultiline(d.reasoning, `  ${ANSI.gray}│${ANSI.reset} `));
    }
    const heading = decision ? '[DECISION ANSWERS]'
      : `[ASSISTANT RESPONSE] (~${d.responseTokens || estimateTokens(d.response || '')} tok)`;
    lines.push(`  ${ANSI.green}${ANSI.bold}┌── ${heading}${ANSI.reset}`);
    const body = d.response || (decision && entry.summary) || '(empty)';
    lines.push(indentMultiline(body, `  ${ANSI.gray}│${ANSI.reset} `));
    lines.push(
      ...formatExecutionFooterLines(d, {
        fallbackStatusText:
          d.status === 'stopped'
            ? 'streaming request stopped'
            : 'streaming request finished',
      }),
    );
    lines.push(divider);
    console.log(lines.join('\n'));
    return;
  }

  if ((entry.category === 'error' || entry.level === 'error') && entry.details) {
    const lines = [divider, header];
    if (entry.summary) {
      lines.push(`  ${ANSI.red}${entry.summary}${ANSI.reset}`);
    }
    if (entry.details.errorBody || entry.details.meta) {
      const dump = sanitizePayloadForLog(entry.details.errorBody || entry.details.meta);
      lines.push(indentMultiline(JSON.stringify(dump, null, 2), `  ${ANSI.gray}│${ANSI.reset} `));
    }
    lines.push(divider);
    console.error(lines.join('\n'));
    return;
  }

  const scopePrefix = entry.scope ? `${ANSI.dim}${entry.scope}:${ANSI.reset} ` : '';
  const summaryPart = entry.summary ? ` — ${entry.summary}` : '';
  console.log(
    `${ANSI.gray}[${timeStr}]${ANSI.reset} ${color}${ANSI.bold}[${tag}]${ANSI.reset} ${scopePrefix}${entry.title}${summaryPart}${badgeText}`,
  );
}

/**
 * Records a structured log entry into the in-memory ring buffer, prints it to
 * the Windows console, and broadcasts it to all live UI console subscribers.
 */
export function recordConsoleLog({
  category = 'system',
  level = 'info',
  scope = 'System',
  title = '',
  summary = '',
  badges = [],
  details = null,
  silentTerminal = false,
} = {}) {
  const seq = nextSeq;
  nextSeq += 1;

  const entry = {
    id: `log_${SERVER_BOOT_ID}_${seq}`,
    bootId: SERVER_BOOT_ID,
    seq,
    timestamp: new Date().toISOString(),
    category: redactSecretsForLog(category),
    level: redactSecretsForLog(level),
    scope: redactSecretsForLog(scope || 'System'),
    title: redactSecretsForLog(title || 'Event'),
    summary: redactSecretsForLog(summary || ''),
    badges: Array.isArray(badges)
      ? badges
          .filter((b) => b && b.label)
          .map((b) => ({
            label: redactSecretsForLog(b.label),
            tone: redactSecretsForLog(b.tone || 'neutral'),
          }))
      : [],
    details: details ? sanitizePayloadForLog(details) : null,
  };

  logBuffer.push(entry);
  if (logBuffer.length > MAX_LOG_ENTRIES) {
    logBuffer.splice(0, logBuffer.length - MAX_LOG_ENTRIES);
  }

  if (!silentTerminal) {
    try {
      printEntryToWindowsConsole(entry);
    } catch {
      // Never break request handling because of terminal encoding edge cases
    }
  }

  for (const listener of subscribers) {
    try {
      listener({ type: 'entry', entry });
    } catch {
      // ignore stale subscriber errors
    }
  }

  return entry;
}

/**
 * Updates an existing buffered log entry (e.g. setting respondedModel or
 * transitioning streaming status from `in_progress` to `finished`) and
 * broadcasts the updated entry to all live UI console subscribers.
 */
export function updateConsoleLog(
  entryId,
  { title, summary, level, badges, detailsPatch } = {},
) {
  if (!entryId) return null;
  const idx = logBuffer.findIndex((item) => item && item.id === entryId);
  if (idx === -1) return null;

  const prev = logBuffer[idx];
  const nextDetails =
    detailsPatch && typeof detailsPatch === 'object'
      ? sanitizePayloadForLog({
          ...(prev.details || {}),
          ...detailsPatch,
        })
      : prev.details;

  const nextEntry = {
    ...prev,
    ...(title !== undefined ? { title: redactSecretsForLog(title) } : {}),
    ...(summary !== undefined ? { summary: redactSecretsForLog(summary) } : {}),
    ...(level !== undefined ? { level: redactSecretsForLog(level) } : {}),
    ...(Array.isArray(badges)
      ? {
          badges: badges
            .filter((b) => b && b.label)
            .map((b) => ({
              label: redactSecretsForLog(b.label),
              tone: redactSecretsForLog(b.tone || 'neutral'),
            })),
        }
      : {}),
    details: nextDetails,
  };

  logBuffer[idx] = nextEntry;

  for (const listener of subscribers) {
    try {
      listener({ type: 'update', entry: nextEntry });
    } catch {
      // ignore stale subscriber errors
    }
  }

  return nextEntry;
}

export function getConsoleLogsSnapshot({ afterSeq = 0, bootId = '' } = {}) {
  const sameBoot = !bootId || bootId === SERVER_BOOT_ID;
  const minSeq = sameBoot ? Number(afterSeq) || 0 : 0;
  const entries = minSeq > 0 ? logBuffer.filter((e) => e.seq > minSeq) : [...logBuffer];
  return {
    bootId: SERVER_BOOT_ID,
    entries,
    latestSeq: nextSeq - 1,
    totalBuffered: logBuffer.length,
  };
}

export function clearConsoleLogs() {
  logBuffer.length = 0;
  const clearedAt = new Date().toISOString();
  for (const listener of subscribers) {
    try {
      listener({ type: 'clear', clearedAt });
    } catch {
      // ignore
    }
  }
  return { clearedAt, latestSeq: nextSeq - 1 };
}

export function subscribeConsoleLogs(listener) {
  if (typeof listener !== 'function') return () => {};
  subscribers.add(listener);
  return () => {
    subscribers.delete(listener);
  };
}



