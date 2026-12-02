import {
  evaluatePromptModelFilter,
  hasActivePromptModelFilter,
} from './promptModelFilter.js';

/**
 * NexusTavern — Isomorphic Prompt Compilation & XML Group Inheritance Rules.
 *
 * Shared between server-side prompt compilation (`server/services/promptCompiler.js`)
 * and unit tests so Prompt Manager tree semantics (disabled XML groups, inherited
 * `role` / `@Depth` delivery on nested prompts & markers, `injection_trigger`, and
 * `bb_model_filter` model/family scoping) match the UI 1:1.
 */


const OPEN_GROUP_NAME_RE =
  /^\s*([▼▽])\s*\[(grp_[a-zA-Z0-9_-]+)\]\s*(?:(.*?)\s+)?<([a-zA-Z0-9_.:{}-]+)>\s*$/;
const CLOSE_GROUP_NAME_RE =
  /^\s*(?:\[\s*([▲△])\s*(grp_[a-zA-Z0-9_-]+)\s*\]|([▲△])\s*\[\s*(grp_[a-zA-Z0-9_-]+)\s*\])\s*<\/([a-zA-Z0-9_.:{}-]+)>\s*$/;

const VOID_HTML_TAGS = new Set([
  'br', 'hr', 'img', 'input', 'meta', 'link', 'area',
  'base', 'col', 'embed', 'source', 'track', 'wbr',
]);

function escapeRegExpLiteral(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function countTagOccurrences(content, tag, isClosing) {
  const esc = escapeRegExpLiteral(tag);
  const re = new RegExp(`<${isClosing ? '\\/' : ''}${esc}>`, 'g');
  const matches = String(content || '').match(re);
  return matches ? matches.length : 0;
}

function detectImplicitOpenTag(prompt) {
  if (!prompt || prompt.marker || prompt.identifier === 'chatHistory') return null;
  const nameStr = String(prompt.name || '');
  if (OPEN_GROUP_NAME_RE.test(nameStr) || CLOSE_GROUP_NAME_RE.test(nameStr)) return null;

  const raw = String(prompt.content || '');
  const strippedTail = raw.replace(/(?:\s|\{\{(?:trim|noop)\}\}|\{\{\/\/[\s\S]*?\}\})+$/gi, '');
  const m = strippedTail.match(/<([a-zA-Z{][a-zA-Z0-9_.:{}-]*)>$/);
  if (!m) return null;

  const xmlTag = m[1];
  if (VOID_HTML_TAGS.has(xmlTag.toLowerCase())) return null;
  if (countTagOccurrences(strippedTail, xmlTag, false) <= countTagOccurrences(strippedTail, xmlTag, true)) {
    return null;
  }
  return xmlTag;
}

function detectImplicitCloseTag(prompt) {
  if (!prompt || prompt.marker || prompt.identifier === 'chatHistory') return null;
  const nameStr = String(prompt.name || '');
  if (OPEN_GROUP_NAME_RE.test(nameStr) || CLOSE_GROUP_NAME_RE.test(nameStr)) return null;

  const raw = String(prompt.content || '');
  const strippedLead = raw.replace(/^(?:\s|\{\{(?:trim|noop)\}\}|\{\{\/\/[\s\S]*?\}\})+/gi, '');
  const m = strippedLead.match(/^<\/([a-zA-Z{][a-zA-Z0-9_.:{}-]*)>/);
  if (!m) return null;

  const xmlTag = m[1];
  if (VOID_HTML_TAGS.has(xmlTag.toLowerCase())) return null;
  if (countTagOccurrences(strippedLead, xmlTag, true) <= countTagOccurrences(strippedLead, xmlTag, false)) {
    return null;
  }
  return xmlTag;
}

function matchGroupBoundaryPairs(orderedPrompts = []) {
  const matchedCloseByOpenIdx = new Map();
  const openStack = [];

  for (let i = 0; i < orderedPrompts.length; i += 1) {
    const p = orderedPrompts[i];
    if (!p) continue;

    if (p.identifier === 'chatHistory') {
      openStack.length = 0;
      continue;
    }

    if (!p.marker) {
      const explicitClose = String(p.name || '').match(CLOSE_GROUP_NAME_RE);
      if (explicitClose) {
        const groupId = explicitClose[2] || explicitClose[4];
        let matchPos = -1;
        for (let s = openStack.length - 1; s >= 0; s -= 1) {
          if (openStack[s].isExplicit && openStack[s].groupId === groupId) {
            matchPos = s;
            break;
          }
        }
        if (matchPos !== -1) {
          const opened = openStack[matchPos];
          openStack.length = matchPos;
          matchedCloseByOpenIdx.set(opened.idx, i);
          continue;
        }
      }

      const explicitOpen = String(p.name || '').match(OPEN_GROUP_NAME_RE);
      if (explicitOpen) {
        openStack.push({ idx: i, groupId: explicitOpen[2], isExplicit: true });
        continue;
      }

      const implicitCloseTag = detectImplicitCloseTag(p);
      if (implicitCloseTag) {
        let matchPos = -1;
        for (let s = openStack.length - 1; s >= 0; s -= 1) {
          if (!openStack[s].isExplicit && openStack[s].xmlTag === implicitCloseTag) {
            matchPos = s;
            break;
          }
        }
        if (matchPos !== -1) {
          const opened = openStack[matchPos];
          openStack.length = matchPos;
          matchedCloseByOpenIdx.set(opened.idx, i);
          continue;
        }
      }

      const implicitOpenTag = detectImplicitOpenTag(p);
      if (implicitOpenTag) {
        openStack.push({ idx: i, xmlTag: implicitOpenTag, isExplicit: false });
      }
    }
  }

  return matchedCloseByOpenIdx;
}


/**
 * Checks whether a prompt's `injection_trigger` array allows firing for `generationType`.
 * Empty or missing `injection_trigger` fires on every generation mode (SillyTavern standard).
 */
export function matchesPromptInjectionTrigger(triggers, generationType = 'normal') {
  if (!Array.isArray(triggers) || triggers.length === 0) {
    return true;
  }
  const normalizedTriggers = triggers
    .map((t) => String(t || '').trim().toLowerCase())
    .filter(Boolean);
  if (normalizedTriggers.length === 0) {
    return true;
  }

  const rawMode = String(generationType || 'normal').trim().toLowerCase();
  const mode = rawMode === 'reply' ? 'normal' : rawMode === 'regenerate' ? 'swipe' : rawMode;

  if (mode === 'swipe') {
    return normalizedTriggers.includes('swipe') || normalizedTriggers.includes('regenerate');
  }
  return normalizedTriggers.includes(mode);
}

export function normalizePromptRole(rawRole, fallback = 'system') {
  if (rawRole === 'user' || rawRole === 'assistant' || rawRole === 'system') {
    return rawRole;
  }
  if (rawRole === 1 || rawRole === '1') return 'user';
  if (rawRole === 2 || rawRole === '2') return 'assistant';
  if (rawRole === 0 || rawRole === '0') return 'system';
  return fallback;
}

/**
 * Resolves the active flat prompt sequence for compilation:
 * 1. Skips entire disabled XML groups (when either boundary is disabled or trigger-filtered)
 *    so stray enabled child prompts inside a disabled folder never leak into LLM context.
 * 2. Propagates an active XML group's `role` and `@Depth` delivery (`injection_position`,
 *    `injection_depth`, `injection_order`) to all nested prompts AND system markers
 *    (except `chatHistory`), keeping XML groups intact without mid-group role splits.
 * 3. Filters individual prompts by `enabled` and `injection_trigger`.
 */
export function resolveEffectiveOrderedPrompts(
  orderedPrompts = [],
  { generationType = 'normal', activeModelContext = null, customFamilies = [] } = {},
) {
  if (!Array.isArray(orderedPrompts) || orderedPrompts.length === 0) {
    return [];
  }

  const matchedCloseByOpenIdx = matchGroupBoundaryPairs(orderedPrompts);
  const effective = [];

  const matchesModelFilter = (promptObj) => {
    if (!promptObj || !hasActivePromptModelFilter(promptObj.bb_model_filter)) {
      return true;
    }
    return evaluatePromptModelFilter(
      promptObj.bb_model_filter,
      activeModelContext,
      customFamilies,
    ).isMatch;
  };

  function walkRange(startIdx, endIdx, currentDepth, inheritedDelivery) {
    let i = startIdx;
    while (i < endIdx) {
      const p = orderedPrompts[i];
      if (!p) {
        i += 1;
        continue;
      }

      const closeIdx = matchedCloseByOpenIdx.get(i);
      if (
        closeIdx !== undefined &&
        closeIdx > i &&
        closeIdx < endIdx &&
        currentDepth < 2
      ) {
        const closePrompt = orderedPrompts[closeIdx];
        const groupModelFilter = hasActivePromptModelFilter(p.bb_model_filter)
          ? p.bb_model_filter
          : closePrompt?.bb_model_filter || null;
        const groupMatchesModel = !hasActivePromptModelFilter(groupModelFilter)
          ? true
          : evaluatePromptModelFilter(
              groupModelFilter,
              activeModelContext,
              customFamilies,
            ).isMatch;

        const groupEnabled =
          Boolean(p.enabled) &&
          Boolean(closePrompt?.enabled) &&
          matchesPromptInjectionTrigger(p.injection_trigger, generationType) &&
          matchesPromptInjectionTrigger(closePrompt?.injection_trigger, generationType) &&
          groupMatchesModel;

        if (!groupEnabled) {
          i = closeIdx + 1;
          continue;
        }

        const groupDelivery = inheritedDelivery || {
          role: normalizePromptRole(p.role, 'system'),
          injection_position: Number(p.injection_position ?? 0),
          injection_depth: Number(p.injection_depth ?? 4),
          injection_order: Number(p.injection_order ?? 100),
        };

        effective.push({ ...p, ...groupDelivery, enabled: true });
        walkRange(i + 1, closeIdx, currentDepth + 1, groupDelivery);
        effective.push({ ...closePrompt, ...groupDelivery, enabled: true });
        i = closeIdx + 1;
        continue;
      }

      if (p.identifier === 'chatHistory') {
        effective.push({ ...p, enabled: true });
        i += 1;
        continue;
      }

      if (
        !p.enabled ||
        !matchesPromptInjectionTrigger(p.injection_trigger, generationType) ||
        !matchesModelFilter(p)
      ) {
        i += 1;
        continue;
      }

      if (inheritedDelivery) {
        effective.push({
          ...p,
          role: inheritedDelivery.role,
          injection_position: inheritedDelivery.injection_position,
          injection_depth: inheritedDelivery.injection_depth,
          injection_order: inheritedDelivery.injection_order,
        });
      } else {
        effective.push({
          ...p,
          role: normalizePromptRole(p.role, 'system'),
        });
      }

      i += 1;
    }
  }

  walkRange(0, orderedPrompts.length, 0, null);
  return effective;
}
export function resolveEffectiveUseSysprompt(oaiData = {}, targetOrProtocol = 'openai') {
  if (!oaiData || typeof oaiData !== 'object') return true;
  if (typeof oaiData.use_sysprompt === 'boolean') {
    return oaiData.use_sysprompt;
  }
  const proto =
    typeof targetOrProtocol === 'string'
      ? targetOrProtocol.toLowerCase()
      : String(targetOrProtocol?.protocol || 'openai').toLowerCase();
  const route =
    typeof targetOrProtocol === 'object' && targetOrProtocol
      ? String(targetOrProtocol.routeId || '').toLowerCase()
      : '';
  const model =
    typeof targetOrProtocol === 'object' && targetOrProtocol
      ? String(targetOrProtocol.upstreamModelId || targetOrProtocol.modelId || '').toLowerCase()
      : '';

  if (proto === 'anthropic' || route.includes('claude') || model.includes('claude')) {
    if (typeof oaiData.claude_use_sysprompt === 'boolean') {
      return oaiData.claude_use_sysprompt;
    }
  }
  if (
    proto === 'gemini' ||
    route.includes('google') ||
    route.includes('gemini') ||
    route.includes('vertex') ||
    model.includes('gemini')
  ) {
    if (typeof oaiData.use_makersuite_sysprompt === 'boolean') {
      return oaiData.use_makersuite_sysprompt;
    }
  }
  if (proto === 'openai') {
    return true;
  }
  return Boolean(oaiData.claude_use_sysprompt ?? oaiData.use_makersuite_sysprompt ?? true);
}

