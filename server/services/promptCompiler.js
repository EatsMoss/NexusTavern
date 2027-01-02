import fs from 'node:fs';
import { resolveGlobalGenerationSettings } from './generationSettingsStore.js';
import { buildLoreRetrievalDiagnostics } from '../../src/core/lore/retrievalDiagnostics.js';
import { resolveWebSearchMode } from '../../src/core/tools/webMode.js';
import { canonicalPromptContribution } from '../../src/core/plugins/contributionContracts.js';
import { applyApplicationToolInstructions, buildImageToolSystemInstruction } from '../../src/core/tools/instructions.js';
import { readUserMessageTemplate, wrapUserMessage } from '../../src/core/presets/userMessageTemplate.js';
import { readNewChatPrompt } from '../../src/core/presets/promptUtilities.js';
import { resolvePromptTokenBudget } from '../../src/core/presets/promptTokenBudget.js';
import { isComfyImageMessage, resolvePromptAttachments } from './promptAttachments.js';
import path from 'node:path';
import { getFullCharacterCard, readUserSettings } from './cardStore.js';
import { getGroupById } from './groupStore.js';
import {
  buildGroupCharacterCards,
  buildGroupSystemInstruction,
  normalizeGroupPromptSettings,
} from '../../src/core/groups/groupPromptModel.js';
import { stripGroupCharacterTags } from '../../src/core/groups/groupReplyParser.js';
import {
  hasLiquidSyntax,
  renderLiquidTemplateSafe,
} from '../../src/core/macros/liquidEngine.js';
import { matchesCharacterConnection } from './characterIdentity.js';
import {
  resolveChatFilePath,
  readParsedJsonlChat,
  mergeGroupPastChatMetadata,
  resolveChatPersonaState,
  resolveStAssetDiskPath,
} from './chatStore.js';
import {
  getPresetByName,
  getConnectionAndPresetSettings,
  ST_DEFAULT_SYSTEM_PROMPTS,
} from './presetStore.js';
import { getApiHubState } from './apiHubStore.js';
import { readSession } from './sessionStore.js';
import {
  estimateTokens,
  resolveMacros,
  stripReasoningFromHistoryText,
  parseMesExampleBlocks,
} from './macroResolver.js';
import { scanWorldInfoForPrompt } from './worldInfoScanner.js';
import { normalizeWorldScanSettings } from '../../src/core/worlds/worldInfoModel.js';
import { resolveActiveRegexScriptsServer } from './regexStore.js';
import { readMessageRecapConfig } from './recapStore.js';
import { readAutoTitleConfig } from './autoTitleStore.js';
import { readCustomizationConfig } from './customizationStore.js';
import {
  normalizeAutoTitleConfig,
  evaluateAutoChatTitlePlan,
} from '../../src/core/chats/chatAutoTitle.js';
import {
  applyRegexPipeline,
  REGEX_PLACEMENT,
} from '../../src/core/regex/regexEngine.js';
import {
  normalizeRecapConfig,
  buildRecapSyntheticRegexScript,
} from '../../src/core/recap/recapEngine.js';
import { applyTextFormattingRules } from '../../src/core/messages/messageDecorator.js';
import { buildMacroContext } from '../../src/core/macros/macroContext.js';
import { diffMacroVariables } from '../../src/core/macros/macroState.js';
import { buildMacroTemplateContext } from '../../src/core/macros/macroTemplates.js';
import {
  normalizePromptRole,
  resolveEffectiveOrderedPrompts,
  resolveEffectiveUseSysprompt,
} from '../../src/core/presets/promptCompilationRules.js';
import {
  evaluatePromptModelFilter,
  hasActivePromptModelFilter,
} from '../../src/core/presets/promptModelFilter.js';

/**
 * Resolves the active user persona for a given character & chat from `settings.json`.
 * Placement in the compiled prompt is controlled exclusively by Prompt Manager (`personaDescription`).
 */
function resolveActivePersonaContext(
  settings,
  card,
  chatHeader = {},
  chatMessages = [],
  personaAvatarOverride = '',
) {
  const pu = settings?.power_user || {};
  const personasMap = pu.personas || {};
  const descMap = pu.persona_descriptions || {};

  // Priority: 1. Persona locked in existing chat, 2. Explicit client-selected persona,
  // 3. Character-connected persona, 4. Active user_avatar in settings.json
  const chatPersona = resolveChatPersonaState(
    { header: chatHeader, messages: chatMessages },
    settings,
  );
  let avatarKey = chatPersona.chatPersonaAvatar || '';

  if (!avatarKey && personaAvatarOverride) {
    const cleanOverride = path.basename(String(personaAvatarOverride).trim());
    if (
      cleanOverride &&
      (Object.prototype.hasOwnProperty.call(personasMap, cleanOverride) ||
        Object.prototype.hasOwnProperty.call(descMap, cleanOverride))
    ) {
      avatarKey = cleanOverride;
    }
  }

  if (!avatarKey && card?.avatar) {
    for (const [pAvatar, meta] of Object.entries(descMap)) {
      const conns = Array.isArray(meta?.connections) ? meta.connections : [];
      const linked = conns.some(
        (connection) => matchesCharacterConnection(connection, card.avatar),
      );
      if (linked) {
        avatarKey = pAvatar;
        break;
      }
    }
  }

  if (!avatarKey) {
    avatarKey = settings?.user_avatar || Object.keys(personasMap)[0] || 'user-default.png';
  }
  avatarKey = path.basename(avatarKey);

  const meta = descMap[avatarKey] || {};
  const userName =
    personasMap[avatarKey] ||
    chatPersona.chatPersonaName ||
    avatarKey.replace(/\.(png|jpg|jpeg|webp)$/i, '') ||
    'User';

  return {
    avatar: avatarKey,
    userName: String(userName).trim() || 'User',
    description: String(meta.description || '').trim(),
    lorebook: String(meta.lorebook || '').trim(),
    role: normalizePromptRole(meta.role, 'system'),
  };
}

/**
 * Extracts normalized active message text from a SillyTavern `.jsonl` message entry.
 */
const MAX_PROMPT_TEXT_FILE_BYTES = 64 * 1024;
const MAX_VISION_MESSAGES = 4;
const VISION_MIME_BY_EXT = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
};

function readAttachmentTextForPrompt(att) {
  if (!att) return '';
  if (typeof att.textContent === 'string' && att.textContent.trim()) {
    return att.textContent.slice(0, MAX_PROMPT_TEXT_FILE_BYTES);
  }
  const diskPath = resolveStAssetDiskPath(att.stUrl || att.url || '');
  if (!diskPath || !fs.existsSync(diskPath)) return '';
  try {
    const st = fs.statSync(diskPath);
    const len = Math.min(st.size, MAX_PROMPT_TEXT_FILE_BYTES);
    if (len <= 0) return '';
    const fd = fs.openSync(diskPath, 'r');
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, 0);
    fs.closeSync(fd);
    const text = buf.toString('utf8');
    return st.size > MAX_PROMPT_TEXT_FILE_BYTES
      ? `${text}\n… [File truncated at 64 KB]`
      : text;
  } catch {
    return '';
  }
}

function loadVisionImagePayload(att) {
  if (!att) return null;
  const rawUrl = String(att.stUrl || att.url || '').trim();
  if (!rawUrl) return null;

  if (rawUrl.startsWith('data:')) {
    const m = rawUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/i);
    if (!m) return null;
    const mimeType = m[1].toLowerCase();
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(mimeType)) {
      return null;
    }
    return { mimeType, base64Data: m[2].replace(/\s+/g, '') };
  }

  const diskPath = resolveStAssetDiskPath(rawUrl);
  if (!diskPath || !fs.existsSync(diskPath)) return null;
  const ext = path.extname(diskPath).replace(/^\./, '').toLowerCase();
  const mimeType = VISION_MIME_BY_EXT[ext];
  if (!mimeType) return null;

  try {
    const stat = fs.statSync(diskPath);
    if (stat.size <= 0 || stat.size > 20 * 1024 * 1024) return null;
    const buf = fs.readFileSync(diskPath);
    return { mimeType, base64Data: buf.toString('base64') };
  } catch {
    return null;
  }
}

function extractJsonlMessageText(msg) {
  if (!msg || typeof msg !== 'object') return '';
  if (Array.isArray(msg.swipes) && typeof msg.swipe_id === 'number' && msg.swipes[msg.swipe_id] !== undefined) {
    return String(msg.swipes[msg.swipe_id] ?? '');
  }
  return String(msg.mes ?? msg.text ?? '');
}

function buildFallbackCard(cardOverride) {
  if (cardOverride && typeof cardOverride === 'object') return cardOverride;
  return {
    name: 'Character',
    avatar: '',
    description: '',
    personality: '',
    scenario: '',
    first_mes: '',
    mes_example: '',
    system_prompt: '',
    post_history_instructions: '',
    extensions: {},
  };
}

function squashConsecutiveSystemMessages(messages = []) {
  const out = [];
  for (const m of messages) {
    const prev = out[out.length - 1];
    const hasImages = Array.isArray(m.images) && m.images.length > 0;
    const prevHasImages = prev && Array.isArray(prev.images) && prev.images.length > 0;
    if (
      prev &&
      prev.role === 'system' &&
      m.role === 'system' &&
      prev.source !== 'dialogueExamples' &&
      m.source !== 'dialogueExamples' &&
      !hasImages &&
      !prevHasImages &&
      !prev.name &&
      !m.name
    ) {
      const mergedContent = `${prev.content}\n\n${m.content}`;
      out[out.length - 1] = {
        ...prev,
        content: mergedContent,
        label: `${prev.label} + ${m.label}`,
        tokens: estimateTokens(mergedContent),
      };
    } else {
      out.push(m);
    }
  }
  return out;
}

export function applyPromptPostProcessing(messages = [], mode = '') {
  const cleanMode = String(mode || '')
    .trim()
    .toLowerCase();
  if (!cleanMode || messages.length === 0) return messages;

  const baseMode = cleanMode.replace(/_tools$/, '');

  if (baseMode === 'single') {
    const joined = messages
      .map((m) => String(m.content || '').trim())
      .filter(Boolean)
      .join('\n\n');
    const mergedImages = messages.flatMap((m) => (Array.isArray(m.images) ? m.images : []));
    return [
      {
        role: 'user',
        content: joined || '[Start roleplay]',
        ...(mergedImages.length > 0 ? { images: mergedImages } : {}),
        label: 'Single Consolidated Prompt',
        source: 'postProcessingSingle',
        tokens: estimateTokens(joined) + mergedImages.length * 256,
      },
    ];
  }

  // Convert mid-prompt system messages (and non-leading dialogue boundary markers) to user
  // for semi / strict alternation while keeping ALL leading system instructions intact.
  let seenBoundary = false;
  let working = messages.map((m) => {
    const isDialogueBoundary =
      m.role !== 'system' || m.source === 'newChatPrompt' || m.source === 'dialogueExamples';
    if (baseMode === 'strict' || baseMode === 'semi') {
      if (isDialogueBoundary) {
        seenBoundary = true;
        if (m.role === 'system') {
          return { ...m, role: 'user' };
        }
      } else if (m.role === 'system' && seenBoundary) {
        return { ...m, role: 'user' };
      }
    }
    return { ...m };
  });

  // Merge consecutive identical roles (merge / semi / strict)
  const merged = [];
  for (const m of working) {
    const prev = merged[merged.length - 1];
    if (prev && prev.role === m.role && !prev.name && !m.name) {
      const nextText =
        prev.content && m.content
          ? `${prev.content}\n\n${m.content}`
          : prev.content || m.content;
      const nextImgs = [
        ...(Array.isArray(prev.images) ? prev.images : []),
        ...(Array.isArray(m.images) ? m.images : []),
      ];
      merged[merged.length - 1] = {
        ...prev,
        content: nextText,
        ...(nextImgs.length > 0 ? { images: nextImgs } : {}),
        tokens: estimateTokens(nextText) + nextImgs.length * 256,
      };
    } else {
      merged.push(m);
    }
  }

  if (baseMode === 'strict') {
    const firstNonSystemIdx = merged.findIndex((m) => m.role !== 'system');
    if (firstNonSystemIdx === -1) {
      const sys = merged[0];
      return sys ? [{ ...sys, role: 'user' }] : merged;
    }
    if (merged[firstNonSystemIdx].role === 'assistant') {
      merged.splice(firstNonSystemIdx, 0, {
        role: 'user',
        content: '[Start roleplay]',
        label: 'Strict Role Guard',
        source: 'postProcessingStrict',
        tokens: 4,
      });
    }
  }

  return merged;
}

function applyOverrideWithOriginal(presetPromptText, cardOverrideText, forbidOverrides = false) {
  const base = String(presetPromptText ?? '');
  const over = String(cardOverrideText ?? '').trim();
  if (forbidOverrides || !over) return base;
  if (over.includes('{{original}}')) {
    return over.replace(/\{\{original\}\}/gi, base);
  }
  return over;
}

/**
 * Compiles the complete 1-on-1 Chat Completion prompt array for LLM inference & Live Dry-Run inspection.
 */
export function compileChatPrompt(options = {}) {
  const {
  characterAvatar = '',
  isGroup = false,
  groupId = '',
  groupOverride = null,
  cardOverride = null,
  chatFileName = '',
  messagesOverride = null,
  presetOverride = null,
  recapOverride = null,
  autoTitleOverride = null,
  autoTitlePlan = null,
  personaAvatar = '',
  draftUserMessage = '',
  continueMode = false,
  generationType = '',
  historyEndExclusiveIndex = null,
  targetModel = null,
  applicationToolDefinitions = [],
  imagePromptInstruction = '',
  preparedPrompt = null,
  deferPluginPreparation = false,
  deferLorePreparation = false,
  precomputedLoreRetrieval = null,
  } = options;
  const t0 = performance.now();
  const settings = readUserSettings();
  const hubState = getApiHubState();
  const activeConnObj =
    (hubState.connections || []).find(
      (c) =>
        c.id ===
        (targetModel?.connectionId ||
          hubState.activeConnectionId ||
          hubState.activeProviderId),
    ) || null;
  const resolvedRawModelId = targetModel?.modelId || hubState.activeModelId || '';
  const activeModelObj =
    (activeConnObj?.models || []).find((m) => m.id === resolvedRawModelId) || null;
  const activeModelContext = {
    modelId:
      targetModel?.upstreamModelId ||
      activeModelObj?.upstreamModelId ||
      resolvedRawModelId ||
      '',
    rawModelId: resolvedRawModelId,
    upstreamModelId:
      targetModel?.upstreamModelId ||
      activeModelObj?.upstreamModelId ||
      resolvedRawModelId ||
      '',
    modelName:
      targetModel?.modelName || activeModelObj?.name || hubState.activeModelName || '',
    family: activeModelObj?.family || '',
    routeId: targetModel?.routeId || activeModelObj?.routeId || activeConnObj?.activeRouteId || '',
    protocol: targetModel?.protocol || activeModelObj?.protocol || 'openai',
    customFamilies: Array.isArray(hubState.customFamilies) ? hubState.customFamilies : [],
  };
  const presetSettings = getConnectionAndPresetSettings();
  const recapConfig = recapOverride
    ? normalizeRecapConfig(recapOverride)
    : readMessageRecapConfig();
  const autoTitleConfig = autoTitleOverride
    ? normalizeAutoTitleConfig(autoTitleOverride)
    : readAutoTitleConfig();

  const customizationCfg = readCustomizationConfig();
  const aiCfg = customizationCfg.chatAndAi;

  // 1. Load character card or Group Chat roster
  const resolvedGroupId = isGroup ? String(groupId || characterAvatar || '').trim() : String(groupId || '').trim();
  const isGroupChat = Boolean(isGroup || resolvedGroupId);
  const groupRecord = isGroupChat
    ? (groupOverride || (resolvedGroupId ? getGroupById(resolvedGroupId) : null))
    : null;
  const groupSettings = isGroupChat ? normalizeGroupPromptSettings(groupRecord || {}) : null;

  let groupCardsResult = null;
  let groupExtraCards = [];
  let card;
  if (isGroupChat && groupRecord) {
    const scenarioCardObj = groupSettings.scenarioCard
      ? getFullCharacterCard(groupSettings.scenarioCard)
      : null;
    const memberCards = (Array.isArray(groupRecord.members) ? groupRecord.members : [])
      .map((avatar) => getFullCharacterCard(avatar))
      .filter(Boolean);
    groupCardsResult = buildGroupCharacterCards(memberCards, {
      scenarioCard: scenarioCardObj,
      disabledMembers: groupRecord.disabledMembers || [],
      scenarioOverride: groupSettings.scenarioOverride,
      subprompts: aiCfg.groupChat?.subprompts ?? groupSettings.subprompts,
      excludeExamples: aiCfg.groupChat?.excludeExamples ?? groupSettings.excludeExamples,
      joinPrefix: groupSettings.joinPrefix,
      joinSuffix: groupSettings.joinSuffix,
      groupName: groupRecord.name || '',
      liquidTemplates: aiCfg.liquidTemplates || null,
    });
    groupExtraCards = [
      ...(scenarioCardObj ? [scenarioCardObj] : []),
      ...(groupCardsResult.activeMembers || []).map((m) => m.card).filter(Boolean),
    ];
    card = {
      ...buildFallbackCard(null),
      name: groupRecord.name || 'Group',
      nickname: groupRecord.name || 'Group',
      avatar: groupRecord.id,
      description: groupCardsResult.description,
      personality: groupCardsResult.personality,
      scenario: groupCardsResult.scenario,
      mes_example: groupCardsResult.examples,
    };
  } else {
    const diskCard = characterAvatar ? getFullCharacterCard(characterAvatar) : null;
    card = cardOverride
      ? { ...(diskCard || {}), ...cardOverride }
      : diskCard || buildFallbackCard(null);
  }

  // 2. Load full `.jsonl` chat from disk (bypassing client Tail-First window)
  let chatHeader = { chat_metadata: {} };
  let rawChatMessages = [];

  if ((characterAvatar || resolvedGroupId) && chatFileName) {
    const resolved = resolveChatFilePath(characterAvatar || resolvedGroupId, chatFileName, isGroupChat);
    const parsedChat = readParsedJsonlChat(resolved.filePath);
    if (parsedChat) {
      chatHeader = isGroupChat
        ? mergeGroupPastChatMetadata(parsedChat.header, resolvedGroupId, chatFileName)
        : parsedChat.header || { chat_metadata: {} };
      rawChatMessages = Array.isArray(parsedChat.messages) ? parsedChat.messages : [];
    }
  }

  if (rawChatMessages.length === 0 && Array.isArray(messagesOverride) && messagesOverride.length > 0) {
    rawChatMessages = messagesOverride.map((m) => ({
      ...m,
      swipe_id: m.swipe_id ?? m.swipeId ?? 0,
      name: m.name || m.sender,
      is_user: m.role === 'user' || Boolean(m.is_user ?? m.isUser),
      is_system: m.role === 'system' || Boolean(m.is_system),
      mes: m.text ?? m.mes ?? (Array.isArray(m.swipes) ? m.swipes[m.swipeId || 0] : '') ?? '',
    }));
  } else if (rawChatMessages.length === 0 && card.first_mes) {
    rawChatMessages = [
      {
        name: card.name || 'Character',
        is_user: false,
        mes: card.first_mes,
      },
    ];
  }

  if (
    historyEndExclusiveIndex !== null &&
    historyEndExclusiveIndex !== undefined &&
    Number.isInteger(Number(historyEndExclusiveIndex)) &&
    Number(historyEndExclusiveIndex) >= 0
  ) {
    rawChatMessages = rawChatMessages.slice(0, Number(historyEndExclusiveIndex));
  }

  // Append optional pending user message (for live preview or 4.4.3 generation)
  if (typeof draftUserMessage === 'string' && draftUserMessage.trim()) {
    rawChatMessages = [
      ...rawChatMessages,
      {
        name: chatHeader?.user_name || 'User',
        is_user: true,
        mes: draftUserMessage.trim(),
      },
    ];
  }

  // 3. Resolve active Persona & Preset
  const persona = resolveActivePersonaContext(
    settings,
    card,
    chatHeader,
    rawChatMessages,
    personaAvatar,
  );
  const charName = String(card.nickname || card.name || 'Character').trim();
  const userName = persona.userName;

  const activePresetName = presetSettings.activePresets?.openai || 'Default';
  const diskPreset = getPresetByName('openai', activePresetName);
  const sessionDraft =
    !presetOverride
      ? (() => {
          const draft = readSession()?.presetDraft;
          return draft &&
            draft.category === 'openai' &&
            draft.presetName === activePresetName
            ? draft
            : null;
        })()
      : null;
  const effectiveOverride = presetOverride || sessionDraft;
  const oaiData = {
    ...(diskPreset?.data || {}),
    ...(effectiveOverride?.data || {}),
    ...resolveGlobalGenerationSettings(settings, diskPreset),
  };
  const orderedPrompts = Array.isArray(effectiveOverride?.orderedPrompts)
    ? effectiveOverride.orderedPrompts
    : Array.isArray(diskPreset?.orderedPrompts) && diskPreset.orderedPrompts.length > 0
      ? diskPreset.orderedPrompts
      : ST_DEFAULT_SYSTEM_PROMPTS.map((p) => ({ ...p, enabled: true }));

  const { maxContext, maxTokens, tokenBudget } = resolvePromptTokenBudget(oaiData);

  // 4. Build Macro Context
  const initialMacroContext = buildMacroContext({
    card, messages: rawChatMessages, metadata: chatHeader?.chat_metadata || {}, settings,
    userName, modelId: activeModelContext.modelId,
    chatId: `${characterAvatar}/${chatFileName}`, input: draftUserMessage,
    generationType: generationType || (continueMode ? 'continue' : 'normal'),
    maxContextTokens: maxContext, maxResponseTokens: maxTokens,
  });
  const readTemplate = (category, fallback) => {
    const name = presetSettings.activePresets?.[category];
    return (name ? getPresetByName(category, name)?.data : null) || fallback || {};
  };
  Object.assign(initialMacroContext, buildMacroTemplateContext({
    instruct: readTemplate('instruct', settings.power_user?.instruct),
    context: readTemplate('context', settings.power_user?.context),
    sysprompt: readTemplate('sysprompt', settings.power_user?.sysprompt),
    reasoning: readTemplate('reasoning', settings.power_user?.reasoning),
  }));
  initialMacroContext.systemPrompt = card.system_prompt && aiCfg.preferCharacterPrompt
    ? card.system_prompt : orderedPrompts.find((prompt) => prompt.identifier === 'main')?.content || initialMacroContext.defaultSystemPrompt;
  const initialLocalVariables = new Map(initialMacroContext.variables);
  const initialGlobalVariables = new Map(initialMacroContext.globalVariables);

  const nonSystemMessages = rawChatMessages.filter((m) => m && (!m.is_system || isComfyImageMessage(m)));
  const assistantIndices = [];
  nonSystemMessages.forEach((m, idx) => {
    if (!m.is_user) assistantIndices.push(idx);
  });
  const cotActive = aiCfg.reasoningAutoParse !== false;
  const allowedReasoningIdxSet = new Set(
    cotActive && aiCfg.reasoningIncludeInPrompts && aiCfg.reasoningMaxAdditions > 0
      ? assistantIndices.slice(-aiCfg.reasoningMaxAdditions)
      : [],
  );

  const normalizedHistoryAll = nonSystemMessages
    .map((m, idx) => {
      const isUser = Boolean(m.is_user);
      const rawText = extractJsonlMessageText(m);
      let cleanText = !isUser && cotActive ? stripReasoningFromHistoryText(rawText) : rawText;
      if (!isUser) {
        cleanText = stripGroupCharacterTags(cleanText);
      }
      cleanText = applyTextFormattingRules(cleanText, {
        trimSpaces: aiCfg.trimSpaces,
        collapseNewlines: aiCfg.collapseNewlines,
        autoFixMarkdown: false,
        trimIncompleteSentences: false,
      });
      if (!isUser && allowedReasoningIdxSet.has(idx)) {
        const extraReasoning = String(m?.extra?.reasoning || m?.reasoning || '').trim();
        if (extraReasoning) {
          cleanText = `<think>\n${extraReasoning}\n</think>\n\n${cleanText}`.trim();
        }
      }

      const directAtts = resolvePromptAttachments(m);
      const imageAtts = [];
      const fileBlocks = [];

      for (const att of directAtts) {
        if (!att) continue;
        if (att.kind === 'image') {
          imageAtts.push(att);
        } else if (att.kind === 'text' || att.kind === 'code') {
          const txt = readAttachmentTextForPrompt(att);
          if (txt) {
            fileBlocks.push(`[Attached File: ${att.name}]\n\`\`\`\n${txt}\n\`\`\``);
          } else {
            fileBlocks.push(`[Attached File: ${att.name}]`);
          }
        } else {
          fileBlocks.push(`[Attached File: ${att.name}]`);
        }
      }

      if (fileBlocks.length > 0) {
        cleanText = cleanText.trim()
          ? `${cleanText.trim()}\n\n${fileBlocks.join('\n\n')}`
          : fileBlocks.join('\n\n');
      }

      return {
        index: idx,
        role: isUser ? 'user' : 'assistant',
        speakerName: String(m.name || (isUser ? userName : charName)),
        rawContent: cleanText,
        imageAtts,
      };
    })
    .filter((m) => m.rawContent.trim().length > 0 || m.imageAtts.length > 0);

  const lastMsg = normalizedHistoryAll[normalizedHistoryAll.length - 1]?.rawContent || '';
  const lastUserMsg =
    [...normalizedHistoryAll].reverse().find((m) => m.role === 'user')?.rawContent || '';
  const lastCharMsg =
    [...normalizedHistoryAll].reverse().find((m) => m.role === 'assistant')?.rawContent || '';

  const baseMacroCtx = {
    ...initialMacroContext,
    charName,
    userName,
    lastMessage: lastMsg,
    lastUserMessage: lastUserMsg,
    lastCharMessage: lastCharMsg,
    mesExamplesRaw: card.mes_example || '',
    charSystemPrompt: card.system_prompt || '',
    charPostHistory: card.post_history_instructions || '',
  };

  const resolvedCharDesc = resolveMacros(card.description || '', baseMacroCtx).trim();
  const resolvedCharPers = resolveMacros(card.personality || '', baseMacroCtx).trim();
  const resolvedCharScen = resolveMacros(card.scenario || '', baseMacroCtx).trim();
  const resolvedPersonaDesc = resolveMacros(persona.description || '', baseMacroCtx).trim();

  const macroCtx = {
    ...baseMacroCtx,
    charDescription: resolvedCharDesc,
    charPersonality: resolvedCharPers,
    charScenario: resolvedCharScen,
    personaDescription: resolvedPersonaDesc,
    newExampleChatPrompt: oaiData.new_example_chat_prompt ?? '[Example Chat]',
  };

  // 5. Scan World Info across active Lorebooks (Embedded / Character / Chat / Persona / Global)
  const effectiveGenerationType = generationType || (continueMode ? 'continue' : 'normal');
  const loreContext = {
    card,
    extraCards: isGroupChat ? groupExtraCards : [],
    extraWorldNames: isGroupChat && groupSettings?.lorebook ? [groupSettings.lorebook] : [],
    settings,
    chatMetadata: chatHeader?.chat_metadata || {},
    personaLorebook: persona.lorebook || '',
    messages: normalizedHistoryAll,
    wiFormat: String(oaiData.wi_format ?? '{0}'),
    macroCtx,
    generationType: effectiveGenerationType,
    maxContextTokens: tokenBudget,
  };
  const retrieval = deferLorePreparation ? normalizeWorldScanSettings(settings).retrieval : null;
  if (retrieval?.enabled && (retrieval.router.enabled && retrieval.routerWeight > 0
    || retrieval.embeddings.enabled && retrieval.embeddingWeight > 0)) {
    return { loreContext, finishLore: (result) => compileChatPrompt({ ...options,
      deferLorePreparation: false, precomputedLoreRetrieval: result }) };
  }
  const worldInfo = scanWorldInfoForPrompt({
    ...loreContext,
    includeContent: true,
    precomputedLoreRetrieval,
  });
  macroCtx.outlets = worldInfo.outlets || {};

  // Resolve shared Regex rules matching the current character (or group members) or preset.
  const activeRegexScripts = resolveActiveRegexScriptsServer({
    card,
    extraCardAvatars: isGroupChat
      ? groupExtraCards.map((c) => c?.avatar).filter(Boolean)
      : [],
    presetName: activePresetName,
    settings,
  });

  if (activeRegexScripts.length > 0) {
    const transformWiField = (fieldKey) => {
      if (worldInfo[fieldKey]) {
        worldInfo[fieldKey] = applyRegexPipeline(worldInfo[fieldKey], activeRegexScripts, {
          placement: REGEX_PLACEMENT.WORLD_INFO,
          isPrompt: true,
          charName,
          userName,
        }).trim();
      }
    };
    transformWiField('beforeText');
    transformWiField('afterText');
    transformWiField('anTopText');
    transformWiField('anBottomText');
    transformWiField('emTopText');
    transformWiField('emBottomText');
    for (const dEntry of worldInfo.depthEntries) {
      if (dEntry && dEntry.content) {
        dEntry.content = applyRegexPipeline(dEntry.content, activeRegexScripts, {
          placement: REGEX_PLACEMENT.WORLD_INFO,
          isPrompt: true,
          depth: dEntry.injection_depth,
          charName,
          userName,
        }).trim();
      }
    }
  }

  // 6. Collect @Depth injections
  const depthInjections = [...worldInfo.depthEntries];

  const cardDepthPrompt = card.extensions?.depth_prompt;
  if (cardDepthPrompt && String(cardDepthPrompt.prompt || '').trim()) {
    const dpText = resolveMacros(cardDepthPrompt.prompt, macroCtx).trim();
    if (dpText) {
      depthInjections.push({
        identifier: 'characterDepthPrompt',
        name: "Character's Note (@Depth)",
        role: ['system', 'user', 'assistant'].includes(cardDepthPrompt.role)
          ? cardDepthPrompt.role
          : 'system',
        content: dpText,
        injection_depth: Number(cardDepthPrompt.depth ?? 4),
        injection_order: 100,
        source: 'characterDepthPrompt',
      });
    }
  }

  // 7. Walk Prompt Manager `orderedPrompts` into pre-history, post-history & @Depth segments
  const effectiveOrderedPrompts = resolveEffectiveOrderedPrompts(orderedPrompts, {
    generationType: effectiveGenerationType,
    activeModelContext,
    customFamilies: activeModelContext.customFamilies,
  });

  const preHistoryMessages = [];
  const postHistoryMessages = [];
  let seenChatHistoryMarker = false;

  const pushEntry = (targetArr, msgObj) => {
    const content = String(msgObj.content ?? '');
    if (!content.trim()) return;
    targetArr.push({
      role: msgObj.role || 'system',
      ...(msgObj.name ? { name: msgObj.name } : {}),
      content,
      label: msgObj.label || msgObj.source || 'Prompt',
      source: msgObj.source || 'prompt',
      ...(msgObj.depth !== undefined ? { depth: msgObj.depth } : {}),
      tokens: estimateTokens(content),
    });
  };

  const pushRelativeOrDepth = (p, bucket, { role, content, label, source }) => {
    const rawStr = String(content ?? '');
    if (!rawStr.trim()) return;
    const resolvedRole = normalizePromptRole(role, 'system');
    if (Number(p.injection_position) === 1) {
      depthInjections.push({
        identifier: p.identifier,
        name: label || p.name || p.identifier,
        role: resolvedRole,
        content: rawStr,
        injection_depth: Number(p.injection_depth ?? 4),
        injection_order: Number(p.injection_order ?? 100),
        source: source || 'promptManagerDepth',
      });
      return;
    }
    pushEntry(bucket, {
      role: resolvedRole,
      content: rawStr,
      label: label || p.name || p.identifier,
      source: source || p.identifier,
    });
  };

  const liquidGlobalEnabled = Boolean(
    aiCfg.liquidTemplates?.enabled && aiCfg.liquidTemplates?.evaluateGlobalPrompts,
  );
  const globalLiquidCtx = liquidGlobalEnabled
    ? {
        user: userName,
        char: charName,
        group: groupRecord?.name || '',
        is_group: isGroupChat,
        persona: resolvedPersonaDesc,
        description: resolvedCharDesc,
        personality: resolvedCharPers,
        scenario: resolvedCharScen,
        members: groupCardsResult?.activeMemberNames || [charName],
        characters: (groupCardsResult?.activeMembers || [{ avatar: card.avatar, name: charName, card }]).map((m) => ({
          id: m.avatar || '',
          name: m.name || '',
          nickname: String(m.card?.nickname || ''),
          description: String(m.card?.description || ''),
          personality: String(m.card?.personality || ''),
          scenario: String(m.card?.scenario || ''),
          mes_example: String(m.card?.mes_example || ''),
        })),
        messages: normalizedHistoryAll.map((m) => ({
          role: m.role,
          sender: m.speakerName,
          content: m.rawContent,
          text: m.rawContent,
        })),
      }
    : null;

  const resolvePromptText = (rawText, ctx) => {
    let text = String(rawText ?? '');
    if (liquidGlobalEnabled && hasLiquidSyntax(text)) {
      const rendered = renderLiquidTemplateSafe(text, globalLiquidCtx);
      if (rendered.ok) text = rendered.output;
    }
    return resolveMacros(text, ctx);
  };

  for (const p of effectiveOrderedPrompts) {
    if (!p || !p.enabled) continue;
    const id = p.identifier;

    if (id === 'chatHistory') {
      seenChatHistoryMarker = true;
      continue;
    }

    const bucket = seenChatHistoryMarker ? postHistoryMessages : preHistoryMessages;
    const itemRole = normalizePromptRole(p.role, 'system');

    if (p.marker) {
      if (id === 'charDescription' && resolvedCharDesc) {
        pushRelativeOrDepth(p, bucket, {
          role: itemRole,
          content: resolvedCharDesc,
          label: `Char Description (${charName})`,
          source: 'charDescription',
        });
      } else if (id === 'charPersonality' && resolvedCharPers) {
        pushRelativeOrDepth(p, bucket, {
          role: itemRole,
          content: resolveMacros(String(oaiData.personality_format || '{{personality}}'), macroCtx),
          label: 'Char Personality',
          source: 'charPersonality',
        });
      } else if (id === 'scenario' && resolvedCharScen) {
        pushRelativeOrDepth(p, bucket, {
          role: itemRole,
          content: resolveMacros(String(oaiData.scenario_format || '{{scenario}}'), macroCtx),
          label: 'Scenario',
          source: 'scenario',
        });
      } else if (id === 'personaDescription' && resolvedPersonaDesc) {
        const personaMarkerRole = p.role ? itemRole : persona.role || 'system';
        pushRelativeOrDepth(p, bucket, {
          role: personaMarkerRole,
          content: resolvedPersonaDesc,
          label: `Persona (${userName})`,
          source: 'personaDescription',
        });
      } else if (id === 'worldInfoBefore' && worldInfo.beforeText) {
        pushRelativeOrDepth(p, bucket, {
          role: itemRole,
          content: worldInfo.beforeText,
          label: 'World Info (Before)',
          source: 'worldInfoBefore',
        });
      } else if (id === 'worldInfoAfter' && worldInfo.afterText) {
        pushRelativeOrDepth(p, bucket, {
          role: itemRole,
          content: worldInfo.afterText,
          label: 'World Info (After)',
          source: 'worldInfoAfter',
        });
      } else if (
        id === 'dialogueExamples' &&
        (worldInfo.emTopText ||
          (card.mes_example && aiCfg.exampleMessagesBehavior !== 'strip') ||
          worldInfo.emBottomText)
      ) {
        if (worldInfo.emTopText) {
          pushEntry(bucket, {
            role: itemRole,
            content: worldInfo.emTopText,
            label: 'World Info (Before Examples)',
            source: 'worldInfoBeforeExamples',
          });
        }
        if (card.mes_example && aiCfg.exampleMessagesBehavior !== 'strip') {
          if (isGroupChat) {
            const resolvedGroupExamples = resolveMacros(card.mes_example, macroCtx).trim();
            if (resolvedGroupExamples) {
              pushEntry(bucket, {
                role: itemRole,
                content: resolvedGroupExamples,
                label: 'Group Dialogue Examples',
                source: 'dialogueExamples',
              });
            }
          } else {
            for (const ex of parseMesExampleBlocks(card.mes_example, macroCtx)) {
              pushEntry(bucket, { ...ex, source: 'dialogueExamples' });
            }
          }
        }
        if (worldInfo.emBottomText) {
          pushEntry(bucket, {
            role: itemRole,
            content: worldInfo.emBottomText,
            label: 'World Info (After Examples)',
            source: 'worldInfoAfterExamples',
          });
        }
      }
      continue;
    }

    let rawPromptContent = p.content || '';
    if (id === 'main') {
      rawPromptContent = applyOverrideWithOriginal(
        rawPromptContent,
        card.system_prompt,
        p.forbid_overrides || !aiCfg.preferCharacterPrompt,
      );
    } else if (id === 'jailbreak') {
      rawPromptContent = applyOverrideWithOriginal(
        rawPromptContent,
        card.post_history_instructions,
        p.forbid_overrides || !aiCfg.preferCharacterJailbreak,
      );
    }

    pushRelativeOrDepth(p, bucket, {
      role: itemRole,
      content: resolvePromptText(rawPromptContent, { ...macroCtx, sourceId: `prompt:${id}`, original: p.content || '' }),
      label: p.name || id,
      source: Number(p.injection_position) === 1 ? 'promptManagerDepth' : id,
    });
  }

  // 7.4. Group Chat multi-speaker system instruction (no `respond as <char>` nudge needed)
  const groupSystemPromptEnabled = aiCfg.groupChat?.systemPromptEnabled ?? groupSettings?.systemPromptEnabled;
  if (isGroupChat && groupRecord && groupSystemPromptEnabled) {
    const rawGroupInstruction = buildGroupSystemInstruction({
      systemPrompt: groupSettings.systemPrompt,
      groupName: groupRecord.name,
      activeMemberNames: groupCardsResult?.activeMemberNames || [],
    });
    const resolvedGroupInstruction = resolveMacros(rawGroupInstruction, macroCtx).trim();
    if (resolvedGroupInstruction) {
      pushEntry(preHistoryMessages, {
        role: 'system',
        content: resolvedGroupInstruction,
        label: 'Group Chat: Multi-Speaker Rules',
        source: 'groupChatRules',
      });
    }
  }

  // 7.4. Author's Note + Before/After Author's Note World Info positions (ST `position 2 & 3`)
  const chatMeta = chatHeader?.chat_metadata || {};
  const rawAnPrompt = resolveMacros(String(chatMeta.note_prompt || ''), macroCtx).trim();
  const anInterval = Math.max(0, Number(chatMeta.note_interval ?? 1));
  const shouldIncludeAn =
    Boolean(rawAnPrompt) && anInterval > 0 && normalizedHistoryAll.length % anInterval === 0;
  const anCombinedParts = [
    worldInfo.anTopText || '',
    shouldIncludeAn ? rawAnPrompt : '',
    worldInfo.anBottomText || '',
  ].filter(Boolean);
  if (anCombinedParts.length > 0) {
    const anPos = Number(chatMeta.note_position ?? 1);
    const anDepth = Math.max(0, Number(chatMeta.note_depth ?? 4));
    const anRoleNum = Number(chatMeta.note_role ?? 0);
    const anRole = anRoleNum === 1 ? 'user' : anRoleNum === 2 ? 'assistant' : 'system';
    const anText = anCombinedParts.join('\n\n');
    if (anPos === 1) {
      depthInjections.push({
        identifier: 'authorsNoteDepth',
        name: "Author's Note & World Info",
        role: anRole,
        content: anText,
        injection_depth: anDepth,
        injection_order: 110,
        source: 'authorsNote',
      });
    } else if (anPos === 2) {
      pushEntry(preHistoryMessages, {
        role: anRole,
        content: anText,
        label: "Author's Note & World Info",
        source: 'authorsNote',
      });
    } else {
      pushEntry(postHistoryMessages, {
        role: anRole,
        content: anText,
        label: "Author's Note & World Info",
        source: 'authorsNote',
      });
    }
  }

  // 7.5. Inject native Message Recap prompts (Opening Rules & Closing Reminder)
  let recapOpeningBeforeHistory = null;
  if (recapConfig.enabled) {
    if (recapConfig.openingEnabled) {
      const openingText = resolveMacros(recapConfig.openingPrompt || '', macroCtx).trim();
      if (openingText) {
        if (recapConfig.openingPosition === 'depth') {
          depthInjections.push({
            identifier: 'messageRecapOpening',
            name: 'Message Recap (Opening Rules)',
            role: recapConfig.openingRole || 'system',
            content: openingText,
            injection_depth: Number(recapConfig.openingDepth ?? 4),
            injection_order: 90,
            source: 'messageRecapOpening',
          });
        } else {
          recapOpeningBeforeHistory = {
            role: recapConfig.openingRole || 'system',
            content: openingText,
            label: 'Message Recap (Opening Rules)',
            source: 'messageRecapOpening',
            tokens: estimateTokens(openingText),
          };
        }
      }
    }

    if (recapConfig.closingEnabled) {
      const closingText = resolveMacros(recapConfig.closingPrompt || '', macroCtx).trim();
      if (closingText) {
        if (recapConfig.closingPosition === 'depth') {
          depthInjections.push({
            identifier: 'messageRecapClosing',
            name: 'Message Recap (Closing Reminder)',
            role: recapConfig.closingRole || 'system',
            content: closingText,
            injection_depth: Number(recapConfig.closingDepth ?? 0),
            injection_order: 999,
            source: 'messageRecapClosing',
          });
        } else {
          pushEntry(postHistoryMessages, {
            role: recapConfig.closingRole || 'system',
            content: closingText,
            label: 'Message Recap (Closing Reminder)',
            source: 'messageRecapClosing',
          });
        }
      }
    }
  }

  // 7.6. Inject built-in Chat Auto-Title instruction & conditional rename nudge
  const resolvedAutoTitlePlan =
    autoTitlePlan ||
    evaluateAutoChatTitlePlan({
      persist: Boolean(chatFileName),
      mode: continueMode ? 'continue' : generationType === 'swipe' ? 'swipe' : 'reply',
      header: chatHeader,
      messages: rawChatMessages,
      charName,
      config: autoTitleConfig,
    });
  let autoTitleBeforeHistory = null;
  if (resolvedAutoTitlePlan?.enabled) {
    const atCfg = resolvedAutoTitlePlan.config || autoTitleConfig;
    if (!resolvedAutoTitlePlan.isManualLocked && resolvedAutoTitlePlan.shouldIncludeInstruction) {
      const instructionText = resolveMacros(atCfg.instructionPrompt || '', macroCtx).trim();
      if (instructionText) {
        if (atCfg.instructionPosition === 'depth') {
          depthInjections.push({
            identifier: 'autoTitleInstruction',
            name: 'Chat Auto-Title (Rules)',
            role: atCfg.instructionRole || 'system',
            content: instructionText,
            injection_depth: Number(atCfg.instructionDepth ?? 4),
            injection_order: 91,
            source: 'autoTitleInstruction',
          });
        } else if (atCfg.instructionPosition === 'after_all') {
          pushEntry(postHistoryMessages, {
            role: atCfg.instructionRole || 'system',
            content: instructionText,
            label: 'Chat Auto-Title (Rules)',
            source: 'autoTitleInstruction',
          });
        } else {
          autoTitleBeforeHistory = {
            role: atCfg.instructionRole || 'system',
            content: instructionText,
            label: 'Chat Auto-Title (Rules)',
            source: 'autoTitleInstruction',
            tokens: estimateTokens(instructionText),
          };
        }
      }
    }

    if (
      !resolvedAutoTitlePlan.isManualLocked &&
      resolvedAutoTitlePlan.shouldTriggerRename &&
      atCfg.instructionPosition !== 'after_all'
    ) {
      const nudgeText = resolveMacros(atCfg.nudgePrompt || '', macroCtx).trim();
      if (nudgeText) {
        if (atCfg.nudgePosition === 'depth') {
          depthInjections.push({
            identifier: 'autoTitleNudge',
            name: 'Chat Auto-Title (Rename Nudge)',
            role: atCfg.nudgeRole || 'system',
            content: nudgeText,
            injection_depth: Number(atCfg.nudgeDepth ?? 0),
            injection_order: 1000,
            source: 'autoTitleNudge',
          });
        } else {
          pushEntry(postHistoryMessages, {
            role: atCfg.nudgeRole || 'system',
            content: nudgeText,
            label: 'Chat Auto-Title (Rename Nudge)',
            source: 'autoTitleNudge',
          });
        }
      }
    }

    if (resolvedAutoTitlePlan.shouldTriggerStartSummary) {
      const summaryText = resolveMacros(atCfg.startSummaryPrompt || '', macroCtx).trim();
      if (summaryText) {
        if (atCfg.nudgePosition === 'depth') {
          depthInjections.push({
            identifier: 'autoTitleStartSummary',
            name: 'Chat Auto-Title (Start Summary)',
            role: atCfg.nudgeRole || 'system',
            content: summaryText,
            injection_depth: Number(atCfg.nudgeDepth ?? 0),
            injection_order: 1001,
            source: 'autoTitleStartSummary',
          });
        } else {
          pushEntry(postHistoryMessages, {
            role: atCfg.nudgeRole || 'system',
            content: summaryText,
            label: 'Chat Auto-Title (Start Summary)',
            source: 'autoTitleStartSummary',
          });
        }
      }
    }
  }

  const recapStripScript = buildRecapSyntheticRegexScript(recapConfig);
  const historyRegexScripts = recapStripScript
    ? [recapStripScript, ...activeRegexScripts]
    : activeRegexScripts;

  // Suspend only the host-owned finish function, never compiler's public synchronous contract.
  // Card/lore/macros/regex inputs are evaluated once, not independently before and after await.
  let finished = false;
  const finishCompilation = (preparedPrompt) => {
  if (finished) throw new Error('Prompt compilation already finished');
  finished = true;
  const pluginPromptContributions = (preparedPrompt?.contributions || []).filter((item) => !item.disabled).map((item) => {
    const { pluginId, id, priority, tokens: _tokens, source: _source, ...raw } = item;
    return canonicalPromptContribution(raw, pluginId, id, priority, estimateTokens);
  });
  // Prepared plugin text shares canonical buckets and history budget with built-ins.
  for (const item of pluginPromptContributions) {
    const block = { role: item.role, content: item.content, label: item.source, source: item.source, tokens: item.tokens };
    if (item.position === 'depth') {
      depthInjections.push({ ...block, name: item.source, injection_depth: item.depth, injection_order: -item.priority });
    } else if (item.position === 'before-history') preHistoryMessages.push(block);
    else postHistoryMessages.push(block);
  }
  // 8. Budget tokens & select tail of chatHistory, then splice @Depth injections
  const fixedTokens =
    (applicationToolDefinitions.some((definition) => definition.name === 'generate_image')
      ? estimateTokens(buildImageToolSystemInstruction(imagePromptInstruction)) : 0) +
    preHistoryMessages.reduce((s, m) => s + m.tokens, 0) +
    postHistoryMessages.reduce((s, m) => s + m.tokens, 0) +
    depthInjections.reduce((s, d) => s + estimateTokens(d.content), 0) +
    (recapOpeningBeforeHistory ? recapOpeningBeforeHistory.tokens : 0) +
    (autoTitleBeforeHistory ? autoTitleBeforeHistory.tokens : 0);

  const newChatBanner = resolveMacros(readNewChatPrompt(oaiData), macroCtx).trim();
  const newChatBannerTokens = newChatBanner ? estimateTokens(newChatBanner) : 0;

  let remainingHistoryBudget = Math.max(64, tokenBudget - fixedTokens - newChatBannerTokens);
  const namesBehavior =
    oaiData.names_behavior !== undefined && oaiData.names_behavior !== null
      ? Number(oaiData.names_behavior)
      : oaiData.names_in_completion
        ? 2
        : 0;
  const mediaInliningEnabled = Boolean(
    oaiData.media_inlining ?? oaiData.image_inlining ?? true,
  );
  const inlineImageQuality = ['low', 'high'].includes(
    String(oaiData.inline_image_quality || '').toLowerCase(),
  )
    ? String(oaiData.inline_image_quality).toLowerCase()
    : 'auto';

  const formatSpeakerMessage = (text, h) => {
    const speaker = String(h.speakerName || '').trim();
    const startsWithSpeaker =
      speaker && text.toLowerCase().startsWith(`${speaker.toLowerCase()}:`);
    let formattedContent = text;
    let messageApiName = '';

    if (namesBehavior === 2 && speaker && !startsWithSpeaker) {
      formattedContent = `${speaker}: ${text}`;
    } else if (namesBehavior === 1 && speaker) {
      if (/^[a-zA-Z0-9_-]{1,64}$/.test(speaker)) {
        messageApiName = speaker;
      } else if (!startsWithSpeaker) {
        formattedContent = `${speaker}: ${text}`;
      }
    } else if (namesBehavior === 0 && speaker && !startsWithSpeaker) {
      const expectedSpeaker = h.role === 'user' ? userName : charName;
      if (speaker.toLowerCase() !== String(expectedSpeaker || '').trim().toLowerCase()) {
        formattedContent = `${speaker}: ${text}`;
      }
    }

    return { formattedContent, messageApiName };
  };

  const selectedHistoryReversed = [];
  const userMessageTemplate = readUserMessageTemplate(oaiData);
  const lastUserHistoryIndex = normalizedHistoryAll.findLastIndex((message) => message.role === 'user');
  let visionMessagesIncluded = 0;
  let historyTokensSum = 0;
  let historyTokensRawSum = 0;
  let firstIncludedMessageId = -1;

  for (let i = normalizedHistoryAll.length - 1; i >= 0; i -= 1) {
    const h = normalizedHistoryAll[i];
    const msgDepth = normalizedHistoryAll.length - 1 - i;
    const rawResolvedMsg = resolveMacros(h.rawContent, { ...macroCtx, sourceId: `message:${h.index}` }).trim();
    let resolvedMsg = rawResolvedMsg;
    if (resolvedMsg && historyRegexScripts.length > 0) {
      resolvedMsg = applyRegexPipeline(resolvedMsg, historyRegexScripts, {
        placement:
          h.role === 'user' ? REGEX_PLACEMENT.USER_INPUT : REGEX_PLACEMENT.AI_OUTPUT,
        isPrompt: true,
        depth: msgDepth,
        charName,
        userName,
      }).trim();
    }

    let resolvedImages = [];
    if (
      mediaInliningEnabled &&
      h.imageAtts.length > 0 &&
      visionMessagesIncluded < MAX_VISION_MESSAGES
    ) {
      resolvedImages = h.imageAtts
        .map(loadVisionImagePayload)
        .filter(Boolean)
        .map((img) => ({ ...img, detail: inlineImageQuality }));
      if (resolvedImages.length > 0) {
        visionMessagesIncluded += 1;
      }
    }

    const imageTokens = resolvedImages.length * 256;
    const rawEffectiveText = rawResolvedMsg || (resolvedImages.length > 0 ? '[Attached image]' : '');
    const rawMsgTok = rawEffectiveText
      ? estimateTokens(formatSpeakerMessage(rawEffectiveText, h).formattedContent) + imageTokens
      : 0;

    if (!resolvedMsg && resolvedImages.length === 0) {
      if (rawMsgTok > 0 && remainingHistoryBudget > 0) {
        historyTokensRawSum += rawMsgTok;
      }
      continue;
    }

    const effectiveText = resolvedMsg || '[Attached image]';
    const speakerMessage = formatSpeakerMessage(effectiveText, h);
    const messageApiName = speakerMessage.messageApiName;
    const formattedContent = i === lastUserHistoryIndex
      ? wrapUserMessage(speakerMessage.formattedContent, userMessageTemplate, (text) => resolveMacros(text, macroCtx))
      : speakerMessage.formattedContent;
    const msgTok = estimateTokens(formattedContent) + imageTokens;

    if (selectedHistoryReversed.length > 0 && msgTok > remainingHistoryBudget) {
      break;
    }
    remainingHistoryBudget -= msgTok;
    historyTokensSum += msgTok;
    firstIncludedMessageId = h.index;
    historyTokensRawSum += Math.max(msgTok, rawMsgTok);
    selectedHistoryReversed.push({
      role: h.role,
      ...(messageApiName ? { name: messageApiName } : {}),
      content: formattedContent,
      ...(resolvedImages.length > 0 ? { images: resolvedImages } : {}),
      label: `${h.speakerName} (#${h.index + 1})`,
      source: 'chatHistory',
      tokens: msgTok,
    });
  }

  const historySegment = selectedHistoryReversed.reverse();
  macroCtx.firstIncludedMessageId = seenChatHistoryMarker ? firstIncludedMessageId : -1;

  // Gradual push-out (`exampleMessagesBehavior === 'normal'`): once real chat history
  // overflows the budget, drop example dialogues so actual conversation wins tokens.
  const effectivePreHistory =
    aiCfg.exampleMessagesBehavior === 'normal' &&
    historySegment.length < normalizedHistoryAll.length
      ? preHistoryMessages.filter((m) => m.source !== 'dialogueExamples')
      : preHistoryMessages;

  // Sort @Depth injections: deepest first; same depth sorted by ascending order
  const sortedDepth = [...depthInjections].sort((a, b) => {
    const da = Number(a.injection_depth ?? 4);
    const db = Number(b.injection_depth ?? 4);
    if (db !== da) return db - da;
    return Number(a.injection_order ?? 100) - Number(b.injection_order ?? 100);
  });

  // Group by depth so insertions at depth D measure from the actual chat history tail
  const byDepth = new Map();
  for (const d of sortedDepth) {
    const depthVal = Math.max(0, Math.round(Number(d.injection_depth ?? 4)));
    if (!byDepth.has(depthVal)) byDepth.set(depthVal, []);
    byDepth.get(depthVal).push(d);
  }

  const baseChatCount = historySegment.length;
  // Insert from shallowest or deepest? Measure index from original history positions cleanly:
  const depthBucketsAsc = Array.from(byDepth.entries()).sort((a, b) => a[0] - b[0]);
  // Build final history with depth blocks placed before the D-th message from the end
  const historyWithDepth = [];
  const pushDepthGroup = (depthVal) => {
    const group = byDepth.get(depthVal);
    if (!group) return;
    for (const item of group) {
      historyWithDepth.push({
        role: item.role || 'system',
        content: item.content,
        label: item.name,
        source: item.source || 'depthInjection',
        depth: depthVal,
        tokens: estimateTokens(item.content),
      });
    }
  };

  // Any depth > baseChatCount goes right at the top of chat history
  for (const [dVal] of [...depthBucketsAsc].reverse()) {
    if (dVal > baseChatCount) pushDepthGroup(dVal);
  }
  for (let idx = 0; idx < baseChatCount; idx += 1) {
    const depthHere = baseChatCount - idx;
    if (byDepth.has(depthHere)) pushDepthGroup(depthHere);
    historyWithDepth.push(historySegment[idx]);
  }
  if (byDepth.has(0)) pushDepthGroup(0);

  if (autoTitleBeforeHistory) {
    if (seenChatHistoryMarker) {
      historyWithDepth.unshift(autoTitleBeforeHistory);
    } else {
      effectivePreHistory.push(autoTitleBeforeHistory);
    }
  }

  if (recapOpeningBeforeHistory) {
    if (seenChatHistoryMarker) {
      historyWithDepth.unshift(recapOpeningBeforeHistory);
    } else {
      effectivePreHistory.push(recapOpeningBeforeHistory);
    }
  }

  if (newChatBanner && (historySegment.length > 0 || seenChatHistoryMarker)) {
    historyWithDepth.unshift({
      role: 'system',
      content: newChatBanner,
      label: 'New Chat Marker',
      source: 'newChatPrompt',
      tokens: newChatBannerTokens,
    });
  }

  let compiledMessages = [
    ...effectivePreHistory,
    ...(seenChatHistoryMarker ? historyWithDepth : []),
    ...postHistoryMessages,
  ];
  compiledMessages = applyApplicationToolInstructions(
    { messages: compiledMessages }, applicationToolDefinitions, imagePromptInstruction, effectivePreHistory.length,
  ).messages.map((message) => message.source === 'applicationToolInstructions'
    ? { ...message, tokens: estimateTokens(message.content) } : message);

  const continuePrefill = Boolean(oaiData.continue_prefill ?? false);
  const continuePostfix =
    oaiData.continue_postfix !== undefined && oaiData.continue_postfix !== null
      ? String(oaiData.continue_postfix)
      : ' ';

  if (continueMode && !continuePrefill) {
    const nudge = resolveMacros(
      String(oaiData.continue_nudge_prompt || '[Continue your last message without repeating yourself.]'),
      macroCtx,
    ).trim();
    if (nudge) {
      compiledMessages.push({
        role: 'system',
        content: nudge,
        label: 'Continue Nudge',
        source: 'continueNudge',
        tokens: estimateTokens(nudge),
      });
    }
  }

  const rawPrefill = String(oaiData.claude_assistant_prefill || '');
  const isPrefillEnabled =
    typeof oaiData.assistant_prefill_enabled === 'boolean'
      ? oaiData.assistant_prefill_enabled
      : Boolean(rawPrefill.trim());
  const prefillMatchesModel = !hasActivePromptModelFilter(oaiData.assistant_prefill_model_filter)
    ? true
    : evaluatePromptModelFilter(
        oaiData.assistant_prefill_model_filter,
        activeModelContext,
        activeModelContext.customFamilies,
      ).isMatch;
  const resolvedPrefillRaw =
    isPrefillEnabled && prefillMatchesModel ? resolveMacros(rawPrefill, macroCtx) : '';
  const prefill = resolvedPrefillRaw.trim() ? resolvedPrefillRaw : '';
  if (prefill && !(continueMode && continuePrefill)) {
    compiledMessages.push({
      role: 'assistant',
      content: prefill,
      label: 'Assistant Prefill',
      source: 'assistantPrefill',
      tokens: estimateTokens(prefill),
    });
  }

  if (oaiData.squash_system_messages !== false) {
    compiledMessages = squashConsecutiveSystemMessages(compiledMessages);
  }

  compiledMessages = compiledMessages.map((message) => {
    const content = message.content.replace(/\{\{\s*firstIncludedMessageId\s*\}\}/gi, String(macroCtx.firstIncludedMessageId));
    return content === message.content ? message : { ...message, content, tokens: estimateTokens(content) };
  });

  const postProcessingMode = String(oaiData.custom_prompt_post_processing || '').trim();
  if (postProcessingMode) {
    compiledMessages = applyPromptPostProcessing(compiledMessages, postProcessingMode);
  }

  const totalTokens = compiledMessages.reduce((s, m) => s + (m.tokens || 0), 0);
  const rawReasoningEffort = String(
    oaiData.reasoning_effort ?? oaiData.openai_reasoning_effort ?? 'auto',
  )
    .trim()
    .toLowerCase();
  const effectiveUseSysprompt = resolveEffectiveUseSysprompt(oaiData, activeModelContext);

  return {
    macroVariableChanges: {
      local: diffMacroVariables(initialLocalVariables, macroCtx.variables),
      global: diffMacroVariables(initialGlobalVariables, macroCtx.globalVariables),
    },
    elapsedMs: Number((performance.now() - t0).toFixed(2)),
    providerId: hubState.activeProviderId,
    providerName: hubState.activeProviderName,
    modelId: hubState.activeModelId,
    modelName: hubState.activeModelName,
    presetName: activePresetName,
    charName,
    userName,
    ...(isGroupChat && groupRecord
      ? {
          isGroup: true,
          groupId: groupRecord.id,
          groupName: groupRecord.name,
          groupMembers: (groupCardsResult?.activeMembers || []).map((m) => ({
            avatar: m.avatar,
            name: m.name,
            nickname: m.card?.nickname || '',
          })),
          groupSettings,
        }
      : { isGroup: false }),
    samplers: {
      temperature: Number(oaiData.temperature ?? 1),
      top_p: Number(oaiData.top_p ?? 1),
      top_k: Number(oaiData.top_k ?? 0),
      min_p: Number(oaiData.min_p ?? 0),
      top_a: Number(oaiData.top_a ?? 0),
      frequency_penalty: Number(oaiData.freq_pen ?? oaiData.frequency_penalty ?? 0),
      presence_penalty: Number(oaiData.pres_pen ?? oaiData.presence_penalty ?? 0),
      repetition_penalty: Number(oaiData.repetition_penalty ?? 1),
      seed: Number(oaiData.seed ?? -1),
      max_tokens: maxTokens,
      max_context: maxContext,
      use_sysprompt:
        typeof oaiData.use_sysprompt === 'boolean'
          ? oaiData.use_sysprompt
          : effectiveUseSysprompt,
      claude_use_sysprompt: Boolean(
        oaiData.claude_use_sysprompt ?? oaiData.use_sysprompt ?? true,
      ),
      use_makersuite_sysprompt: Boolean(
        oaiData.use_makersuite_sysprompt ?? oaiData.use_sysprompt ?? true,
      ),
      reasoning_effort: rawReasoningEffort || 'auto',
      verbosity: String(oaiData.verbosity || 'auto')
        .trim()
        .toLowerCase(),
      show_thoughts: Boolean(oaiData.show_thoughts ?? true),
      reasoning_hidden: Boolean(oaiData.reasoning_hidden ?? false),
      web_search_mode: resolveWebSearchMode(oaiData),
      enable_web_search: resolveWebSearchMode(oaiData) === 'native',
      gemini_service_tier:
        String(oaiData.gemini_service_tier || 'standard').trim().toLowerCase() === 'flex'
          ? 'flex'
          : 'standard',
      continue_prefill: continuePrefill,
      continue_postfix: continuePostfix,
      custom_prompt_post_processing: postProcessingMode,
      custom_include_body: String(oaiData.custom_include_body || ''),
      custom_exclude_body: String(oaiData.custom_exclude_body || ''),
      custom_include_headers: String(oaiData.custom_include_headers || ''),
      stream: Boolean(oaiData.stream_openai ?? true),
      upstream_non_streaming: Boolean(oaiData.upstream_non_streaming ?? false),
    },
    assistantPrefill: prefill,
    promptCaching: aiCfg.promptCaching,
    stats: {
      totalTokens,
      maxContext,
      maxTokens,
      tokenBudget,
      budgetUsedPct: Math.min(100, Math.round((totalTokens / tokenBudget) * 100)),
      messageBlocksCount: compiledMessages.length,
      historyIncluded: historySegment.length,
      historyTotal: normalizedHistoryAll.length,
      historyTokens: historyTokensSum,
      historyTokensRaw: historyTokensRawSum,
      historyTokensSaved: Math.max(0, historyTokensRawSum - historyTokensSum),
      recapEnabled: Boolean(recapConfig.enabled),
      depthInjectionsCount: sortedDepth.length,
      worldInfoActivated: worldInfo.activatedCount,
      worldInfoTokens: worldInfo.totalTokens || 0,
    },
    loreRetrievalDiagnostics: buildLoreRetrievalDiagnostics(worldInfo),
    worldInfoInfo:
      worldInfo.activatedCount > 0
        ? {
            count: worldInfo.activatedCount,
            tokens: worldInfo.totalTokens || 0,
            ...(Number.isFinite(worldInfo.budgetTokens) ? { budgetTokens: worldInfo.budgetTokens } : {}),
            ...(Number.isFinite(worldInfo.activatedRawTokens) ? { activatedRawTokens: worldInfo.activatedRawTokens } : {}),
            ...(Number.isFinite(worldInfo.retentionPercent) ? { retentionPercent: worldInfo.retentionPercent } : {}),
            entries: worldInfo.activatedEntries || [],
          }
        : null,
    messages: compiledMessages,
  };
  };
  if (deferPluginPreparation) {
    const fixedTokens = preHistoryMessages.reduce((sum, item) => sum + item.tokens, 0)
      + postHistoryMessages.reduce((sum, item) => sum + item.tokens, 0)
      + depthInjections.reduce((sum, item) => sum + estimateTokens(item.content), 0)
      + (recapOpeningBeforeHistory?.tokens || 0)
      + (autoTitleBeforeHistory?.tokens || 0)
      + estimateTokens(readNewChatPrompt(oaiData))
      + estimateTokens(String(oaiData.claude_assistant_prefill || ''))
      + (continueMode ? estimateTokens(String(oaiData.continue_nudge_prompt || '[Continue your last message without repeating yourself.]')) : 0)
      + (applicationToolDefinitions.some((definition) => definition.name === 'generate_image')
        ? estimateTokens(buildImageToolSystemInstruction(imagePromptInstruction)) : 0);
    return { contextTokens: Math.max(0, tokenBudget - fixedTokens),
      promptOverrides: oaiData.extension_prompt_overrides || {},
      model: { modelId: activeModelContext.modelId, protocol: activeModelContext.protocol }, finish: finishCompilation };
  }
  return finishCompilation(preparedPrompt);
}

