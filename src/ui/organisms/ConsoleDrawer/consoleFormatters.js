import { formatDecisionDetails } from '../../../core/chats/decisionContract.js';

export const CONSOLE_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'prompt', label: 'Prompts' },
  { id: 'output', label: 'Outputs' },
  { id: 'change', label: 'Changes' },
  { id: 'system', label: 'System' },
  { id: 'error', label: 'Errors' },
];

export function resolveEntryCategoryMeta(entry) {
  const cat = entry?.category || 'system';
  const lvl = entry?.level || 'info';

  if (cat === 'error' || lvl === 'error') {
    return { key: 'error', badge: 'ERROR', icon: 'errorCircle' };
  }
  if (cat === 'prompt') {
    const badge = entry.details?.mode === 'decision' ? 'DECISION' : 'PROMPT';
    return { key: 'prompt', badge, icon: 'fileCode' };
  }
  if (cat === 'output') {
    return {
      key: 'output',
      badge: lvl === 'warn' ? 'STOPPED' : 'OUTPUT',
      icon: 'sparkles',
    };
  }
  if (cat === 'change') {
    return { key: 'change', badge: 'CHANGE', icon: 'edit' };
  }
  if (lvl === 'warn') {
    return { key: 'warn', badge: 'WARN', icon: 'warning' };
  }
  return { key: 'system', badge: 'SYSTEM', icon: 'info' };
}

export function formatConsoleTime(isoString) {
  if (!isoString) return '--:--:--';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return '--:--:--';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  const ms = String(d.getMilliseconds()).padStart(3, '0');
  return `${hh}:${mm}:${ss}.${ms}`;
}

export function matchesConsoleFilter(entry, activeFilter = 'all') {
  if (!entry) return false;
  if (activeFilter === 'all') return true;
  if (activeFilter === 'error') {
    return entry.category === 'error' || entry.level === 'error' || entry.level === 'warn';
  }
  return entry.category === activeFilter;
}

export function matchesConsoleQuery(entry, rawQuery = '') {
  const q = String(rawQuery || '').trim().toLowerCase();
  if (!q) return true;
  if (!entry) return false;

  const haystacks = [
    entry.title,
    entry.summary,
    entry.scope,
    entry.category,
    ...(Array.isArray(entry.badges) ? entry.badges.map((b) => b.label) : []),
  ];

  const d = entry.details;
  if (d) {
    haystacks.push(
      d.endpoint,
      d.connectionName,
      d.modelName,
      d.modelId,
      d.requestedModel,
      d.respondedModel,
      d.streaming?.modeLabel,
      d.streaming?.statusText,
      d.character,
      d.user,
      d.presetName,
      d.response,
      d.reasoning,
    );
    if (Array.isArray(d.messages)) {
      for (const m of d.messages) {
        haystacks.push(m.role, m.name, m.content);
      }
    }
    if (d.decision) haystacks.push(formatDecisionDetails(d.decision));
    if (d.errorBody) {
      haystacks.push(JSON.stringify(d.errorBody));
    }
  }

  return haystacks.some((item) => item && String(item).toLowerCase().includes(q));
}

// Prefer wire values over compiled settings, even under Gemini aliases.
export function buildConsoleSamplerPairs(details = {}) {
  const wireSamplers =
    details?.wireSamplers && typeof details.wireSamplers === 'object'
      ? details.wireSamplers
      : {};
  const compiledSamplers =
    details?.compiledSamplers && typeof details.compiledSamplers === 'object'
      ? details.compiledSamplers
      : null;

  const seen = new Set();
  const pairs = [];
  const pushPair = (k, v) => {
    if (!k || seen.has(k)) return;
    seen.add(k);
    pairs.push([k, v]);
  };

  for (const [k, v] of Object.entries(wireSamplers)) {
    if (k === 'model' || k === 'stream' || k === 'safetySettings' || k === 'safety_settings') {
      continue;
    }
    pushPair(k, v);
  }

  if (compiledSamplers) {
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
      if (
        (k === 'max_tokens' && seen.has('maxOutputTokens')) ||
        (k === 'top_p' && seen.has('topP')) ||
        (k === 'top_k' && seen.has('topK'))
      ) {
        continue;
      }
      pushPair(k, compiledSamplers[k]);
    }
  }

  return pairs;
}

function formatSamplerVal(val) {
  if (val === null || val === undefined) return 'null';
  if (typeof val === 'object') return JSON.stringify(val);
  return String(val);
}

function appendFooterForClipboard(lines, d, fallbackStatusText) {
  const requestedModel = d.requestedModel || d.modelId || d.modelName || '(unknown)';
  const respondedModel =
    d.respondedModel ||
    (d.streaming?.status === 'in_progress'
      ? '(pending...)'
      : '(not reported by provider)');
  const streamingLabel =
    d.streaming?.modeLabel ||
    (d.wireSamplers?.stream === false ? 'Off (No SSE)' : 'On (SSE)');
  const useSyspromptFlag =
    typeof d.compiledSamplers?.use_sysprompt === 'boolean'
      ? d.compiledSamplers.use_sysprompt
      : d.rawPayload
        ? Boolean(
            d.rawPayload.system ||
              d.rawPayload.systemInstruction ||
              (Array.isArray(d.rawPayload.messages) &&
                d.rawPayload.messages.some((m) => m?.role === 'system')),
          )
        : null;
  const systemPromptLabel =
    useSyspromptFlag === true
      ? 'On (Native API system)'
      : useSyspromptFlag === false
        ? 'Off (Converted to user)'
        : '(unknown)';
  const statusText = d.streaming?.statusText || fallbackStatusText || '';
  const samplerPairs = buildConsoleSamplerPairs(d);

  lines.push(`  Requested model: ${requestedModel}`);
  lines.push(`  Responded model: ${respondedModel}`);
  if (samplerPairs.length > 0) {
    lines.push('  Samplers:');
    for (const [k, v] of samplerPairs) {
      lines.push(`    ${k}: ${formatSamplerVal(v)}`);
    }
  }
  if (d.mode !== 'decision') lines.push(`  System Prompt: ${systemPromptLabel}`);
  lines.push(`  Streaming: ${streamingLabel}`);
  if (statusText) {
    lines.push('');
    lines.push(`  ${statusText}`);
  }
}

export function formatEntryForClipboard(entry) {
  if (!entry) return '';
  const timeStr = formatConsoleTime(entry.timestamp);
  const meta = resolveEntryCategoryMeta(entry);
  const badgeStr =
    Array.isArray(entry.badges) && entry.badges.length > 0
      ? ` [${entry.badges.map((b) => b.label).join(' • ')}]`
      : '';
  const lines = [
    '──────────────────────────────────────────────────────────────────────────',
    `[${timeStr}] [${meta.badge}] ${entry.scope ? `${entry.scope}: ` : ''}${entry.title}${badgeStr}`,
  ];

  if (entry.summary) {
    lines.push(`  Summary : ${entry.summary}`);
  }

  const d = entry.details;
  if (d?.mode === 'decision') {
    if (entry.category === 'prompt') {
      lines.push(`  Endpoint: POST ${d.endpoint} (${d.protocol})`);
      lines.push(`  Context : Connection="${d.decisionConnection}"`);
    } else {
      lines.push(`  Metrics : Status=${d.status} • Duration=${d.durationMs}ms`);
    }
    if (d.decision) lines.push(formatDecisionDetails(d.decision));
    appendFooterForClipboard(lines, d);
  } else if (entry.category === 'prompt' && d) {
    lines.push(`  Endpoint: POST ${d.endpoint || ''} (${d.protocol || 'openai'})`);
    lines.push(
      `  Context : Character="${d.character || ''}" • Persona="${d.user || ''}" • Preset="${d.presetName || ''}"`,
    );
    const msgs = Array.isArray(d.messages) ? d.messages : [];
    lines.push(`  Messages (${msgs.length} turns • ~${d.totalTokens || 0} tok):`);
    for (const m of msgs) {
      const role = String(m.wireRole || m.role || 'user').toUpperCase();
      lines.push(`  ┌── #${m.index} [${role}] (~${m.tokens} tok, ${m.chars} chars)`);
      for (const ln of String(m.content || '').split(/\r?\n/)) {
        lines.push(`  │ ${ln}`);
      }
    }
    appendFooterForClipboard(lines, d, 'streaming request in progress...');
  } else if (entry.category === 'output' && d) {
    lines.push(
      `  Metrics : Status=${d.status || 'completed'} • Duration=${d.durationMs ?? 0}ms${
        d.ttftMs ? ` • TTFT=${d.ttftMs}ms` : ''
      } • Output=~${d.outputTokens ?? 0} tok${d.tokensPerSec ? ` (${d.tokensPerSec} tok/s)` : ''}`,
    );
    if (d.reasoning) {
      lines.push(`  ┌── [CHAIN OF THOUGHT / REASONING]`);
      for (const ln of String(d.reasoning).split(/\r?\n/)) {
        lines.push(`  │ ${ln}`);
      }
    }
    lines.push(`  ┌── [ASSISTANT RESPONSE]`);
    for (const ln of String(d.response || '').split(/\r?\n/)) {
      lines.push(`  │ ${ln}`);
    }
    appendFooterForClipboard(
      lines,
      d,
      d.status === 'stopped' ? 'streaming request stopped' : 'streaming request finished',
    );
  } else if (d && (d.errorBody || d.meta)) {
    lines.push(JSON.stringify(d.errorBody || d.meta, null, 2));
  }

  return lines.join('\n');
}

export async function copyConsoleText(text) {
  const str = String(text || '');
  if (!str) return false;
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(str);
      return true;
    } catch {
      // fallback below
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const ta = document.createElement('textarea');
    ta.value = str;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
