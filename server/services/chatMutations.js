import fs from 'node:fs';
import { createPluginTextMutation } from './pluginTextMutation.js';
import path from 'node:path';
import crypto from 'node:crypto';
import { archiveComfyMessageImages } from '../../src/core/comfyui/messageImages.js';
import {
  getActiveSwipeId,
  canPersistSwipeContinuation,
  saveUserSwipeContinuation,
  loadUserSwipeContinuation,
  selectUserSwipeContinuation,
} from './chatSwipeContinuations.js';
import { chatSwipeContinuationStore } from './chatSwipeContinuationStore.js';
import {
  readUserSettings,
  getFullCharacterCard,
  invalidateCardStoreCaches,
} from './cardStore.js';
import { getGroupById, registerGroupChatFile } from './groupStore.js';
import { formatGroupChatTitle } from '../../src/core/groups/groupPromptModel.js';
import { resolveActiveRegexScriptsServer } from './regexStore.js';
import { readCustomizationConfig } from './customizationStore.js';
import {
  applyRegexPipeline,
  REGEX_PLACEMENT,
} from '../../src/core/regex/regexEngine.js';
import { applyTextFormattingRules } from '../../src/core/messages/messageDecorator.js';
import { applyMacroVariableChanges, hasMacroVariableChanges } from '../../src/core/macros/macroState.js';
import {
  GROUP_CHATS_DIR,
  resolveCharacterChatDir,
  resolveChatFilePath,
  readParsedJsonlChat,
  updateParsedChatCache,
  writeParsedJsonlChat,
  formatSillyTavernSendDate,
  formatSillyTavernChatFilename,
  estimateTokenCount,
  extractMessageAttachments,
  extractPersonaFileFromForceAvatar,
  toCompactClientMessage,
  getChatWindow,
  invalidateChatFileCache,
  invalidateChatSummaryFileCache,
} from './chatJsonlCodec.js';
import {
  ensureChatBackup,
  clearChatBackupTimestamp,
  buildSillyTavernAttachmentExtra,
} from './chatAttachmentsAndBackups.js';
import { syncChatCheckpointsHeader } from './chatMessageTimeline.js';
import { withChatMutation } from './chatMutationQueue.js';
import { withFileMutation } from '../utils/fileMutation.js';

export async function getOrSelectMessageSwipe(
  avatarOrFolder,
  fileName,
  messageIndex,
  swipeId,
  options = {},
) {
  return withChatMutation(resolveChatFilePath(avatarOrFolder, fileName, options.isGroup || false).filePath, async () => {
    const { persistSelection = true, isGroup = false } = options;
    const { chatFolder, filePath } = resolveChatFilePath(
      avatarOrFolder,
      fileName,
      isGroup,
    );
    const source = readParsedJsonlChat(filePath);
    const parsed = source ? { ...source, messages: source.messages.slice() } : null;
    if (!parsed) {
      throw new Error('Chat file not found');
    }

    const idx = Number(messageIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx >= parsed.messages.length) {
      throw new Error(`Message index ${messageIndex} out of range`);
    }

    const targetMsg = {
      ...parsed.messages[idx],
      swipe_info: Array.isArray(parsed.messages[idx].swipe_info)
        ? parsed.messages[idx].swipe_info.map((info) =>
            info
              ? {
                  ...info,
                  extra: info.extra ? { ...info.extra } : {},
                }
              : info,
          )
        : parsed.messages[idx].swipe_info,
    };
    parsed.messages[idx] = targetMsg;
    const swipes =
      Array.isArray(targetMsg.swipes) && targetMsg.swipes.length > 0
        ? targetMsg.swipes
        : [String(targetMsg.mes ?? '')];

    const requestedSwipe = Number(swipeId ?? 0);
    if (!Number.isInteger(requestedSwipe) || requestedSwipe < 0 || requestedSwipe >= swipes.length) {
      throw new Error('Swipe index out of range');
    }
    const normalizedSwipeId =
      ((requestedSwipe % swipes.length) + swipes.length) % swipes.length;

    const continuationChanged = canPersistSwipeContinuation(targetMsg, idx) && persistSelection
      ? await selectUserSwipeContinuation(parsed.messages, idx, normalizedSwipeId, options.continuationStore)
      : false;
    targetMsg.swipe_id = normalizedSwipeId;
    targetMsg.mes = String(swipes[normalizedSwipeId] ?? '');
    if (
      Array.isArray(targetMsg.swipe_info) &&
      targetMsg.swipe_info[normalizedSwipeId]?.send_date
    ) {
      targetMsg.send_date = targetMsg.swipe_info[normalizedSwipeId].send_date;
    }

    if (persistSelection) {
      await ensureChatBackup(filePath, chatFolder, false);
      const synced = await syncChatCheckpointsHeader(parsed.header, parsed.messages, {
        continuationStore: options.continuationStore || chatSwipeContinuationStore,
      });
      await writeParsedJsonlChat(filePath, synced.header, parsed.messages);
      invalidateChatSummaryFileCache(filePath);
    }

    return {
      chatFolder,
      fileName,
      message: toCompactClientMessage(targetMsg, idx),
      ...(continuationChanged ? {
        continuationChanged: true,
        ...getChatWindow(avatarOrFolder, { fileName, isGroup, afterIndex: idx, limit: options.limit || 20 }),
      } : {}),
    };
  });
}

export async function appendChatMessage(avatarOrFolder, fileName, payload = {}, isGroup = false, pluginOptions = {}) {
  const resolved = resolveChatFilePath(avatarOrFolder, fileName, isGroup);
  return withChatMutation(resolved.filePath, () => appendChatMessageUnlocked(avatarOrFolder, fileName, payload, isGroup, pluginOptions));
}

async function appendChatMessageUnlocked(avatarOrFolder, fileName, payload, isGroup, pluginOptions) {
  const { chatFolder, filePath, card } = resolveChatFilePath(
    avatarOrFolder,
    fileName,
    isGroup,
  );

  let parsed = readParsedJsonlChat(filePath);
  if (!parsed) {
    const settings = readUserSettings();
    const header = {
      chat_metadata: {
        note_prompt: '',
        note_interval: 1,
        note_position: 1,
        note_depth: 4,
        note_role: 0,
        tainted: false,
        integrity: crypto.randomUUID(),
      },
      user_name: settings.username || 'User',
      character_name: card?.name || chatFolder,
    };
    parsed = await writeParsedJsonlChat(filePath, header, []);
  } else {
    await ensureChatBackup(filePath, chatFolder, false);
  }

  const isUser = payload.is_user !== undefined ? Boolean(payload.is_user) : true;
  if (hasMacroVariableChanges(payload.macroVariableChanges)) {
    parsed = { ...parsed, header: { ...parsed.header, chat_metadata: {
      ...parsed.header?.chat_metadata,
      variables: applyMacroVariableChanges(parsed.header?.chat_metadata?.variables, payload.macroVariableChanges),
    } } };
  }
  const isSystem = Boolean(payload.is_system);
  let text = String(payload.mes ?? payload.text ?? '');
  const sendDate = payload.send_date || formatSillyTavernSendDate();
  const senderName =
    payload.name ||
    (isUser ? parsed.header?.user_name || 'User' : card?.name || chatFolder);

  // Run permanent (non-ephemeral) USER_INPUT regex scripts & text hygiene rules when appending a user message
  if (isUser && !isSystem && text) {
    if (!isGroup) {
      const activeRegexScripts = resolveActiveRegexScriptsServer({ card });
      if (activeRegexScripts.length > 0) {
        text = applyRegexPipeline(text, activeRegexScripts, {
          placement: REGEX_PLACEMENT.USER_INPUT,
          isPermanent: true,
          depth: 0,
          charName: card?.nickname || card?.name || chatFolder,
          userName: senderName,
        });
      }
    }
    const aiCfg = readCustomizationConfig().chatAndAi;
    text = applyTextFormattingRules(text, {
      trimSpaces: aiCfg.trimSpaces,
      collapseNewlines: aiCfg.collapseNewlines,
      autoFixMarkdown: aiCfg.autoFixMarkdown,
      trimIncompleteSentences: false,
    });
  }

  const pluginText = createPluginTextMutation(filePath,
    { target: { cardId: avatarOrFolder, chatFile: fileName }, isUser }, pluginOptions);
  if (!isSystem) text = await pluginText.transform('permanent', text);
  const attachmentExtra = buildSillyTavernAttachmentExtra(payload.attachments);

  const newMsg = {
    name: senderName,
    is_user: isUser,
    is_system: isSystem,
    send_date: sendDate,
    mes: text,
    extra: {
      bias: '',
      reasoning: String(payload.reasoning || ''),
      token_count: estimateTokenCount(text),
      ...(payload.api ? { api: String(payload.api) } : {}),
      ...(payload.model ? { model: String(payload.model) } : {}),
      ...(typeof payload.reasoning_duration === 'number'
        ? { reasoning_duration: payload.reasoning_duration }
        : {}),
      ...(typeof payload.time_spent === 'number' ? { time_spent: payload.time_spent } : {}),
      ...(payload.token_usage ? { token_usage: payload.token_usage } : {}),
      ...(payload.fallback_info ? { fallback_info: payload.fallback_info } : {}),
      ...(payload.world_info_activated
        ? { world_info_activated: payload.world_info_activated }
        : {}),
      ...(payload.agent_activity
        ? { agent_activity: payload.agent_activity }
        : {}),
      ...attachmentExtra,
      ...(payload.extra || {}),
    },
  };

  if (payload.gen_started) newMsg.gen_started = payload.gen_started;
  if (payload.gen_finished) newMsg.gen_finished = payload.gen_finished;

  if (!isUser) {
    newMsg.swipes = Array.isArray(payload.swipes) && payload.swipes.length > 0
      ? payload.swipes
      : [text];
    newMsg.swipe_id = Number(payload.swipe_id ?? 0);
    newMsg.swipe_info = newMsg.swipes.map((swText, sIdx) => ({
      send_date: sendDate,
      ...(payload.gen_started ? { gen_started: payload.gen_started } : {}),
      ...(payload.gen_finished ? { gen_finished: payload.gen_finished } : {}),
      extra: {
        bias: null,
        token_count: estimateTokenCount(swText),
        ...(sIdx === newMsg.swipe_id
          ? {
              ...(payload.api ? { api: String(payload.api) } : {}),
              ...(payload.model ? { model: String(payload.model) } : {}),
              ...(payload.reasoning ? { reasoning: String(payload.reasoning) } : {}),
              ...(typeof payload.reasoning_duration === 'number'
                ? { reasoning_duration: payload.reasoning_duration }
                : {}),
              ...(typeof payload.time_spent === 'number'
                ? { time_spent: payload.time_spent }
                : {}),
              ...(payload.token_usage ? { token_usage: payload.token_usage } : {}),
              ...(payload.fallback_info ? { fallback_info: payload.fallback_info } : {}),
              ...(payload.world_info_activated
                ? { world_info_activated: payload.world_info_activated }
                : {}),
              ...(payload.agent_activity
                ? { agent_activity: payload.agent_activity }
                : {}),
            }
          : {}),
      },
    }));
  }

  if (payload.force_avatar) {
    newMsg.force_avatar = payload.force_avatar;
  }

  let headerDirty = hasMacroVariableChanges(payload.macroVariableChanges);
  if (isUser) {
    if (!parsed.header) {
      parsed.header = {
        chat_metadata: {},
        user_name: senderName,
        character_name: card?.name || chatFolder,
      };
      headerDirty = true;
    } else if (parsed.header.user_name !== senderName) {
      parsed.header.user_name = senderName;
      headerDirty = true;
    }
    const personaFile = payload.force_avatar
      ? extractPersonaFileFromForceAvatar(payload.force_avatar)
      : '';
    if (personaFile) {
      if (!parsed.header.chat_metadata) parsed.header.chat_metadata = {};
      if (parsed.header.chat_metadata.persona !== personaFile) {
        parsed.header.chat_metadata.persona = personaFile;
        headerDirty = true;
      }
    }
  }

  pluginText.assertCurrent();
  parsed.messages.push(newMsg);
  if (headerDirty) {
    await writeParsedJsonlChat(filePath, parsed.header, parsed.messages);
  } else {
    fs.appendFileSync(filePath, `${JSON.stringify(newMsg)}\n`, 'utf8');
    const st = fs.statSync(filePath);
    parsed.mtimeMs = st.mtimeMs;
    parsed.size = st.size;
    updateParsedChatCache(filePath, {
      mtimeMs: st.mtimeMs,
      size: st.size,
      header: parsed.header,
      messages: parsed.messages,
    });
  }
  invalidateChatSummaryFileCache(filePath);

  const newIndex = parsed.messages.length - 1;
  return {
    chatFolder,
    fileName,
    totalMessages: parsed.messages.length,
    message: toCompactClientMessage(newMsg, newIndex),
  };
}

export async function patchChatMessage(
  avatarOrFolder,
  fileName,
  messageIndex,
  patch = {},
  isGroup = false,
  { continuationStore = chatSwipeContinuationStore, ...pluginOptions } = {},
) {
  const resolved = resolveChatFilePath(avatarOrFolder, fileName, isGroup);
  return withChatMutation(resolved.filePath, () => patchChatMessageUnlocked(
    avatarOrFolder, fileName, messageIndex, patch, isGroup, { continuationStore, pluginOptions },
  ));
}

async function patchChatMessageUnlocked(
  avatarOrFolder, fileName, messageIndex, patch, isGroup, { continuationStore, pluginOptions },
) {
  const { chatFolder, filePath, card } = resolveChatFilePath(
    avatarOrFolder,
    fileName,
    isGroup,
  );
  const source = readParsedJsonlChat(filePath);
  const parsed = source ? { ...source, messages: source.messages.slice() } : null;
  if (!parsed) {
    throw new Error('Chat file not found');
  }

  const idx = Number(messageIndex);
  if (!Number.isInteger(idx) || idx < 0 || idx >= parsed.messages.length) {
    throw new Error(`Message index ${messageIndex} out of range`);
  }

  const backupFile = await ensureChatBackup(filePath, chatFolder, false);
  const msg = structuredClone(parsed.messages[idx]);
  if (typeof patch.addSwipeText === 'string') archiveComfyMessageImages(msg);
  parsed.messages[idx] = msg;
  const editDepth = Math.max(0, parsed.messages.length - 1 - idx);
  const pluginText = createPluginTextMutation(filePath,
    { target: { cardId: avatarOrFolder, chatFile: fileName }, isUser: msg.is_user === true, depth: editDepth }, pluginOptions);
  const createsUserSwipe = Boolean(
    canPersistSwipeContinuation(msg, idx) && typeof patch.addSwipeText === 'string',
  );
  if (createsUserSwipe) {
    await saveUserSwipeContinuation(parsed.messages, idx, continuationStore);
    parsed.messages.splice(idx + 1);
  }

  const ensureSwipeInfoAt = (sIdx, swText) => {
    if (!Array.isArray(msg.swipe_info)) msg.swipe_info = [];
    if (!msg.swipe_info[sIdx] || typeof msg.swipe_info[sIdx] !== 'object') {
      msg.swipe_info[sIdx] = {
        send_date: msg.send_date || formatSillyTavernSendDate(),
        extra: { bias: null, token_count: estimateTokenCount(swText) },
      };
    }
    if (!msg.swipe_info[sIdx].extra || typeof msg.swipe_info[sIdx].extra !== 'object') {
      msg.swipe_info[sIdx].extra = { bias: null };
    }
    return msg.swipe_info[sIdx];
  };

  const applySwipeMeta = (sInfo, swText) => {
    if (patch.extra?.nexustavern?.imageReply) {
      sInfo.extra.nexustavern = { ...sInfo.extra.nexustavern,
        imageReply: structuredClone(patch.extra.nexustavern.imageReply) };
    }
    sInfo.extra.token_count = estimateTokenCount(swText);
    if (patch.gen_started) sInfo.gen_started = patch.gen_started;
    if (patch.gen_finished) sInfo.gen_finished = patch.gen_finished;
    if (patch.api) sInfo.extra.api = String(patch.api);
    if (patch.model) sInfo.extra.model = String(patch.model);
    if (patch.reasoning !== undefined) sInfo.extra.reasoning = String(patch.reasoning);
    if (typeof patch.reasoning_duration === 'number') {
      sInfo.extra.reasoning_duration = patch.reasoning_duration;
    }
    if (typeof patch.time_spent === 'number') {
      sInfo.extra.time_spent = patch.time_spent;
    }
    if (patch.token_usage !== undefined) {
      if (patch.token_usage) {
        sInfo.extra.token_usage = patch.token_usage;
      } else {
        delete sInfo.extra.token_usage;
      }
    }
    if (patch.fallback_info !== undefined) {
      if (patch.fallback_info) {
        sInfo.extra.fallback_info = patch.fallback_info;
      } else {
        delete sInfo.extra.fallback_info;
      }
    }
    if (patch.world_info_activated !== undefined) {
      if (patch.world_info_activated) {
        sInfo.extra.world_info_activated = patch.world_info_activated;
      } else {
        delete sInfo.extra.world_info_activated;
      }
    }
    if (patch.agent_activity !== undefined) {
      if (patch.agent_activity) {
        sInfo.extra.agent_activity = structuredClone(patch.agent_activity);
      } else {
        delete sInfo.extra.agent_activity;
      }
    }
  };

  if (patch.agent_activity !== undefined) {
    msg.extra ||= {};
    if (patch.agent_activity) {
      msg.extra.agent_activity = structuredClone(patch.agent_activity);
    } else {
      delete msg.extra.agent_activity;
    }
    if (typeof patch.addSwipeText !== 'string' && msg.swipe_info?.[msg.swipe_id || 0]) {
      const info = msg.swipe_info[msg.swipe_id || 0];
      info.extra ||= {};
      if (patch.agent_activity) {
        info.extra.agent_activity = structuredClone(patch.agent_activity);
      } else {
        delete info.extra.agent_activity;
      }
    }
  }

  if (patch.extra?.nexustavern?.plugin) {
    msg.extra ||= {};
    msg.extra.nexustavern = { ...msg.extra.nexustavern, plugin: structuredClone(patch.extra.nexustavern.plugin) };
    if (typeof patch.addSwipeText !== 'string' && msg.swipe_info?.[msg.swipe_id || 0]) {
      const info = msg.swipe_info[msg.swipe_id || 0];
      info.extra ||= {};
      info.extra.nexustavern = { ...info.extra.nexustavern, plugin: structuredClone(patch.extra.nexustavern.plugin) };
    }
  }
  if (Array.isArray(patch.attachments)) {
    msg.extra ||= {};
    Object.assign(msg.extra, buildSillyTavernAttachmentExtra(patch.attachments));
  }

  if (typeof patch.addSwipeText === 'string') {
    let swipeText = patch.addSwipeText;
    if (swipeText && !patch.gen_finished) {
      if (!isGroup) {
        const activeRegexScripts = resolveActiveRegexScriptsServer({ card });
        if (activeRegexScripts.length > 0) {
          swipeText = applyRegexPipeline(swipeText, activeRegexScripts, {
            placement: msg.is_user ? REGEX_PLACEMENT.USER_INPUT : REGEX_PLACEMENT.AI_OUTPUT,
            isPermanent: true,
            isEdit: true,
            depth: editDepth,
            charName: card?.nickname || card?.name || chatFolder,
            userName: parsed.header?.user_name || 'User',
          });
        }
      }
      const aiCfg = readCustomizationConfig().chatAndAi;
      swipeText = applyTextFormattingRules(swipeText, {
        trimSpaces: aiCfg.trimSpaces,
        collapseNewlines: aiCfg.collapseNewlines,
        autoFixMarkdown: aiCfg.autoFixMarkdown,
        trimIncompleteSentences: false,
      });
    }
    if (!msg.is_system) swipeText = await pluginText.transform(patch.gen_finished ? 'permanent' : 'edit', swipeText,
      { mode: 'swipe' });
    if (!Array.isArray(msg.swipes) || msg.swipes.length === 0) {
      const firstText = String(msg.mes ?? '');
      msg.swipes = [firstText];
      const s0 = ensureSwipeInfoAt(0, firstText);
      if (msg.extra?.reasoning && !s0.extra.reasoning) s0.extra.reasoning = msg.extra.reasoning;
      if (msg.extra?.api && !s0.extra.api) s0.extra.api = msg.extra.api;
      if (msg.extra?.model && !s0.extra.model) s0.extra.model = msg.extra.model;
      if (msg.extra?.reasoning_duration && !s0.extra.reasoning_duration) {
        s0.extra.reasoning_duration = msg.extra.reasoning_duration;
      }
      if (msg.extra?.fallback_info && !s0.extra.fallback_info) {
        s0.extra.fallback_info = msg.extra.fallback_info;
      }
      if (msg.extra?.token_usage && !s0.extra.token_usage) {
        s0.extra.token_usage = msg.extra.token_usage;
      }
      if (msg.gen_started && !s0.gen_started) s0.gen_started = msg.gen_started;
      if (msg.gen_finished && !s0.gen_finished) s0.gen_finished = msg.gen_finished;
    }
    msg.swipes.push(swipeText);
    msg.swipe_id = msg.swipes.length - 1;
    msg.mes = swipeText;
    const sendDate = patch.send_date || formatSillyTavernSendDate();
    msg.send_date = sendDate;
    const sInfo = ensureSwipeInfoAt(msg.swipe_id, swipeText);
    if (!msg.is_system && (msg.extra?.nexustavern?.plugin?.id === 'comfyui'
      || msg.swipe_info.some((info) => info?.extra?.nexustavern?.plugin?.id === 'comfyui'))) {
      sInfo.extra.nexustavern = { ...sInfo.extra.nexustavern,
        plugin: patch.extra?.nexustavern?.plugin ? structuredClone(patch.extra.nexustavern.plugin) : null };
    }
    sInfo.send_date = sendDate;
    applySwipeMeta(sInfo, swipeText);
  }

  if (typeof patch.appendToActiveSwipe === 'string' && patch.appendToActiveSwipe.length > 0) {
    if (!Array.isArray(msg.swipes) || msg.swipes.length === 0) {
      msg.swipes = [String(msg.mes ?? '')];
    }
    const activeSwipeId = Math.max(0, Math.min(Number(msg.swipe_id ?? 0), msg.swipes.length - 1));
    const continuedText = msg.is_system ? patch.appendToActiveSwipe
      : await pluginText.transform('permanent', patch.appendToActiveSwipe, { mode: 'continue' });
    const joinedText = `${String(msg.swipes[activeSwipeId] ?? msg.mes ?? '')}${continuedText}`;
    msg.swipes[activeSwipeId] = joinedText;
    msg.mes = joinedText;
    const sInfo = ensureSwipeInfoAt(activeSwipeId, joinedText);
    sInfo.extra.token_count = estimateTokenCount(joinedText);
    if (patch.gen_finished) sInfo.gen_finished = patch.gen_finished;
    if (patch.api) sInfo.extra.api = String(patch.api);
    if (patch.model) sInfo.extra.model = String(patch.model);
    if (patch.token_usage) sInfo.extra.token_usage = patch.token_usage;
    if (patch.fallback_info) sInfo.extra.fallback_info = patch.fallback_info;
    if (patch.reasoning) {
      sInfo.extra.reasoning = sInfo.extra.reasoning
        ? `${sInfo.extra.reasoning}\n\n${patch.reasoning}`
        : String(patch.reasoning);
    }
    if (!msg.extra) msg.extra = {};
    msg.extra.token_count = sInfo.extra.token_count;
  }

  if (patch.mes !== undefined || patch.text !== undefined) {
    let nextText = String(patch.mes ?? patch.text ?? '');
    if (nextText) {
      if (!isGroup) {
        const activeRegexScripts = resolveActiveRegexScriptsServer({ card });
        if (activeRegexScripts.length > 0) {
          nextText = applyRegexPipeline(nextText, activeRegexScripts, {
            placement: msg.is_user ? REGEX_PLACEMENT.USER_INPUT : REGEX_PLACEMENT.AI_OUTPUT,
            isPermanent: true,
            isEdit: true,
            depth: editDepth,
            charName: card?.nickname || card?.name || chatFolder,
            userName: parsed.header?.user_name || 'User',
          });
        }
      }
      const aiCfg = readCustomizationConfig().chatAndAi;
      nextText = applyTextFormattingRules(nextText, {
        trimSpaces: aiCfg.trimSpaces,
        collapseNewlines: aiCfg.collapseNewlines,
        autoFixMarkdown: aiCfg.autoFixMarkdown,
        trimIncompleteSentences: false,
      });
    }
    if (!msg.is_system) nextText = await pluginText.transform('edit', nextText);
    msg.mes = nextText;
    if (Array.isArray(msg.swipes) && msg.swipes.length > 0) {
      const activeSwipeId = Math.max(0, Math.min(Number(msg.swipe_id ?? 0), msg.swipes.length - 1));
      msg.swipes[activeSwipeId] = nextText;
      applySwipeMeta(ensureSwipeInfoAt(activeSwipeId, nextText), nextText);
    }
    if (!msg.extra) msg.extra = {};
    msg.extra.token_count = estimateTokenCount(nextText);
  }

  if (patch.reasoning !== undefined) {
    if (!msg.extra) msg.extra = {};
    msg.extra.reasoning = String(patch.reasoning);
    if (Array.isArray(msg.swipes) && msg.swipes.length > 0) {
      const activeSwipeId = Math.max(0, Math.min(Number(msg.swipe_id ?? 0), msg.swipes.length - 1));
      ensureSwipeInfoAt(activeSwipeId, msg.swipes[activeSwipeId] || '').extra.reasoning = String(
        patch.reasoning,
      );
    }
  }

  if (patch.api !== undefined) {
    if (!msg.extra) msg.extra = {};
    msg.extra.api = String(patch.api);
  }
  if (patch.model !== undefined) {
    if (!msg.extra) msg.extra = {};
    msg.extra.model = String(patch.model);
  }
  if (patch.fallback_info !== undefined) {
    if (!msg.extra) msg.extra = {};
    if (patch.fallback_info) {
      msg.extra.fallback_info = patch.fallback_info;
    } else {
      delete msg.extra.fallback_info;
    }
  }
  if (patch.token_usage !== undefined) {
    if (!msg.extra) msg.extra = {};
    if (patch.token_usage) {
      msg.extra.token_usage = patch.token_usage;
    } else {
      delete msg.extra.token_usage;
    }
  }

  if (patch.removeAttachmentIndex !== undefined) {
    const removeIdx = Number(patch.removeAttachmentIndex);
    const activeSwipeIdx =
      Array.isArray(msg.swipes) && msg.swipes.length > 0
        ? Math.max(0, Math.min(Number(msg.swipe_id ?? 0), msg.swipes.length - 1))
        : -1;
    const activeSwipeObj =
      activeSwipeIdx >= 0 && Array.isArray(msg.swipe_info) ? msg.swipe_info[activeSwipeIdx] : null;

    const currentAtts = extractMessageAttachments(msg, activeSwipeObj);
    const remaining = currentAtts.filter((_, i) => i !== removeIdx);

    const clearExtraMediaKeys = (extraTarget) => {
      if (!extraTarget || typeof extraTarget !== 'object') return;
      delete extraTarget.media;
      delete extraTarget.media_display;
      delete extraTarget.media_index;
      delete extraTarget.image;
      delete extraTarget.image_swipes;
      delete extraTarget.inline_image;
      delete extraTarget.file;
      delete extraTarget.files;
    };

    if (!msg.extra || typeof msg.extra !== 'object') msg.extra = {};
    const pluginVariant = msg.extra.nexustavern?.plugin?.id === 'comfyui' && activeSwipeObj?.extra;
    if (!pluginVariant) clearExtraMediaKeys(msg.extra);
    if (activeSwipeObj?.extra) {
      clearExtraMediaKeys(activeSwipeObj.extra);
    }

    if (remaining.length > 0) {
      Object.assign(pluginVariant || msg.extra, buildSillyTavernAttachmentExtra(remaining));
    } else if (pluginVariant) {
      pluginVariant.media = [];
    }
  }

  if (patch.name !== undefined) {
    msg.name = String(patch.name);
  }

  if (hasMacroVariableChanges(patch.macroVariableChanges)) {
    parsed.header = { ...parsed.header, chat_metadata: {
      ...parsed.header?.chat_metadata,
      variables: applyMacroVariableChanges(parsed.header?.chat_metadata?.variables, patch.macroVariableChanges),
    } };
  }
  const syncedPatch = await syncChatCheckpointsHeader(parsed.header, parsed.messages, {
    continuationStore,
  });
  parsed.header = syncedPatch.header;
  pluginText.assertCurrent();
  await writeParsedJsonlChat(filePath, parsed.header, parsed.messages);
  invalidateChatSummaryFileCache(filePath);

  return {
    chatFolder,
    fileName,
    backupFile,
    totalMessages: parsed.messages.length,
    message: toCompactClientMessage(msg, idx),
    ...(createsUserSwipe ? {
      continuationChanged: true,
      ...getChatWindow(avatarOrFolder, { fileName, isGroup, limit: patch.windowLimit || 20 }),
    } : {}),
  };
}

export async function deleteMessageSwipe(
  avatarOrFolder,
  fileName,
  messageIndex,
  swipeId,
  isGroup = false,
  { continuationStore = chatSwipeContinuationStore } = {},
) {
  return withChatMutation(resolveChatFilePath(avatarOrFolder, fileName, isGroup).filePath, async () => {
    const { chatFolder, filePath } = resolveChatFilePath(avatarOrFolder, fileName, isGroup);
    const source = readParsedJsonlChat(filePath);
    const parsed = source ? { ...source, messages: source.messages.slice() } : null;
    if (!parsed) {
      throw new Error('Chat file not found');
    }

    const idx = Number(messageIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx >= parsed.messages.length) {
      throw new Error(`Message index ${messageIndex} out of range`);
    }

    const msg = structuredClone(parsed.messages[idx]);
    parsed.messages[idx] = msg;
    if (!Array.isArray(msg.swipes) || msg.swipes.length <= 1) {
      throw new Error('Cannot delete the only swipe of a message');
    }

    const targetSwipe = Number(swipeId);
    if (!Number.isInteger(targetSwipe) || targetSwipe < 0 || targetSwipe >= msg.swipes.length) {
      throw new Error(`Swipe index ${swipeId} out of range`);
    }

    const backupFile = await ensureChatBackup(filePath, chatFolder, false);
    const previousSwipeId = getActiveSwipeId(msg);
    const hasSwipeContinuation = canPersistSwipeContinuation(msg, idx);
    const deletesActiveUserSwipe = Boolean(hasSwipeContinuation && targetSwipe === previousSwipeId);
    if (deletesActiveUserSwipe) {
      const replacementId = targetSwipe + 1 < msg.swipes.length ? targetSwipe + 1 : targetSwipe - 1;
      const tail = await loadUserSwipeContinuation(msg, replacementId, continuationStore);
      parsed.messages.length = idx + 1;
      for (const item of tail) parsed.messages.push(item);
    }
    msg.swipes.splice(targetSwipe, 1);
    if (Array.isArray(msg.swipe_info) && targetSwipe < msg.swipe_info.length) {
      msg.swipe_info.splice(targetSwipe, 1);
    }

    const nextSwipeId = hasSwipeContinuation && !deletesActiveUserSwipe
      ? previousSwipeId - (targetSwipe < previousSwipeId ? 1 : 0)
      : Math.max(0, Math.min(targetSwipe, msg.swipes.length - 1));
    msg.swipe_id = nextSwipeId;
    msg.mes = String(msg.swipes[nextSwipeId] ?? '');
    const activeInfo = Array.isArray(msg.swipe_info) ? msg.swipe_info[nextSwipeId] : null;
    if (activeInfo?.send_date) {
      msg.send_date = activeInfo.send_date;
    }
    if (!msg.extra) msg.extra = {};
    msg.extra.token_count = estimateTokenCount(msg.mes);
    msg.extra.reasoning = activeInfo?.extra?.reasoning ?? '';

    const syncedSwipeDelete = await syncChatCheckpointsHeader(parsed.header, parsed.messages, {
      continuationStore,
    });
    await writeParsedJsonlChat(filePath, syncedSwipeDelete.header, parsed.messages);
    invalidateChatSummaryFileCache(filePath);

    return {
      chatFolder,
      fileName,
      backupFile,
      totalMessages: parsed.messages.length,
      checkpoints: syncedSwipeDelete.checkpoints,
      branches: syncedSwipeDelete.branches,
      message: toCompactClientMessage(msg, idx),
      ...(deletesActiveUserSwipe ? {
        continuationChanged: true,
        ...getChatWindow(avatarOrFolder, { fileName, isGroup, limit: 20 }),
      } : {}),
    };
  });
}

export async function deleteChatMessage(
  avatarOrFolder,
  fileName,
  messageIndex,
  options = {},
) {
  return withChatMutation(resolveChatFilePath(avatarOrFolder, fileName, options.isGroup || false).filePath, async () => {
    const { truncateTail = false, isGroup = false } = options;
    const { chatFolder, filePath } = resolveChatFilePath(
      avatarOrFolder,
      fileName,
      isGroup,
    );
    const parsed = readParsedJsonlChat(filePath);
    if (!parsed) {
      throw new Error('Chat file not found');
    }

    const idx = Number(messageIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx >= parsed.messages.length) {
      throw new Error(`Message index ${messageIndex} out of range`);
    }

    const backupFile = await ensureChatBackup(filePath, chatFolder, true);
    if (truncateTail) {
      parsed.messages.splice(idx);
    } else {
      parsed.messages.splice(idx, 1);
    }

    const syncedDelete = await syncChatCheckpointsHeader(parsed.header, parsed.messages, {
      continuationStore: options.continuationStore || chatSwipeContinuationStore,
    });
    await writeParsedJsonlChat(filePath, syncedDelete.header, parsed.messages);
    invalidateChatSummaryFileCache(filePath);

    return {
      chatFolder,
      fileName,
      backupFile,
      totalMessages: parsed.messages.length,
      checkpoints: syncedDelete.checkpoints,
    };
  });
}

export async function deleteChatMessagesBatch(
  avatarOrFolder,
  fileName,
  messageIndices = [],
  options = {},
) {
  return withChatMutation(resolveChatFilePath(avatarOrFolder, fileName, options.isGroup || false).filePath, async () => {
    const { isGroup = false } = options;
    const { chatFolder, filePath } = resolveChatFilePath(
      avatarOrFolder,
      fileName,
      isGroup,
    );
    const parsed = readParsedJsonlChat(filePath);
    if (!parsed) {
      throw new Error('Chat file not found');
    }

    const rawList = Array.isArray(messageIndices) ? messageIndices : [];
    const validSet = new Set();
    for (const raw of rawList) {
      const idx = Number(raw);
      if (Number.isInteger(idx) && idx >= 0 && idx < parsed.messages.length) {
        validSet.add(idx);
      }
    }

    if (validSet.size === 0) {
      throw new Error('No valid message indices provided');
    }

    const backupFile = await ensureChatBackup(filePath, chatFolder, true);
    const nextMessages = parsed.messages.filter((_, idx) => !validSet.has(idx));
    const deletedCount = parsed.messages.length - nextMessages.length;

    const syncedBatchDelete = await syncChatCheckpointsHeader(parsed.header, nextMessages, {
      continuationStore: options.continuationStore || chatSwipeContinuationStore,
    });
    await writeParsedJsonlChat(filePath, syncedBatchDelete.header, nextMessages);
    invalidateChatSummaryFileCache(filePath);

    return {
      chatFolder,
      fileName,
      backupFile,
      deletedCount,
      totalMessages: nextMessages.length,
      checkpoints: syncedBatchDelete.checkpoints,
    };
  });
}

export async function createNewGroupChat(groupId, options = {}) {
  fs.mkdirSync(GROUP_CHATS_DIR, { recursive: true });
  return withFileMutation(GROUP_CHATS_DIR, async () => {
    const group = getGroupById(groupId);
    if (!group) {
      throw new Error(`Group not found: ${groupId}`);
    }
    const {
      greetingText = null,
      introTitle = null,
      customFileName = null,
    } = options || {};

    const settings = readUserSettings();
    const personasMap = settings?.power_user?.personas || {};
    const activePersonaAvatar = settings?.user_avatar || '';
    const userName =
      (activePersonaAvatar && personasMap[activePersonaAvatar]) ||
      settings.username ||
      'User';

    const scenarioCardObj = group.scenarioCard ? getFullCharacterCard(group.scenarioCard) : null;
    const scenarioName = scenarioCardObj?.name || (group.scenarioCard ? group.scenarioCard.replace(/\.[^.]+$/, '') : '');
    // A newly created group reserves its ID as chat_id without creating a history file.
    const chatIds = [...new Set(
      [...(Array.isArray(group.chats) ? group.chats : []), group.chatId]
        .map((id) => path.basename(String(id || '').trim()).replace(/\.jsonl$/i, ''))
        .filter(Boolean),
    )].filter((id) => id !== group.id || fs.existsSync(path.join(GROUP_CHATS_DIR, `${id}.jsonl`)));
    // Keep numbering after legacy, renamed or deleted chats, including gaps in saved numbers.
    const lastChatNumber = chatIds.reduce((last, id) => {
      const number = Number(id.match(/\bgroup #(\d+)(?=\s|$)/i)?.[1]);
      return Number.isSafeInteger(number) && number > last ? number : last;
    }, chatIds.length);
    const chatTitle = String(introTitle || '').trim() || formatGroupChatTitle({ scenarioName, chatNumber: lastChatNumber + 1 });
    const safePrefix = chatTitle.replace(/[<>:"/\\|?*]+/g, '_').trim();
    const baseChatId = customFileName
      ? path.basename(String(customFileName)).replace(/\.jsonl$/i, '')
      : safePrefix;
    let fileName = `${baseChatId}.jsonl`;
    let filePath = path.join(GROUP_CHATS_DIR, fileName);
    let collisionNumber = 0;
    while (!customFileName && fs.existsSync(filePath)) {
      collisionNumber += 1;
      // Different groups can share a display title; disambiguate only the storage filename.
      fileName = `${baseChatId} - ${group.id}${collisionNumber > 1 ? ` (${collisionNumber})` : ''}.jsonl`;
      filePath = path.join(GROUP_CHATS_DIR, fileName);
    }
    if (fs.existsSync(filePath)) {
      throw new Error('A group chat with this filename already exists.');
    }

    const header = {
      chat_metadata: {
        group_id: group.id,
        note_prompt: '',
        note_interval: 1,
        note_position: 1,
        note_depth: 4,
        note_role: 0,
        tainted: false,
        timedWorldInfo: { sticky: {}, cooldown: {} },
        integrity: crypto.randomUUID(),
        chat_title: chatTitle,
        timeline_title: chatTitle,
        ...(introTitle ? { intro_title: String(introTitle).trim() } : {}),
      },
      user_name: userName,
      character_name: group.name,
    };

    const messages = [];
    const customGreeting = typeof greetingText === 'string' && greetingText.trim() ? greetingText.trim() : '';
    const scenarioGreeting = customGreeting || String(scenarioCardObj?.first_mes || '').trim();
    if (scenarioGreeting) {
      const sendDate = formatSillyTavernSendDate();
      messages.push({
        name: scenarioCardObj?.name || group.name,
        is_user: false,
        is_system: false,
        send_date: sendDate,
        mes: scenarioGreeting,
        ...(group.scenarioCard ? { force_avatar: group.scenarioCard } : {}),
        swipes: [scenarioGreeting],
        swipe_id: 0,
        swipe_info: [{ send_date: sendDate, extra: { bias: null } }],
        extra: {
          bias: null,
          token_count: estimateTokenCount(scenarioGreeting),
        },
      });
    }

    await writeParsedJsonlChat(filePath, header, messages);
    await registerGroupChatFile(group.id, fileName);

    return getChatWindow(group.id, { fileName, limit: 20, isGroup: true });
  });
}

export async function createNewCharacterChat(avatarOrFolder, options = {}) {
  return withFileMutation(resolveCharacterChatDir(avatarOrFolder).dirPath, async () => {
    const {
      greetingIndex = 0,
      greetingText = null,
      introPortraitUrl = null,
      introTitle = null,
      customFileName = null,
    } = options;
    const { chatFolder, dirPath, card } = resolveCharacterChatDir(avatarOrFolder);
    const settings = readUserSettings();
    const personasMap = settings?.power_user?.personas || {};
    const activePersonaAvatar = settings?.user_avatar || '';
    const userName =
      (activePersonaAvatar && personasMap[activePersonaAvatar]) ||
      settings.username ||
      'User';
    const characterName = card?.name || chatFolder;
    const fileName = customFileName
      ? path.basename(customFileName)
      : formatSillyTavernChatFilename(characterName);
    const filePath = path.join(dirPath, fileName);
    if (fs.existsSync(filePath)) throw new Error('A chat with this filename already exists.');

    const rawIdx = Math.max(0, Number(greetingIndex) || 0);
    const resolvedPortraitUrl =
      (typeof introPortraitUrl === 'string' && introPortraitUrl.trim()) ||
      card?.characterMeta?.introsMeta?.[rawIdx]?.portraitUrl ||
      null;
    const resolvedIntroTitle =
      (typeof introTitle === 'string' && introTitle.trim()) ||
      String(card?.characterMeta?.introsMeta?.[rawIdx]?.title || '').trim() ||
      '';

    const header = {
      chat_metadata: {
        note_prompt: '',
        note_interval: 1,
        note_position: 1,
        note_depth: 4,
        note_role: 0,
        tainted: false,
        timedWorldInfo: { sticky: {}, cooldown: {} },
        integrity: crypto.randomUUID(),
        ...(resolvedPortraitUrl ? { character_portrait_url: resolvedPortraitUrl } : {}),
        ...(resolvedIntroTitle
          ? {
              intro_title: resolvedIntroTitle,
              chat_title: resolvedIntroTitle,
              timeline_title: resolvedIntroTitle,
            }
          : {}),
      },
      user_name: userName,
      character_name: characterName,
    };

    const messages = [];
    if (card) {
      const rawGreetings = [
        String(card.first_mes ?? ''),
        ...(Array.isArray(card.alternate_greetings)
          ? card.alternate_greetings.map((g) => String(g ?? ''))
          : []),
      ];

      const customText = typeof greetingText === 'string' ? greetingText : null;
      if (customText !== null && customText.trim().length > 0 && rawIdx >= rawGreetings.length) {
        const sendDate = formatSillyTavernSendDate();
        messages.push({
          name: characterName,
          is_user: false,
          is_system: false,
          send_date: sendDate,
          mes: customText,
          swipes: [customText],
          swipe_id: 0,
          swipe_info: [{ send_date: sendDate, extra: { bias: null } }],
          extra: {
            bias: null,
            token_count: estimateTokenCount(customText),
          },
        });
      } else {
        const indexedGreetings = rawGreetings
          .map((text, idx) => ({ text, idx }))
          .filter((entry) => entry.text.trim().length > 0);

        if (indexedGreetings.length > 0) {
          const matchedPos = indexedGreetings.findIndex((entry) => entry.idx === rawIdx);
          const safeSwipePos =
            matchedPos >= 0
              ? matchedPos
              : Math.min(rawIdx, indexedGreetings.length - 1);
          const allGreetings = indexedGreetings.map((entry) => entry.text);
          const activeText =
            customText !== null && customText.trim().length > 0
              ? customText
              : allGreetings[safeSwipePos];
          if (customText !== null && customText.trim().length > 0) {
            allGreetings[safeSwipePos] = customText;
          }
          const sendDate = formatSillyTavernSendDate();
          messages.push({
            name: characterName,
            is_user: false,
            is_system: false,
            send_date: sendDate,
            mes: activeText,
            swipes: allGreetings,
            swipe_id: safeSwipePos,
            swipe_info: allGreetings.map(() => ({
              send_date: sendDate,
              extra: { bias: null },
            })),
            extra: {
              bias: null,
              token_count: estimateTokenCount(activeText),
            },
          });
        }
      }
    }

    await writeParsedJsonlChat(filePath, header, messages);
    return getChatWindow(avatarOrFolder, { fileName, limit: 20 });
  });
}

/**
 * Creates a new branch (fork) from an existing `.jsonl` chat file.
 * Names the new file `<base> - Branch #<N>.jsonl` using the lowest unused N >= 1.
 * When `options.upToMessageIndex` is provided, keeps messages `0..upToMessageIndex`
 * inclusive and trims everything after it in the newly created branch.
 */
export async function branchCharacterChat(avatarOrFolder, sourceFileName, options = {}) {
  const isGroup = Boolean(options?.isGroup);
  const lockDir = isGroup ? GROUP_CHATS_DIR : resolveCharacterChatDir(avatarOrFolder).dirPath;
  return withFileMutation(lockDir, () => withChatMutation(resolveChatFilePath(avatarOrFolder, sourceFileName, isGroup).filePath, async () => {
    const { upToMessageIndex = null } = options || {};
    const dirPath = isGroup ? GROUP_CHATS_DIR : resolveCharacterChatDir(avatarOrFolder).dirPath;
    const { fileName: resolvedSource, filePath: sourcePath } = resolveChatFilePath(
      avatarOrFolder,
      sourceFileName,
      isGroup,
    );

    const parsed = readParsedJsonlChat(sourcePath);
    if (!parsed) {
      throw new Error(`Source chat "${resolvedSource}" not found`);
    }

    const sourceStem = resolvedSource.replace(/\.jsonl$/i, '');
    let baseStem = sourceStem
      .replace(/\s*-\s*Branch\s*#\d+$/i, '')
      .replace(/^Branch\s*#\d+\s*-\s*/i, '')
      .trim();
    if (!baseStem) {
      baseStem = sourceStem;
    }

    const existingFiles = new Set(
      fs.existsSync(dirPath)
        ? fs
            .readdirSync(dirPath, { withFileTypes: true })
            .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.jsonl'))
            .map((e) => e.name.toLowerCase())
        : [],
    );

    let branchNum = 1;
    let newFileName = `${baseStem} - Branch #${branchNum}.jsonl`;
    while (existingFiles.has(newFileName.toLowerCase())) {
      branchNum += 1;
      newFileName = `${baseStem} - Branch #${branchNum}.jsonl`;
    }

    const totalCount = parsed.messages.length;
    const hasCutoff =
      upToMessageIndex !== null &&
      upToMessageIndex !== undefined &&
      Number.isFinite(Number(upToMessageIndex));
    const forkMesIdx =
      totalCount === 0
        ? 0
        : hasCutoff
          ? Math.max(0, Math.min(Math.trunc(Number(upToMessageIndex)), totalCount - 1))
          : totalCount - 1;

    const sourceSlice =
      totalCount === 0 ? [] : parsed.messages.slice(0, forkMesIdx + 1);

    const {
      chat_title: _dropParentChatTitle,
      timeline_title: _dropParentTimelineTitle,
      ...inheritedChatMetadata
    } = parsed.header?.chat_metadata || {};

    const newFilePath = path.join(dirPath, newFileName);
    const newHeader = {
      ...(parsed.header || {}),
      chat_metadata: {
        ...inheritedChatMetadata,
        main_chat: sourceStem,
        bbFork: {
          parent: sourceStem,
          mesId: forkMesIdx,
        },
        integrity: crypto.randomUUID(),
      },
    };

    const clonedMessages = sourceSlice.map((m) => structuredClone(m));
    await writeParsedJsonlChat(newFilePath, newHeader, clonedMessages);
    if (isGroup) {
      await registerGroupChatFile(avatarOrFolder, newFileName);
    }

    return getChatWindow(avatarOrFolder, { fileName: newFileName, limit: 20, isGroup });
  }));
}

/**
 * Deletes one or more `.jsonl` chat files for a character (saving a backup first).
 */
export async function deleteCharacterChatFiles(avatarOrFolder, fileNames = [], { isGroup = false } = {}) {
  const targets = Array.isArray(fileNames) ? fileNames : [fileNames];
  const uniqueNames = Array.from(
    new Set(
      targets
        .map((n) => path.basename(String(n || '').trim()))
        .filter((n) => n && n.toLowerCase().endsWith('.jsonl')),
    ),
  );

  if (uniqueNames.length === 0) {
    throw new Error('At least one valid .jsonl chat file is required');
  }

  const { chatFolder, dirPath } = isGroup
    ? { chatFolder: 'group chats', dirPath: GROUP_CHATS_DIR }
    : resolveCharacterChatDir(avatarOrFolder);
  const deleted = [];

  for (const name of uniqueNames) {
    const filePath = path.join(dirPath, name);
    await withChatMutation(filePath, async () => {
    if (!fs.existsSync(filePath)) return;
    await ensureChatBackup(filePath, chatFolder, true);
    fs.unlinkSync(filePath);
    invalidateChatFileCache(filePath);
    clearChatBackupTimestamp(filePath);
    deleted.push(name);
    });
  }

  const remaining = fs.existsSync(dirPath)
    ? fs
        .readdirSync(dirPath, { withFileTypes: true })
        .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.jsonl')).length
    : 0;

  return {
    chatFolder,
    deleted,
    deletedCount: deleted.length,
    remainingChatsCount: remaining,
  };
}

/**
 * Deletes every `.jsonl` chat file inside a character's chat directory (creating rotating
 * backups first) and invalidates both chat and card summary caches.
 */
export async function deleteAllCharacterChats(avatarOrFolder) {
  const { chatFolder, dirPath } = resolveCharacterChatDir(avatarOrFolder);
  if (!fs.existsSync(dirPath)) {
    return {
      chatFolder,
      deleted: [],
      deletedCount: 0,
      remainingChatsCount: 0,
    };
  }

  const allJsonlNames = fs
    .readdirSync(dirPath, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.jsonl'))
    .map((e) => e.name);

  if (allJsonlNames.length === 0) {
    return {
      chatFolder,
      deleted: [],
      deletedCount: 0,
      remainingChatsCount: 0,
    };
  }

  const result = await deleteCharacterChatFiles(avatarOrFolder, allJsonlNames);
  invalidateCardStoreCaches();
  return result;
}

/**
 * Updates `header.chat_metadata` inside a `.jsonl` chat file (e.g. `world_info`, `persona`).
 */
export async function patchChatMetadata(
  avatarOrFolder,
  fileName,
  metadataPatch = {},
  isGroup = false,
) {
  return withChatMutation(resolveChatFilePath(avatarOrFolder, fileName, isGroup).filePath, async () => {
    const { chatFolder, filePath } = resolveChatFilePath(
      avatarOrFolder,
      fileName,
      isGroup,
    );
    const parsed = readParsedJsonlChat(filePath);
    if (!parsed) {
      throw new Error('Chat file not found');
    }

    const nextChatMeta = {
      ...(parsed.header?.chat_metadata || {}),
      ...(metadataPatch || {}),
    };
    Object.keys(nextChatMeta).forEach((k) => {
      if (nextChatMeta[k] === null) delete nextChatMeta[k];
    });

    const nextHeader = {
      ...(parsed.header || {}),
      chat_metadata: nextChatMeta,
    };

    await writeParsedJsonlChat(filePath, nextHeader, parsed.messages);
    invalidateChatSummaryFileCache(filePath);

    return {
      chatFolder,
      fileName,
      chatMetadata: nextChatMeta,
    };
  });
}

/**
 * Replaces the active user persona across an existing `.jsonl` chat:
 * updates `header.user_name`, `header.chat_metadata.persona`, and every user message's
 * `name` + `force_avatar`, creating a safety backup beforehand.
 */
export async function replacePersonaInChat(
  avatarOrFolder,
  fileName,
  { personaAvatar, personaName, isGroup = false } = {},
) {
  return withChatMutation(resolveChatFilePath(avatarOrFolder, fileName, isGroup).filePath, async () => {
    const safePersonaAvatar = path.basename(String(personaAvatar || '').trim());
    if (!safePersonaAvatar) {
      throw new Error('Target personaAvatar is required');
    }

    const settings = readUserSettings();
    const personasMap = settings?.power_user?.personas || {};
    const resolvedPersonaName =
      String(personaName || '').trim() ||
      personasMap[safePersonaAvatar] ||
      safePersonaAvatar.replace(/\.(png|jpg|jpeg|webp)$/i, '') ||
      'User';

    const { chatFolder, filePath } = resolveChatFilePath(
      avatarOrFolder,
      fileName,
      isGroup,
    );
    const parsed = readParsedJsonlChat(filePath);
    if (!parsed) {
      throw new Error('Chat file not found');
    }

    await ensureChatBackup(filePath, chatFolder, true);

    let updatedUserMessages = 0;
    for (const msg of parsed.messages) {
      if (msg && msg.is_user) {
        msg.name = resolvedPersonaName;
        msg.force_avatar = `User Avatars/${safePersonaAvatar}`;
        updatedUserMessages += 1;
      }
    }

    const nextChatMeta = {
      ...(parsed.header?.chat_metadata || {}),
    };
    if (updatedUserMessages > 0) {
      nextChatMeta.persona = safePersonaAvatar;
    } else {
      delete nextChatMeta.persona;
    }

    const nextHeader = {
      ...(parsed.header || {}),
      user_name: resolvedPersonaName,
      chat_metadata: nextChatMeta,
    };

    await writeParsedJsonlChat(filePath, nextHeader, parsed.messages);
    invalidateChatSummaryFileCache(filePath);

    const windowData = getChatWindow(avatarOrFolder, {
      fileName,
      limit: 20,
      isGroup,
    });

    return {
      updatedUserMessages,
      ...windowData,
    };
  });
}







