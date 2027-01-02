import { estimateTextTokens } from '@core/presets/tokenEstimator.js';
import { USER_MESSAGE_PROMPT_ID, buildUserMessagePrompt } from '@core/presets/userMessageTemplate.js';
import { formatCompactTokens } from '@core/utils/tokenFormat.js';
import { applyExtensionPromptOverride, readExtensionPromptOverride } from './extensionPromptOverrides.js';
import {
  normalizeRecapConfig,
  DEFAULT_OPENING_PROMPT,
  DEFAULT_CLOSING_PROMPT,
} from '@core/recap/recapEngine.js';
import {
  normalizeAutoTitleConfig,
  DEFAULT_AUTO_TITLE_INSTRUCTION_PROMPT,
  DEFAULT_AUTO_TITLE_NUDGE_PROMPT,
  DEFAULT_AUTO_START_SUMMARY_PROMPT,
} from '@core/chats/chatAutoTitle.js';
import {
  DEFAULT_GROUP_SYSTEM_PROMPT,
  normalizeGroupPromptSettings,
} from '@core/groups/groupPromptModel.js';
import {
  normalizePromptModelFilter,
  hasActivePromptModelFilter,
  serializePromptModelFilterForStorage,
  resolvePromptModelFilterBadgeMeta,
} from '@core/presets/promptModelFilter.js';

export { estimateTextTokens };

/**
 * SillyTavern + BookboundUI 100% Compatible XML Prompt Groups & Tree Model.
 *
 * Level 1 group markers:
 *   Open prompt name:  "▼ [grp_0001] <xml_name>" (or with optional label before <xml_name>)
 *   Close prompt name: "[▲ grp_0001] </xml_name>"
 * Level 2 nested group markers:
 *   Open prompt name:  "▽ [grp_0002] <xml_name>"
 *   Close prompt name: "[△ grp_0002] </xml_name>"
 */

const OPEN_GROUP_NAME_RE =
  /^\s*([▼▽])\s*\[(grp_[a-zA-Z0-9_-]+)\]\s*(?:(.*?)\s+)?<([a-zA-Z0-9_.:{}-]+)>\s*$/;
const CLOSE_GROUP_NAME_RE =
  /^\s*(?:\[\s*([▲△])\s*(grp_[a-zA-Z0-9_-]+)\s*\]|([▲△])\s*\[\s*(grp_[a-zA-Z0-9_-]+)\s*\])\s*<\/([a-zA-Z0-9_.:{}-]+)>\s*$/;

const VOID_HTML_TAGS = new Set([
  'br',
  'hr',
  'img',
  'input',
  'meta',
  'link',
  'area',
  'base',
  'col',
  'embed',
  'source',
  'track',
  'wbr',
]);

export const NON_GROUPABLE_PROMPT_IDS = new Set(['chatHistory']);

export function resolvePromptItemId(promptObj, index = 0) {
  const raw = typeof promptObj?.identifier === 'string' ? promptObj.identifier.trim() : '';
  return raw || `pm_recovered_${index + 1}`;
}
export const ASSISTANT_PREFILL_PROMPT_ID = '__nexus_assistant_prefill__';
export const MESSAGE_RECAP_OPENING_PROMPT_ID = '__nexus_ext_message_recap_opening__';
export const MESSAGE_RECAP_CLOSING_PROMPT_ID = '__nexus_ext_message_recap_closing__';
export const AUTO_TITLE_INSTRUCTION_PROMPT_ID = '__nexus_ext_auto_title_instruction__';
export const AUTO_TITLE_NUDGE_PROMPT_ID = '__nexus_ext_auto_title_nudge__';
export const AUTO_TITLE_START_SUMMARY_PROMPT_ID = '__nexus_ext_auto_title_start_summary__';
export const GROUP_CHAT_SYSTEM_PROMPT_ID = '__nexus_ext_group_chat_rules__';

const TRIM_LEADING_WS_AND_BRAILLE_RE = /^[\s\u2800\u200B\uFEFF]+/u;
const LEADING_PROMPT_EMOJI_RE =
  /^(?:[\u{1F1E6}-\u{1F1FF}]{2}|[0-9#*]\uFE0F?\u20E3|(?:(?![\u25BC\u25BD\u25B2\u25B3])(?:\p{Extended_Pictographic}|\p{Emoji_Presentation}|[\u2600-\u27BF\u2139\u24C2]|\u{1F170}-\u{1F251}))(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D(?:\p{Extended_Pictographic}|\p{Emoji_Presentation}|[\u2600-\u27BF])(?:\uFE0F|\p{Emoji_Modifier})?)*)/u;

/**
 * Trims leading standard spaces and Braille blank characters (`\u2800`) from a prompt/group title.
 * If the resulting title starts with an emoji grapheme, extracts that emoji into `bb_icon`
 * and strips it (plus any trailing spaces/Braille blanks) from the title.
 */
export function normalizePromptNameAndEmoji(rawName = '', existingEmoji = '') {
  const rawStr = String(rawName ?? '');
  if (OPEN_GROUP_NAME_RE.test(rawStr) || CLOSE_GROUP_NAME_RE.test(rawStr)) {
    return { name: rawStr, bb_icon: existingEmoji || '' };
  }

  let cleaned = rawStr.replace(TRIM_LEADING_WS_AND_BRAILLE_RE, '');
  let extractedEmoji = '';

  const match = cleaned.match(LEADING_PROMPT_EMOJI_RE);
  if (match && match[0]) {
    const rest = cleaned.slice(match[0].length).replace(TRIM_LEADING_WS_AND_BRAILLE_RE, '');
    extractedEmoji = match[0];
    cleaned = rest;
  }

  return {
    name: cleaned,
    bb_icon: extractedEmoji || existingEmoji || '',
  };
}

export const UNDELETABLE_SYSTEM_PROMPT_IDS = new Set([
  'main',
  'nsfw',
  'jailbreak',
  'dialogueExamples',
  'chatHistory',
  'worldInfoBefore',
  'worldInfoAfter',
  'charDescription',
  'charPersonality',
  'scenario',
  'personaDescription',
  'enhanceDefinitions',
]);

export function sanitizeXmlTagName(raw) {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^<+|\/?>+$/g, '')
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/[^a-z0-9_.:{}-]/g, '')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!cleaned) return 'prompt_group';
  if (/^[0-9.-]/.test(cleaned)) return `grp_${cleaned}`;
  return cleaned;
}

function escapeRegExpLiteral(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function countTagOccurrences(content, tag, isClosing) {
  const esc = escapeRegExpLiteral(tag);
  const re = new RegExp(`<${isClosing ? '\\/' : ''}${esc}>`, 'g');
  const matches = String(content || '').match(re);
  return matches ? matches.length : 0;
}

/**
 * Detects an implicit opening group prompt whose content ends with an unclosed `<tag>`
 * (with optional prefix/preamble text before `<tag>`).
 */
export function detectImplicitOpenGroupPrompt(prompt) {
  if (!prompt || prompt.marker || prompt.identifier === 'chatHistory') return null;
  if (OPEN_GROUP_NAME_RE.test(String(prompt.name || ''))) return null;
  if (CLOSE_GROUP_NAME_RE.test(String(prompt.name || ''))) return null;

  const raw = String(prompt.content || '');
  const strippedTail = raw.replace(/(?:\s|\{\{(?:trim|noop)\}\}|\{\{\/\/[\s\S]*?\}\})+$/gi, '');
  const m = strippedTail.match(/<([a-zA-Z{][a-zA-Z0-9_.:{}-]*)>$/);
  if (!m) return null;

  const xmlTag = m[1];
  if (VOID_HTML_TAGS.has(xmlTag.toLowerCase())) return null;

  const opens = countTagOccurrences(strippedTail, xmlTag, false);
  const closes = countTagOccurrences(strippedTail, xmlTag, true);
  if (opens <= closes) return null;

  return { xmlTag };
}

/**
 * Detects an implicit closing group prompt whose content starts with an unmatched `</tag>`
 * (with optional postfix/postamble text after `</tag>`).
 */
export function detectImplicitCloseGroupPrompt(prompt) {
  if (!prompt || prompt.marker || prompt.identifier === 'chatHistory') return null;
  if (OPEN_GROUP_NAME_RE.test(String(prompt.name || ''))) return null;
  if (CLOSE_GROUP_NAME_RE.test(String(prompt.name || ''))) return null;

  const raw = String(prompt.content || '');
  const strippedLead = raw.replace(/^(?:\s|\{\{(?:trim|noop)\}\}|\{\{\/\/[\s\S]*?\}\})+/gi, '');
  const m = strippedLead.match(/^<\/([a-zA-Z{][a-zA-Z0-9_.:{}-]*)>/);
  if (!m) return null;

  const xmlTag = m[1];
  if (VOID_HTML_TAGS.has(xmlTag.toLowerCase())) return null;

  const opens = countTagOccurrences(strippedLead, xmlTag, false);
  const closes = countTagOccurrences(strippedLead, xmlTag, true);
  if (closes <= opens) return null;

  return { xmlTag };
}

export function parseOpenGroupPrompt(prompt) {
  if (!prompt || prompt.marker) return null;
  const m = String(prompt.name || '').match(OPEN_GROUP_NAME_RE);
  if (!m) return null;
  const symbol = m[1];
  const groupId = m[2];
  const customTitle = (m[3] || '').trim();
  const xmlTag = m[4];
  const normGroup = normalizePromptNameAndEmoji(customTitle || xmlTag, prompt.bb_icon || '');
  return {
    level: symbol === '▽' ? 2 : 1,
    groupId,
    xmlTag,
    groupName: normGroup.name || xmlTag,
    extractedIcon: normGroup.bb_icon || '',
    isExplicit: true,
  };
}

export function parseCloseGroupPrompt(prompt) {
  if (!prompt || prompt.marker) return null;
  const m = String(prompt.name || '').match(CLOSE_GROUP_NAME_RE);
  if (!m) return null;
  const symbol = m[1] || m[3];
  const groupId = m[2] || m[4];
  const xmlTag = m[5];
  return {
    level: symbol === '△' ? 2 : 1,
    groupId,
    xmlTag,
  };
}

export function extractPreambleFromOpenContent(content, xmlTag) {
  const raw = String(content || '');
  const openTag = `<${xmlTag}>`;
  const idx = raw.lastIndexOf(openTag);
  if (idx === -1) return raw;
  return raw.slice(0, idx).replace(/\r?\n$/, '');
}

export function buildOpenPromptContent(preamble, xmlTag) {
  const cleanTag = sanitizeXmlTagName(xmlTag);
  const pre = String(preamble || '').trim();
  return pre ? `${pre}\n<${cleanTag}>` : `<${cleanTag}>`;
}

export function extractPostambleFromCloseContent(content, xmlTag) {
  const raw = String(content || '');
  const closeTag = `</${xmlTag}>`;
  const idx = raw.indexOf(closeTag);
  if (idx === -1) return raw;
  return raw.slice(idx + closeTag.length).replace(/^\r?\n/, '');
}

export function buildClosePromptContent(postamble, xmlTag) {
  const cleanTag = sanitizeXmlTagName(xmlTag);
  const post = String(postamble || '').trim();
  return post ? `</${cleanTag}>\n${post}` : `</${cleanTag}>`;
}

export function formatOpenGroupMarkerName(groupId, xmlTag, level = 1) {
  const sym = level >= 2 ? '▽' : '▼';
  const cleanTag = sanitizeXmlTagName(xmlTag);
  return `${sym} [${groupId}] <${cleanTag}>`;
}

export function formatCloseGroupMarkerName(groupId, xmlTag, level = 1) {
  const sym = level >= 2 ? '△' : '▲';
  const cleanTag = sanitizeXmlTagName(xmlTag);
  return `[${sym} ${groupId}] </${cleanTag}>`;
}

export function estimatePromptTokens(prompt, tokenContext = null) {
  if (!prompt) return 0;
  if (prompt.marker) {
    if (!tokenContext) return 0;
    switch (prompt.identifier) {
      case 'chatHistory':
        return Math.max(0, Number(tokenContext.chatHistoryTokens) || 0);
      case 'charDescription':
        return estimateTextTokens(tokenContext.charDescription, tokenContext);
      case 'charPersonality':
        return estimateTextTokens(tokenContext.charPersonality, tokenContext);
      case 'scenario':
        return estimateTextTokens(tokenContext.scenario, tokenContext);
      case 'personaDescription':
        return estimateTextTokens(tokenContext.personaDescription, tokenContext);
      case 'dialogueExamples':
        return estimateTextTokens(tokenContext.mesExample, tokenContext);
      default:
        return 0;
    }
  }
  return estimateTextTokens(prompt.content, tokenContext);
}

export { formatCompactTokens };
export function buildPromptTree(orderedPrompts = [], tokenContext = null) {
  const n = orderedPrompts.length;
  const matchedPairByOpenIdx = new Map();
  const openStack = [];

  for (let i = 0; i < n; i += 1) {
    const p = orderedPrompts[i];
    if (!p) continue;

    if (p.identifier === 'chatHistory') {
      openStack.length = 0;
      continue;
    }

    const explicitClose = parseCloseGroupPrompt(p);
    if (explicitClose) {
      let matchStackPos = -1;
      for (let s = openStack.length - 1; s >= 0; s -= 1) {
        if (openStack[s].isExplicit && openStack[s].groupId === explicitClose.groupId) {
          matchStackPos = s;
          break;
        }
      }
      if (matchStackPos !== -1) {
        const opened = openStack[matchStackPos];
        openStack.length = matchStackPos;
        matchedPairByOpenIdx.set(opened.idx, {
          closeIdx: i,
          groupId: opened.groupId,
          xmlTag: opened.xmlTag,
          groupName: opened.groupName,
          extractedIcon: opened.extractedIcon,
          isExplicit: true,
        });
        continue;
      }
    }

    const explicitOpen = parseOpenGroupPrompt(p);
    if (explicitOpen) {
      openStack.push({
        idx: i,
        ...explicitOpen,
      });
      continue;
    }

    const implicitClose = detectImplicitCloseGroupPrompt(p);
    if (implicitClose) {
      let matchStackPos = -1;
      for (let s = openStack.length - 1; s >= 0; s -= 1) {
        if (!openStack[s].isExplicit && openStack[s].xmlTag === implicitClose.xmlTag) {
          matchStackPos = s;
          break;
        }
      }
      if (matchStackPos !== -1) {
        const opened = openStack[matchStackPos];
        openStack.length = matchStackPos;
        matchedPairByOpenIdx.set(opened.idx, {
          closeIdx: i,
          groupId: `auto_${opened.identifier || opened.idx}`,
          xmlTag: opened.xmlTag,
          groupName: opened.xmlTag,
          extractedIcon: opened.extractedIcon || '',
          isExplicit: false,
        });
        continue;
      }
    }

    const implicitOpen = detectImplicitOpenGroupPrompt(p);
    if (implicitOpen) {
      const normOpen = normalizePromptNameAndEmoji(p.name, p.bb_icon);
      openStack.push({
        idx: i,
        identifier: p.identifier,
        xmlTag: implicitOpen.xmlTag,
        groupName: implicitOpen.xmlTag,
        extractedIcon: p.bb_icon || normOpen.bb_icon || '',
        isExplicit: false,
      });
    }
  }

  const activeModelMeta =
    tokenContext?.activeModelMeta || tokenContext?.promptCacheInfo?.activeModelMeta || null;
  const customFamilies = Array.isArray(activeModelMeta?.customFamilies)
    ? activeModelMeta.customFamilies
    : [];

  function parseRange(startIdx, endIdx, currentDepth) {
    const nodes = [];
    let i = startIdx;

    while (i < endIdx) {
      const p = orderedPrompts[i];
      if (!p) {
        i += 1;
        continue;
      }

      const pair = matchedPairByOpenIdx.get(i);
      if (pair && pair.closeIdx > i && pair.closeIdx < endIdx && currentDepth < 2) {
        const closePrompt = orderedPrompts[pair.closeIdx];
        const children = parseRange(i + 1, pair.closeIdx, currentDepth + 1);
        const hasSubgroups = children.some((c) => c.type === 'group');
        const groupEnabled = Boolean(p.enabled) && Boolean(closePrompt.enabled);
        const rawGroupFilter = hasActivePromptModelFilter(p.bb_model_filter)
          ? p.bb_model_filter
          : closePrompt?.bb_model_filter || null;
        const normalizedGroupFilter = normalizePromptModelFilter(rawGroupFilter);
        const groupModelBadgeMeta = resolvePromptModelFilterBadgeMeta(
          normalizedGroupFilter,
          activeModelMeta,
          customFamilies,
        );
        const isGroupModelFilteredOut = Boolean(
          groupModelBadgeMeta && !groupModelBadgeMeta.isMatch,
        );

        const activeChildSum = children.reduce((acc, ch) => {
          const isChildEnabled = ch.type === 'group' ? ch.enabled : Boolean(ch.prompt?.enabled);
          const isChildModelFiltered = Boolean(ch.isModelFilteredOut);
          return isChildEnabled && !isChildModelFiltered ? acc + (ch.tokens || 0) : acc;
        }, 0);
        const groupTokens =
          estimatePromptTokens(p, tokenContext) +
          estimatePromptTokens(closePrompt, tokenContext) +
          activeChildSum;
        const enabledChildrenCount = children.filter((ch) =>
          ch.type === 'group' ? ch.enabled : ch.prompt?.enabled,
        ).length;

        const normalizedTag = sanitizeXmlTagName(
          pair.xmlTag && pair.xmlTag !== 'prompt_group'
            ? pair.xmlTag
            : pair.groupName || pair.xmlTag,
        );

        nodes.push({
          type: 'group',
          id: pair.groupId,
          groupId: pair.groupId,
          xmlTag: normalizedTag,
          groupName: normalizedTag,
          level: currentDepth + 1,
          openPrompt: p,
          closePrompt,
          preamble: extractPreambleFromOpenContent(p.content, pair.xmlTag),
          postamble: extractPostambleFromCloseContent(closePrompt.content, pair.xmlTag),
          role: p.role || 'system',
          injection_position: p.injection_position ?? 0,
          injection_depth: p.injection_depth ?? 4,
          injection_order: p.injection_order ?? 100,
          bb_icon: pair.extractedIcon || p.bb_icon || '',
          bb_model_filter: normalizedGroupFilter,
          modelBadgeMeta: groupModelBadgeMeta,
          isModelFilteredOut: isGroupModelFilteredOut,
          enabled: groupEnabled,
          children,
          hasSubgroups,
          tokens: groupTokens,
          enabledChildrenCount,
        });
        i = pair.closeIdx + 1;
        continue;
      }

      const normPrompt = normalizePromptNameAndEmoji(p.name, p.bb_icon);
      const safeIdentifier = resolvePromptItemId(p, i);
      const normalizedPromptFilter = normalizePromptModelFilter(p.bb_model_filter);
      const promptModelBadgeMeta =
        safeIdentifier === 'chatHistory'
          ? null
          : resolvePromptModelFilterBadgeMeta(
              normalizedPromptFilter,
              activeModelMeta,
              customFamilies,
            );
      const isPromptModelFilteredOut = Boolean(
        promptModelBadgeMeta && !promptModelBadgeMeta.isMatch,
      );
      const normalizedPromptObj =
        safeIdentifier !== p.identifier ||
        normPrompt.name !== p.name ||
        normPrompt.bb_icon !== (p.bb_icon || '')
          ? {
              ...p,
              identifier: safeIdentifier,
              name: normPrompt.name || p.defaultName || safeIdentifier,
              bb_icon: normPrompt.bb_icon,
              bb_model_filter: normalizedPromptFilter,
            }
          : {
              ...p,
              bb_model_filter: normalizedPromptFilter,
            };

      nodes.push({
        type: 'prompt',
        id: normalizedPromptObj.identifier,
        prompt: normalizedPromptObj,
        modelBadgeMeta: promptModelBadgeMeta,
        isModelFilteredOut: isPromptModelFilteredOut,
        tokens: estimatePromptTokens(normalizedPromptObj, tokenContext),
      });
      i += 1;
    }

    return nodes;
  }

  return parseRange(0, n, 0);
}

export function computeTotalEnabledTreeTokens(treeNodes = [], tokenContext = null) {
  let sum = 0;
  for (const node of treeNodes) {
    if (!node) continue;
    if (node.type === 'group') {
      if (node.enabled && !node.isModelFilteredOut) {
        sum += node.tokens || 0;
      }
    } else if (
      node.type === 'prompt' &&
      (node.prompt?.enabled || node.prompt?.identifier === 'chatHistory') &&
      !node.isModelFilteredOut
    ) {
      sum += node.tokens || 0;
    }
  }
  if (tokenContext?.extensionPromptContributions) {
    for (const item of buildExtensionInjectedPrompts(tokenContext)) {
      if (item.prompt.enabled) sum += item.tokens || 0;
    }
  } else if (tokenContext && Number(tokenContext.pluginExtraPromptTokens) > 0) {
    sum += Number(tokenContext.pluginExtraPromptTokens) || 0;
  } else if (tokenContext?.recapConfig) {
    const extEntries = buildExtensionInjectedPrompts(tokenContext);
    for (const item of extEntries) {
      if (item.prompt.enabled) sum += item.tokens || 0;
    }
  }
  return sum;
}

export function computeTotalPromptTokens(treeNodes, tokenContext, prefillEntry = null) {
  const prefillTokens = prefillEntry?.prompt.enabled && !prefillEntry.isModelFilteredOut
    ? prefillEntry.tokens || 0 : 0;
  return computeTotalEnabledTreeTokens(treeNodes, tokenContext) + prefillTokens;
}
export function flattenPromptTree(
  treeNodes = [],
  level = 1,
  parentGroupConfig = null,
  allocatedGroupNums = null,
) {
  const usedNums = allocatedGroupNums || new Set();
  if (!allocatedGroupNums) {
    const collectExistingNums = (list) => {
      for (const item of list) {
        if (item?.type === 'group') {
          const m = String(item.groupId || '').match(/^grp_(\d+)$/);
          if (m) usedNums.add(Number(m[1]));
          collectExistingNums(item.children || []);
        }
      }
    };
    collectExistingNums(treeNodes);
  }

  const nextGrpId = (rawGroupId) => {
    if (/^grp_[a-zA-Z0-9_-]+$/.test(String(rawGroupId || ''))) {
      return rawGroupId;
    }
    let num = 1;
    while (usedNums.has(num)) num += 1;
    usedNums.add(num);
    return `grp_${String(num).padStart(4, '0')}`;
  };

  const flat = [];

  for (const node of treeNodes) {
    if (!node) continue;

    if (node.type === 'group') {
      const cleanTag = sanitizeXmlTagName(node.xmlTag || node.groupName);
      const persistedGroupId = nextGrpId(node.groupId);
      const role = parentGroupConfig ? parentGroupConfig.role : node.role || 'system';
      const injection_position = parentGroupConfig
        ? parentGroupConfig.injection_position
        : Number(node.injection_position ?? 0);
      const injection_depth = parentGroupConfig
        ? parentGroupConfig.injection_depth
        : Number(node.injection_depth ?? 4);
      const injection_order = parentGroupConfig
        ? parentGroupConfig.injection_order
        : Number(node.injection_order ?? 100);

      const serializedGroupFilter = serializePromptModelFilterForStorage(node.bb_model_filter);

      const openPrompt = {
        ...node.openPrompt,
        name: formatOpenGroupMarkerName(persistedGroupId, cleanTag, level, node.groupName),
        role,
        content: buildOpenPromptContent(node.preamble, cleanTag),
        injection_position,
        injection_depth,
        injection_order,
        bb_icon: node.bb_icon || '',
        enabled: Boolean(node.enabled),
        marker: false,
        system_prompt: Boolean(node.openPrompt?.system_prompt ?? false),
      };
      if (serializedGroupFilter) {
        openPrompt.bb_model_filter = serializedGroupFilter;
      } else {
        delete openPrompt.bb_model_filter;
      }

      const closePrompt = {
        ...node.closePrompt,
        name: formatCloseGroupMarkerName(persistedGroupId, cleanTag, level),
        role,
        content: buildClosePromptContent(node.postamble, cleanTag),
        injection_position,
        injection_depth,
        injection_order,
        enabled: Boolean(node.enabled),
        marker: false,
        system_prompt: Boolean(node.closePrompt?.system_prompt ?? false),
      };
      if (serializedGroupFilter) {
        closePrompt.bb_model_filter = serializedGroupFilter;
      } else {
        delete closePrompt.bb_model_filter;
      }

      flat.push(openPrompt);
      const childFlat = flattenPromptTree(
        node.children || [],
        Math.min(2, level + 1),
        {
          role,
          injection_position,
          injection_depth,
          injection_order,
        },
        usedNums,
      );
      flat.push(...childFlat);
      flat.push(closePrompt);
    } else if (node.type === 'prompt' && node.prompt) {
      const p = { ...node.prompt };
      if (parentGroupConfig && p.identifier !== 'chatHistory') {
        p.role = parentGroupConfig.role;
        p.injection_position = parentGroupConfig.injection_position;
        p.injection_depth = parentGroupConfig.injection_depth;
        p.injection_order = parentGroupConfig.injection_order;
      }
      if (p.identifier === 'chatHistory') {
        p.enabled = true;
      }
      const norm = normalizePromptNameAndEmoji(p.name, p.bb_icon);
      p.name = norm.name || p.defaultName || p.identifier;
      p.bb_icon = norm.bb_icon;
      flat.push(p);
    }
  }

  return flat;
}

export function generateUuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `pm_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export function createNewPromptEntry(overrides = {}) {
  const safeOverrides = overrides && typeof overrides === 'object' ? overrides : {};
  const resolvedId =
    typeof safeOverrides.identifier === 'string' && safeOverrides.identifier.trim()
      ? safeOverrides.identifier.trim()
      : generateUuid();
  return {
    name: 'New Prompt',
    defaultName: null,
    role: 'system',
    content: '',
    marker: false,
    system_prompt: false,
    injection_position: 0,
    injection_depth: 4,
    injection_order: 100,
    forbid_overrides: false,
    injection_trigger: [],
    bb_icon: '',
    enabled: true,
    ...safeOverrides,
    identifier: resolvedId,
  };
}

export function createNewXmlGroupPair(existingPrompts = [], xmlTagRaw = 'prompt_group') {
  const usedNums = new Set();
  for (const p of existingPrompts) {
    const open = parseOpenGroupPrompt(p);
    if (open) {
      const numMatch = open.groupId.match(/^grp_(\d+)$/);
      if (numMatch) usedNums.add(Number(numMatch[1]));
    }
  }
  let nextNum = 1;
  while (usedNums.has(nextNum)) nextNum += 1;
  const groupId = `grp_${String(nextNum).padStart(4, '0')}`;
  const xmlTag = sanitizeXmlTagName(xmlTagRaw);

  const openPrompt = createNewPromptEntry({
    identifier: generateUuid(),
    name: formatOpenGroupMarkerName(groupId, xmlTag, 1, xmlTag),
    content: buildOpenPromptContent('', xmlTag),
    role: 'system',
    enabled: true,
  });

  const closePrompt = createNewPromptEntry({
    identifier: generateUuid(),
    name: formatCloseGroupMarkerName(groupId, xmlTag, 1),
    content: buildClosePromptContent('', xmlTag),
    role: 'system',
    enabled: true,
  });

  return { groupId, xmlTag, openPrompt, closePrompt };
}

export function buildAssistantPrefillPrompt(oaiData = {}, tokenContext = null) {
  const content = String(oaiData?.claude_assistant_prefill ?? '');
  const enabled =
    typeof oaiData?.assistant_prefill_enabled === 'boolean'
      ? oaiData.assistant_prefill_enabled
      : Boolean(content.trim());
  const normalizedFilter = normalizePromptModelFilter(oaiData?.assistant_prefill_model_filter);
  const activeModelMeta =
    tokenContext?.activeModelMeta || tokenContext?.promptCacheInfo?.activeModelMeta || null;
  const customFamilies = Array.isArray(activeModelMeta?.customFamilies)
    ? activeModelMeta.customFamilies
    : [];
  const modelBadgeMeta = resolvePromptModelFilterBadgeMeta(
    normalizedFilter,
    activeModelMeta,
    customFamilies,
  );
  const isModelFilteredOut = Boolean(modelBadgeMeta && !modelBadgeMeta.isMatch);
  const prompt = {
    identifier: ASSISTANT_PREFILL_PROMPT_ID,
    name: 'Assistant Prefill',
    role: 'assistant',
    content,
    enabled,
    marker: false,
    system_prompt: true,
    isAssistantPrefill: true,
    injection_position: 0,
    injection_depth: 0,
    injection_order: 9999,
    forbid_overrides: false,
    injection_trigger: [],
    bb_icon: '',
    bb_model_filter: normalizedFilter,
  };
  return {
    prompt,
    modelBadgeMeta,
    isModelFilteredOut,
    tokens: estimatePromptTokens(prompt, tokenContext),
  };
}

/**
 * Resolves active read-only extension prompt injections (e.g. Message Recap Opening Rules
 * and Closing Reminder) and host-prepared plugin contributions at their injection positions.
 */
export function buildExtensionInjectedPrompts(tokenContext = null) {
  const entries = (tokenContext?.extensionPromptContributions || []).map((item) => {
    const override = readExtensionPromptOverride(tokenContext?.extensionPromptData, item.source);
    const edited = applyExtensionPromptOverride(item, override);
    const metadata = tokenContext?.extensionPromptMetadata?.[item.pluginId] || {};
    const name = metadata.name || item.pluginId;
    const icon = metadata.icon || 'puzzle';
    const isDepth = edited.position === 'depth';
    return { id: item.source, extensionId: item.pluginId, extensionName: name, extensionIcon: icon,
      slotAnchor: edited.position === 'before-history' ? 'before_chat_history' : 'after_chat_history',
      placementSummary: isDepth ? `In-chat History at @Depth ${edited.depth}` : edited.position,
      purposeText: 'Prompt contributed by an extension. Edits override its generated text for this preset.',
      configPath: 'Click row to view or edit; use the switch to enable or disable injection.',
      tokens: estimateTextTokens(edited.content, tokenContext),
      prompt: { identifier: item.source, name: typeof override.name === 'string' ? override.name : `${name}: ${item.id}`,
        content: edited.content, defaultContent: item.content, role: edited.role,
        enabled: typeof override.enabled === 'boolean' ? override.enabled : !item.disabled, isExtensionInject: true,
        extensionId: item.pluginId, extensionName: name, extensionIcon: icon,
        extensionVariant: edited.position === 'before-history' ? 'opening' : 'closing',
        extensionPosition: edited.position, injection_position: isDepth ? 1 : 0,
        injection_depth: edited.depth || 0, injection_order: 100 },
    };
  });
  const rawRecap = tokenContext?.recapConfig;
  if (rawRecap) {
    const recap = normalizeRecapConfig(rawRecap);
    if (recap.enabled) {
      if (String(recap.openingPrompt || '').trim()) {
        const isDepth = recap.openingPosition === 'depth';
        const role = recap.openingRole || 'system';
        const depth = isDepth ? recap.openingDepth : null;
        const promptObj = {
          identifier: MESSAGE_RECAP_OPENING_PROMPT_ID,
          name: 'Recap: Opening Rules',
          role,
          content: recap.openingPrompt,
          defaultContent: DEFAULT_OPENING_PROMPT,
          enabled: recap.openingEnabled,
          marker: false,
          system_prompt: false,
          isExtensionInject: true,
          extensionId: 'recap',
          extensionVariant: 'opening',
          extensionName: 'Message Recap',
          extensionIcon: 'scissors',
          injection_position: isDepth ? 1 : 0,
          injection_depth: isDepth ? depth : 0,
          injection_order: 100,
        };
        entries.push({
          id: MESSAGE_RECAP_OPENING_PROMPT_ID,
          extensionId: 'recap',
          extensionName: 'Message Recap',
          extensionIcon: 'scissors',
          slotAnchor: 'before_chat_history',
          placementMode: isDepth ? 'depth' : 'before_history',
          placementSummary: isDepth
            ? `In-chat History at @Depth ${depth}`
            : 'Start of Chat (before Chat History)',
          purposeText:
            'Instructs the model to format every reply into <story> and concise English <recap> blocks so older <story> blocks can be compressed.',
          configPath: 'Click row to edit here, or manage in Plugins → Message Recap',
          prompt: promptObj,
          tokens: estimateTextTokens(recap.openingPrompt, tokenContext),
        });
      }

      if (String(recap.closingPrompt || '').trim()) {
        const isDepth = recap.closingPosition === 'depth';
        const role = recap.closingRole || 'system';
        const depth = isDepth ? recap.closingDepth : null;
        const promptObj = {
          identifier: MESSAGE_RECAP_CLOSING_PROMPT_ID,
          name: 'Recap: Closing Reminder',
          role,
          content: recap.closingPrompt,
          defaultContent: DEFAULT_CLOSING_PROMPT,
          enabled: recap.closingEnabled,
          marker: false,
          system_prompt: false,
          isExtensionInject: true,
          extensionId: 'recap',
          extensionVariant: 'closing',
          extensionName: 'Message Recap',
          extensionIcon: 'scissors',
          injection_position: isDepth ? 1 : 0,
          injection_depth: isDepth ? depth : 0,
          injection_order: 100,
        };
        entries.push({
          id: MESSAGE_RECAP_CLOSING_PROMPT_ID,
          extensionId: 'recap',
          extensionName: 'Message Recap',
          extensionIcon: 'scissors',
          slotAnchor: isDepth ? 'after_chat_history' : 'after_all',
          placementMode: isDepth ? 'depth' : 'after_all',
          placementSummary: isDepth
            ? `In-chat History at @Depth ${depth}`
            : 'Last Prompt (end of prompt order)',
          purposeText:
            'Final low-token reminder enforcing the dual <story> + past-tense English <recap> response structure.',
          configPath: 'Click row to edit here, or manage in Plugins → Message Recap',
          prompt: promptObj,
          tokens: estimateTextTokens(recap.closingPrompt, tokenContext),
        });
      }
    }
  }

  const rawAutoTitle = tokenContext?.autoTitleConfig;
  if (rawAutoTitle) {
    const autoTitle = normalizeAutoTitleConfig(rawAutoTitle);
    if (autoTitle.enabled) {
      if (String(autoTitle.instructionPrompt || '').trim()) {
        const pos = autoTitle.instructionPosition;
        const isDepth = pos === 'depth';
        const isAfterAll = pos === 'after_all';
        const role = autoTitle.instructionRole || 'system';
        const depth = isDepth ? autoTitle.instructionDepth : 0;
        const promptObj = {
          identifier: AUTO_TITLE_INSTRUCTION_PROMPT_ID,
          name: 'Chat Title: Rules',
          role,
          content: autoTitle.instructionPrompt,
          defaultContent: DEFAULT_AUTO_TITLE_INSTRUCTION_PROMPT,
          enabled: autoTitle.enabled,
          marker: false,
          system_prompt: false,
          isExtensionInject: true,
          extensionId: 'auto-title',
          extensionVariant: isAfterAll ? 'closing' : 'opening',
          extensionPosition: pos,
          extensionName: 'Chat Auto-Title',
          extensionIcon: 'edit',
          injection_position: isDepth ? 1 : 0,
          injection_depth: depth,
          injection_order: 100,
        };
        entries.push({
          id: AUTO_TITLE_INSTRUCTION_PROMPT_ID,
          extensionId: 'auto-title',
          extensionName: 'Chat Auto-Title',
          extensionIcon: 'edit',
          slotAnchor: isAfterAll
            ? 'after_all'
            : isDepth
              ? 'after_chat_history'
              : 'before_chat_history',
          placementMode: pos,
          placementSummary: isDepth
            ? `In-chat History at @Depth ${depth}`
            : isAfterAll
              ? 'Last Prompt (on rename turns)'
              : 'Start of Chat (alongside Recap)',
          purposeText:
            'Explains the hidden <chat_title>...</chat_title> format so chats, branches, and checkpoints can be titled with zero extra API calls.',
          configPath: 'Click row to edit here, or manage in Plugins → Chat Auto-Title',
          prompt: promptObj,
          tokens: estimateTextTokens(autoTitle.instructionPrompt, tokenContext),
        });
      }

      if (autoTitle.instructionPosition !== 'after_all' && String(autoTitle.nudgePrompt || '').trim()) {
        const isDepth = autoTitle.nudgePosition === 'depth';
        const role = autoTitle.nudgeRole || 'system';
        const depth = isDepth ? autoTitle.nudgeDepth : 0;
        const promptObj = {
          identifier: AUTO_TITLE_NUDGE_PROMPT_ID,
          name: 'Chat Title: Rename Nudge',
          role,
          content: autoTitle.nudgePrompt,
          defaultContent: DEFAULT_AUTO_TITLE_NUDGE_PROMPT,
          enabled: autoTitle.enabled,
          marker: false,
          system_prompt: false,
          isExtensionInject: true,
          extensionId: 'auto-title',
          extensionVariant: 'closing',
          extensionPosition: autoTitle.nudgePosition,
          extensionName: 'Chat Auto-Title',
          extensionIcon: 'edit',
          injection_position: isDepth ? 1 : 0,
          injection_depth: depth,
          injection_order: 100,
        };
        entries.push({
          id: AUTO_TITLE_NUDGE_PROMPT_ID,
          extensionId: 'auto-title',
          extensionName: 'Chat Auto-Title',
          extensionIcon: 'edit',
          slotAnchor: isDepth ? 'after_chat_history' : 'after_all',
          placementMode: isDepth ? 'depth' : 'after_all',
          placementSummary: isDepth
            ? `In-chat History at @Depth ${depth} (on rename turns)`
            : 'Last Prompt (only on rename turns)',
          purposeText:
            'Short trigger nudge injected only when a chat, branch, or checkpoint is due for initial or periodic naming.',
          configPath: 'Click row to edit here, or manage in Plugins → Chat Auto-Title',
          prompt: promptObj,
          tokens: estimateTextTokens(autoTitle.nudgePrompt, tokenContext),
        });
      }

      if (autoTitle.startSummaryEnabled && String(autoTitle.startSummaryPrompt || '').trim()) {
        const isDepth = autoTitle.nudgePosition === 'depth';
        const role = autoTitle.nudgeRole || 'system';
        const depth = isDepth ? autoTitle.nudgeDepth : 0;
        const promptObj = {
          identifier: AUTO_TITLE_START_SUMMARY_PROMPT_ID,
          name: 'Chat Title: Story Start Summary',
          role,
          content: autoTitle.startSummaryPrompt,
          defaultContent: DEFAULT_AUTO_START_SUMMARY_PROMPT,
          enabled: autoTitle.startSummaryEnabled,
          marker: false,
          system_prompt: false,
          isExtensionInject: true,
          extensionId: 'auto-title',
          extensionVariant: 'closing',
          extensionPosition: autoTitle.nudgePosition,
          extensionName: 'Chat Auto-Title',
          extensionIcon: 'edit',
          injection_position: isDepth ? 1 : 0,
          injection_depth: depth,
          injection_order: 101,
        };
        entries.push({
          id: AUTO_TITLE_START_SUMMARY_PROMPT_ID,
          extensionId: 'auto-title',
          extensionName: 'Chat Auto-Title',
          extensionIcon: 'edit',
          slotAnchor: isDepth ? 'after_chat_history' : 'after_all',
          placementMode: isDepth ? 'depth' : 'after_all',
          placementSummary: isDepth
            ? `In-chat History at @Depth ${depth} (on AI #${autoTitle.startSummaryAiMessageNumber})`
            : `Last Prompt (once on AI #${autoTitle.startSummaryAiMessageNumber})`,
          purposeText:
            'Generates a concise 1-2 sentence opening plot summary stored in the START block on the Chats page.',
          configPath: 'Click row to edit here, or manage in Plugins → Chat Auto-Title',
          prompt: promptObj,
          tokens: estimateTextTokens(autoTitle.startSummaryPrompt, tokenContext),
        });
      }
    }
  }

  const activeGroup = tokenContext?.activeGroup;
  if (activeGroup) {
    const groupSettings = normalizeGroupPromptSettings(activeGroup);
    const content = String(groupSettings.systemPrompt || '').trim();
    const promptObj = {
      identifier: GROUP_CHAT_SYSTEM_PROMPT_ID,
      name: 'Group Chat: Character Tag Rules',
      role: 'system',
      content: groupSettings.systemPrompt,
      defaultContent: DEFAULT_GROUP_SYSTEM_PROMPT,
      enabled: groupSettings.systemPromptEnabled,
      marker: false,
      system_prompt: false,
      isExtensionInject: true,
      extensionId: 'group-chat',
      extensionVariant: 'opening',
      extensionName: 'Group Chat',
      extensionIcon: 'users',
      injection_position: 0,
      injection_depth: 0,
      injection_order: 99,
    };
    entries.push({
      id: GROUP_CHAT_SYSTEM_PROMPT_ID,
      extensionId: 'group-chat',
      extensionName: 'Group Chat',
      extensionIcon: 'users',
      slotAnchor: 'before_chat_history',
      placementMode: 'before_history',
      placementSummary: 'Start of Chat (before Chat History)',
      purposeText:
        'Instructs the model to append <replied_chars>Name1, Name2</replied_chars> at the end of each reply (stripped from chat history) so portraits and speaker stacks update automatically.',
      configPath: 'Click row to edit here, or manage in the Group Chat panel',
      prompt: promptObj,
      tokens: estimateTextTokens(content, tokenContext),
    });
  }

  return entries;
}

/**
 * Converts an edited extension prompt draft from `PromptEditorSheet` into a
 * live extension config patch (e.g. for `messageRecap.handlePatchConfig`).
 * Returns `null` for standard preset prompts.
 */
export function buildExtensionPromptConfigPatch(updatedPrompt = null) {
  if (!updatedPrompt || typeof updatedPrompt !== 'object') return null;

  const id = updatedPrompt.identifier;
  if (updatedPrompt.extensionToggleOnly) {
    if (id === MESSAGE_RECAP_OPENING_PROMPT_ID) return { extensionId: 'recap', patch: { openingEnabled: updatedPrompt.enabled } };
    if (id === MESSAGE_RECAP_CLOSING_PROMPT_ID) return { extensionId: 'recap', patch: { closingEnabled: updatedPrompt.enabled } };
    if (id === AUTO_TITLE_INSTRUCTION_PROMPT_ID || id === AUTO_TITLE_NUDGE_PROMPT_ID) {
      return { extensionId: 'auto-title', patch: { enabled: updatedPrompt.enabled } };
    }
    if (id === AUTO_TITLE_START_SUMMARY_PROMPT_ID) {
      return { extensionId: 'auto-title', patch: { startSummaryEnabled: updatedPrompt.enabled } };
    }
    if (id === GROUP_CHAT_SYSTEM_PROMPT_ID) {
      return { extensionId: 'group-chat', patch: { systemPromptEnabled: updatedPrompt.enabled } };
    }
  }
  if (id === GROUP_CHAT_SYSTEM_PROMPT_ID) {
    return {
      extensionId: 'group-chat',
      patch: {
        systemPrompt: String(updatedPrompt.content ?? ''),
        ...(typeof updatedPrompt.enabled === 'boolean'
          ? { systemPromptEnabled: updatedPrompt.enabled }
          : {}),
      },
    };
  }
  if (id === MESSAGE_RECAP_OPENING_PROMPT_ID) {
    const isDepth = Number(updatedPrompt.injection_position) === 1;
    const rawDepth = Number(updatedPrompt.injection_depth);
    const clampedDepth = Number.isFinite(rawDepth)
      ? Math.max(0, Math.min(200, Math.round(rawDepth)))
      : 4;
    return {
      extensionId: 'recap',
      patch: {
        openingRole: updatedPrompt.role === 'user' ? 'user' : 'system',
        openingPosition: isDepth ? 'depth' : 'before_history',
        ...(isDepth ? { openingDepth: clampedDepth } : {}),
        openingPrompt: String(updatedPrompt.content ?? ''),
        ...(typeof updatedPrompt.enabled === 'boolean' ? { openingEnabled: updatedPrompt.enabled } : {}),
      },
    };
  }

  if (id === MESSAGE_RECAP_CLOSING_PROMPT_ID) {
    const isDepth = Number(updatedPrompt.injection_position) === 1;
    const rawDepth = Number(updatedPrompt.injection_depth);
    const clampedDepth = Number.isFinite(rawDepth)
      ? Math.max(0, Math.min(200, Math.round(rawDepth)))
      : 0;
    return {
      extensionId: 'recap',
      patch: {
        closingRole: updatedPrompt.role === 'user' ? 'user' : 'system',
        closingPosition: isDepth ? 'depth' : 'after_all',
        ...(isDepth ? { closingDepth: clampedDepth } : {}),
        closingPrompt: String(updatedPrompt.content ?? ''),
        ...(typeof updatedPrompt.enabled === 'boolean' ? { closingEnabled: updatedPrompt.enabled } : {}),
      },
    };
  }

  if (id === AUTO_TITLE_INSTRUCTION_PROMPT_ID) {
    const isDepth = Number(updatedPrompt.injection_position) === 1;
    const nextPos = isDepth
      ? 'depth'
      : updatedPrompt.extensionPosition === 'after_all'
        ? 'after_all'
        : 'before_history';
    const rawDepth = Number(updatedPrompt.injection_depth);
    const clampedDepth = Number.isFinite(rawDepth)
      ? Math.max(0, Math.min(200, Math.round(rawDepth)))
      : 4;
    return {
      extensionId: 'auto-title',
      patch: {
        instructionRole: updatedPrompt.role === 'user' ? 'user' : 'system',
        instructionPosition: nextPos,
        ...(isDepth ? { instructionDepth: clampedDepth } : {}),
        instructionPrompt: String(updatedPrompt.content ?? ''),
        ...(typeof updatedPrompt.enabled === 'boolean' ? { enabled: updatedPrompt.enabled } : {}),
      },
    };
  }

  if (id === AUTO_TITLE_NUDGE_PROMPT_ID) {
    const isDepth = Number(updatedPrompt.injection_position) === 1;
    const rawDepth = Number(updatedPrompt.injection_depth);
    const clampedDepth = Number.isFinite(rawDepth)
      ? Math.max(0, Math.min(200, Math.round(rawDepth)))
      : 0;
    return {
      extensionId: 'auto-title',
      patch: {
        nudgeRole: updatedPrompt.role === 'user' ? 'user' : 'system',
        nudgePosition: isDepth ? 'depth' : 'after_all',
        ...(isDepth ? { nudgeDepth: clampedDepth } : {}),
        nudgePrompt: String(updatedPrompt.content ?? ''),
        ...(typeof updatedPrompt.enabled === 'boolean' ? { enabled: updatedPrompt.enabled } : {}),
      },
    };
  }

  if (id === AUTO_TITLE_START_SUMMARY_PROMPT_ID) {
    const isDepth = Number(updatedPrompt.injection_position) === 1;
    const rawDepth = Number(updatedPrompt.injection_depth);
    const clampedDepth = Number.isFinite(rawDepth)
      ? Math.max(0, Math.min(200, Math.round(rawDepth)))
      : 0;
    return {
      extensionId: 'auto-title',
      patch: {
        nudgeRole: updatedPrompt.role === 'user' ? 'user' : 'system',
        nudgePosition: isDepth ? 'depth' : 'after_all',
        ...(isDepth ? { nudgeDepth: clampedDepth } : {}),
        startSummaryPrompt: String(updatedPrompt.content ?? ''),
        ...(typeof updatedPrompt.enabled === 'boolean'
          ? { startSummaryEnabled: updatedPrompt.enabled }
          : {}),
      },
    };
  }

  return null;
}

/**
 * Resolves a lightweight selection descriptor (`{ mode: 'prompt' | 'group', id }`)
 * against the live `orderedPrompts` array, returning `{ mode, id, target, isInherited }`
 * or `null` if the prompt/group no longer exists in the active order.
 */
export function resolvePromptEditorTarget(
  orderedPrompts = [],
  selection = null,
  tokenContext = null,
  oaiData = null,
) {
  if (!selection || !selection.id) return null;
  if (selection.mode === 'prompt' && selection.id === USER_MESSAGE_PROMPT_ID) {
    return {
      mode: 'prompt',
      id: USER_MESSAGE_PROMPT_ID,
      target: buildUserMessagePrompt(oaiData || {}),
      isInherited: false,
    };
  }
  if (selection.mode === 'prompt' && selection.id === ASSISTANT_PREFILL_PROMPT_ID) {
    return {
      mode: 'prompt',
      id: ASSISTANT_PREFILL_PROMPT_ID,
      target: buildAssistantPrefillPrompt(oaiData || {}, tokenContext).prompt,
      isInherited: false,
    };
  }
  if (selection.mode === 'prompt') {
    const extEntries = buildExtensionInjectedPrompts(tokenContext);
    const matchedExt = extEntries.find((entry) => entry.id === selection.id);
    if (matchedExt) {
      return {
        mode: 'prompt',
        id: matchedExt.id,
        target: matchedExt.prompt,
        isInherited: false,
      };
    }
  }
  const tree = buildPromptTree(orderedPrompts, tokenContext);

  const searchNodes = (nodes, scopeId) => {
    for (const node of nodes) {
      if (selection.mode === 'group' && node.type === 'group') {
        if (node.groupId === selection.id) {
          return {
            mode: 'group',
            id: node.groupId,
            target: node,
            isInherited: node.level >= 2,
          };
        }
      } else if (selection.mode === 'prompt' && node.type === 'prompt') {
        if (node.prompt?.identifier === selection.id) {
          return {
            mode: 'prompt',
            id: node.prompt.identifier,
            target: node.prompt,
            isInherited: scopeId !== 'root',
          };
        }
      }

      if (node.type === 'group' && Array.isArray(node.children) && node.children.length > 0) {
        const nested = searchNodes(node.children, node.groupId);
        if (nested) return nested;
      }
    }
    return null;
  };

  return searchNodes(tree, 'root');
}

export function applyEditedPromptToOrdered(orderedPrompts = [], updatedPrompt = null) {
  if (!updatedPrompt || !updatedPrompt.identifier) return orderedPrompts;
  return orderedPrompts.map((p, idx) => {
    const pId = resolvePromptItemId(p, idx);
    if (pId !== updatedPrompt.identifier) return p;
    const next = { ...p, ...updatedPrompt, identifier: pId };
    const serializedFilter = serializePromptModelFilterForStorage(updatedPrompt.bb_model_filter);
    if (serializedFilter) {
      next.bb_model_filter = serializedFilter;
    } else {
      delete next.bb_model_filter;
    }
    return next;
  });
}

export function applyEditedGroupToOrdered(
  orderedPrompts = [],
  updatedGroup = null,
  tokenContext = null,
) {
  if (!updatedGroup || !updatedGroup.groupId) return orderedPrompts;
  const tree = buildPromptTree(orderedPrompts, tokenContext);
  const updateInTree = (nodes) =>
    nodes.map((n) => {
      if (n.type !== 'group') return n;
      if (n.groupId === updatedGroup.groupId) {
        const cleanTag = sanitizeXmlTagName(
          updatedGroup.xmlTag || updatedGroup.groupName,
        );
        return {
          ...n,
          groupName: cleanTag,
          xmlTag: cleanTag,
          role: updatedGroup.role,
          injection_position: updatedGroup.injection_position,
          injection_depth: updatedGroup.injection_depth,
          injection_order: updatedGroup.injection_order,
          preamble: updatedGroup.preamble,
          postamble: updatedGroup.postamble,
          bb_icon: updatedGroup.bb_icon,
          bb_model_filter: normalizePromptModelFilter(updatedGroup.bb_model_filter),
        };
      }
      return { ...n, children: updateInTree(n.children || []) };
    });
  return flattenPromptTree(updateInTree(tree), 1, null);
}

/**
 * Resolves the contextual M3 Prompt Cache chip & rich tooltip state for PromptManager.
 * Returns a status object ONLY when prompt caching is actively working (`cachedTokens > 0`
 * or `cacheWriteTokens > 0`); returns `null` when 0 tokens are cached, idle, or disabled.
 */
export function resolvePromptCacheStatus(cacheInfo = null) {
  if (!cacheInfo || typeof cacheInfo !== 'object') return null;

  const cfg = cacheInfo.config || {};
  const modelMeta = cacheInfo.activeModelMeta || {};
  const replyMeta = cacheInfo.latestReplyMeta || null;
  const tu =
    replyMeta?.tokenUsage && typeof replyMeta.tokenUsage === 'object'
      ? replyMeta.tokenUsage
      : null;

  if (!tu) return null;

  const promptTokens = Math.max(0, Number(tu.promptTokens) || 0);
  const cachedTokens = Math.max(0, Number(tu.cachedTokens) || 0);
  const cacheWriteTokens = Math.max(0, Number(tu.cacheWriteTokens) || 0);

  if (cachedTokens <= 0 && cacheWriteTokens <= 0) {
    return null;
  }

  const uncachedTokens = Math.max(0, promptTokens - cachedTokens - cacheWriteTokens);
  const hitPct =
    promptTokens > 0 && cachedTokens > 0
      ? Math.min(100, Math.max(1, Math.round((cachedTokens / promptTokens) * 100)))
      : 0;

  const protocol = String(modelMeta.protocol || 'openai').toLowerCase();
  const modelIdLower = String(modelMeta.modelId || '').toLowerCase();
  const routeLower = String(modelMeta.routeId || '').toLowerCase();
  const connType = String(modelMeta.connectionType || '').toLowerCase();

  const isClaude =
    protocol === 'anthropic' ||
    modelIdLower.includes('claude') ||
    routeLower.includes('anthropic') ||
    routeLower.includes('claude');
  const isProxy =
    connType === 'custom_endpoint' ||
    connType === 'oai_proxy' ||
    connType === 'rp_proxy' ||
    connType === 'custom';
  const explicitBreakpointsActive =
    isClaude &&
    Boolean(cfg.enabled) &&
    Boolean(cfg.cacheSystemPrompt || cfg.cacheHistoryAtDepth) &&
    (protocol === 'anthropic' ||
      routeLower.includes('openrouter') ||
      (isProxy && cfg.enableOnProxies !== false));

  const bpParts = [];
  if (cfg.cacheSystemPrompt) bpParts.push('System');
  if (cfg.cacheHistoryAtDepth) {
    bpParts.push(`History @D${Math.max(1, Math.min(12, Number(cfg.historyDepth) || 2))}`);
  }
  const modeSummary =
    isClaude && explicitBreakpointsActive
      ? `Ephemeral (${bpParts.join(' + ')} • ${cfg.ttl === '1h' ? '1h TTL' : '5m TTL'})`
      : 'Automatic provider prefix cache';
  const sourceModel = replyMeta?.model || modelMeta.modelName || modelMeta.modelId || '';

  if (cachedTokens > 0) {
    return {
      state: 'hit',
      tone: 'hit',
      label:
        hitPct > 0
          ? `${formatCompactTokens(cachedTokens)} (${hitPct}%)`
          : formatCompactTokens(cachedTokens),
      headline: `Prompt Cache • Hit${hitPct > 0 ? ` (${hitPct}%)` : ''}`,
      statusText: 'Active — reading cached context prefix',
      promptTokens,
      cachedTokens,
      cacheWriteTokens,
      uncachedTokens,
      hitPct,
      modeSummary,
      sourceModel,
    };
  }

  return {
    state: 'write',
    tone: 'write',
    label: `Write ${formatCompactTokens(cacheWriteTokens)}`,
    headline: 'Prompt Cache • Warmed',
    statusText: 'Prefix written to cache — next turn will hit',
    promptTokens,
    cachedTokens: 0,
    cacheWriteTokens,
    uncachedTokens,
    hitPct: 0,
    modeSummary,
    sourceModel,
  };
}
