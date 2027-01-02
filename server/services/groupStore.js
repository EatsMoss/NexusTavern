import fs from 'node:fs';
import path from 'node:path';
import { safeWriteFileAtomic as writeFileAtomic } from '../utils/safeWriteFile.js';
import { readStoredJson, assertStoredFileReadable } from '../utils/storedJson.js';
import { withFileMutation, withFileMutations } from '../utils/fileMutation.js';
import { backupFileSync } from '../utils/fileBackup.js';
import { DEFAULT_USER_DIR } from '../utils/paths.js';
import {
  DEFAULT_GROUP_SYSTEM_PROMPT,
  formatGroupName,
  normalizeGroupPromptSettings,
} from '../../src/core/groups/groupPromptModel.js';
import { getFullCharacterCard } from './cardStore.js';

export const GROUPS_DIR = path.join(DEFAULT_USER_DIR, 'groups');
export const GROUP_CHATS_DIR = path.join(DEFAULT_USER_DIR, 'group chats');

/**
 * SillyTavern keeps group definitions as one JSON file per group inside
 * `data/default-user/groups/` (`<name>.json`). The GROUP CHATS tab of the
 * character gallery lists these files, so this store only reads them.
 */

function readGroupFile(fileName) {
  const fullPath = path.join(GROUPS_DIR, fileName);
  try {
    const stat = fs.statSync(fullPath);
    const raw = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
    const members = Array.isArray(raw.members) ? raw.members.map(String) : [];
    const disabledMembers = Array.isArray(raw.disabled_members)
      ? raw.disabled_members.map(String)
      : [];

    const promptSettings = normalizeGroupPromptSettings(raw);
    const scenarioAvatar = promptSettings.scenarioCard ? path.basename(promptSettings.scenarioCard) : '';
    const scenarioHasPng =
      Boolean(scenarioAvatar) &&
      scenarioAvatar.toLowerCase().endsWith('.png') &&
      fs.existsSync(path.join(DEFAULT_USER_DIR, 'characters', scenarioAvatar));

    const leadMember = members[0] ? path.basename(members[0]) : '';
    const leadHasPng =
      Boolean(leadMember) &&
      leadMember.toLowerCase().endsWith('.png') &&
      fs.existsSync(path.join(DEFAULT_USER_DIR, 'characters', leadMember));
    const displayAvatar = scenarioHasPng ? scenarioAvatar : leadHasPng ? leadMember : '';

    const dateAdded =
      Number(raw.date_added || 0) ||
      Number(stat.birthtimeMs || stat.mtimeMs || 0);

    const chatIds = Array.from(
      new Set(
        [
          ...(Array.isArray(raw.chats) ? raw.chats : []),
          raw.chat_id,
        ]
          .map((x) => String(x || '').trim())
          .filter(Boolean),
      ),
    );

    let chatsCount = 0;
    let latestChatMtimeMs = 0;
    let latestMessageAtMs = 0;
    let latestChatMessageCount = 0;

    if (chatIds.length > 0 && fs.existsSync(GROUP_CHATS_DIR)) {
      for (const cid of chatIds) {
        const chatPath = path.join(GROUP_CHATS_DIR, `${path.basename(cid)}.jsonl`);
        try {
          const chatStat = fs.statSync(chatPath);
          if (!chatStat.isFile()) continue;
          chatsCount += 1;
          if (chatStat.mtimeMs > latestChatMtimeMs) {
            latestChatMtimeMs = chatStat.mtimeMs;
          }
          if (chatStat.size > 2) {
            const lines = fs
              .readFileSync(chatPath, 'utf8')
              .split(/\r?\n/)
              .filter((ln) => ln.trim().length > 0);
            let hasHeaderLine = false;
            if (lines.length > 0) {
              try {
                const first = JSON.parse(lines[0]);
                hasHeaderLine = Boolean(
                  first &&
                    typeof first === 'object' &&
                    (first.chat_metadata !== undefined ||
                      (first.user_name !== undefined && first.mes === undefined)),
                );
              } catch {
                hasHeaderLine = false;
              }
            }
            const msgCount = Math.max(0, lines.length - (hasHeaderLine ? 1 : 0));
            if (msgCount > 0 && chatStat.mtimeMs >= latestMessageAtMs) {
              latestMessageAtMs = chatStat.mtimeMs;
              latestChatMessageCount = msgCount;
            }
          }
        } catch {
          // ignore missing/unreadable group chat file
        }
      }
    }

    return {
      id: path.basename(fileName, '.json'),
      fileName,
      name: String(raw.name || path.basename(fileName, '.json')),
      members,
      disabledMembers,
      memberCount: members.filter((m) => !disabledMembers.includes(m)).length,
      fav: Boolean(raw.fav),
      chatId: String(raw.chat_id || ''),
      chats: chatIds,
      chatsCount,
      dateAdded,
      latestChatMtime: latestChatMtimeMs > 0 ? new Date(latestChatMtimeMs).toISOString() : null,
      latestChatLastMessageAt:
        latestMessageAtMs > 0 ? new Date(latestMessageAtMs).toISOString() : null,
      latestChatMessageCount,
      activationStrategy: Number(raw.activation_strategy ?? 0),
      allowSelfResponses: Boolean(raw.allow_self_responses),
      generationMode: Number(raw.generation_mode ?? 0),
      scenarioCard: scenarioAvatar,
      lorebook: promptSettings.lorebook,
      customName: promptSettings.customName,
      scenarioOverride: promptSettings.scenarioOverride,
      subprompts: promptSettings.subprompts,
      excludeExamples: promptSettings.excludeExamples,
      systemPromptEnabled: promptSettings.systemPromptEnabled,
      systemPrompt: promptSettings.systemPrompt,
      joinPrefix: promptSettings.joinPrefix,
      joinSuffix: promptSettings.joinSuffix,
      scenarioThumbnailUrl: scenarioHasPng
        ? `/api/thumbnails/avatar/${encodeURIComponent(scenarioAvatar)}`
        : null,
      scenarioAvatarUrl: scenarioHasPng
        ? `/user-data/characters/${encodeURIComponent(scenarioAvatar)}`
        : null,
      thumbnailUrl: displayAvatar
        ? `/api/thumbnails/avatar/${encodeURIComponent(displayAvatar)}`
        : null,
      avatarUrl: displayAvatar
        ? `/user-data/characters/${encodeURIComponent(displayAvatar)}`
        : null,
    };
  } catch {
    return null;
  }
}

/**
 * Lists every group definition with its member roster.
 */
export function listGroups() {
  if (!fs.existsSync(GROUPS_DIR)) {
    return [];
  }

  const groups = fs
    .readdirSync(GROUPS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.json'))
    .map((entry) => readGroupFile(entry.name))
    .filter(Boolean);

  groups.sort((a, b) => {
    if (a.fav !== b.fav) return a.fav ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  return groups;
}

/**
 * Returns one group by its id (the file name without the `.json` extension).
 */
export function getGroupById(groupId) {
  const safeName = path.basename(String(groupId || ''));
  if (!safeName) return null;
  const fileName = `${safeName}.json`;
  if (!fs.existsSync(path.join(GROUPS_DIR, fileName))) return null;
  return readGroupFile(fileName);
}

/**
 * Returns SillyTavern `past_metadata[chatId]` for a group chat if present inside
 * `data/default-user/groups/<groupId>.json`. Used as fallback metadata for ST group
 * chats that do not carry a line-0 `chat_metadata` header.
 */
export function getGroupPastChatMetadata(groupId, chatFileName) {
  const safeId = path.basename(String(groupId || '')).replace(/\.json$/i, '');
  const chatId = path.basename(String(chatFileName || '')).replace(/\.jsonl$/i, '').trim();
  if (!safeId || !chatId) return null;
  const fullPath = path.join(GROUPS_DIR, `${safeId}.json`);
  if (!fs.existsSync(fullPath)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
    const past = raw?.past_metadata;
    if (!past || typeof past !== 'object') return null;
    const entry = past[chatId] || past[`${chatId}.jsonl`];
    return entry && typeof entry === 'object' && !Array.isArray(entry) ? entry : null;
  } catch {
    return null;
  }
}

function resolveAutoGroupName(scenarioAvatar, memberAvatars = []) {
  const scenarioCard = scenarioAvatar ? getFullCharacterCard(scenarioAvatar) : null;
  const scenarioName = scenarioCard?.name || (scenarioAvatar ? scenarioAvatar.replace(/\.[^.]+$/, '') : '');
  const memberNames = (Array.isArray(memberAvatars) ? memberAvatars : []).map((avatar) => {
    const card = getFullCharacterCard(avatar);
    return card?.name || String(avatar || '').replace(/\.[^.]+$/, '');
  });
  return formatGroupName({ scenarioName, memberNames });
}

/**
 * Creates a new SillyTavern-compatible group definition inside `data/default-user/groups/`.
 */
export async function createGroup({ name, members = [], scenarioCard = '', lorebook = '', fav = false } = {}) {
  const cleanScenario = scenarioCard ? path.basename(String(scenarioCard).trim()) : '';
  const cleanLorebook = String(lorebook || '').trim();
  const cleanMembers = Array.from(
    new Set(
      (Array.isArray(members) ? members : [])
        .map((m) => path.basename(String(m || '').trim()))
        .filter((m) => Boolean(m) && m !== cleanScenario),
    ),
  );
  if (cleanMembers.length === 0 && !cleanScenario) {
    throw new Error('At least one character member is required to create a group');
  }

  fs.mkdirSync(GROUPS_DIR, { recursive: true });
  const now = Date.now();
  const groupId = String(now);
  const chatId = `${now}`;
  const explicitName = String(name || '').trim();
  const autoName = resolveAutoGroupName(cleanScenario, cleanMembers);
  const isCustomName = Boolean(explicitName && explicitName !== autoName && !/^Group:\s/i.test(explicitName));
  const groupName = isCustomName ? explicitName : autoName;

  const rawPayload = {
    id: groupId,
    name: groupName,
    members: cleanMembers,
    disabled_members: [],
    scenario_card: cleanScenario,
    world: cleanLorebook,
    bb_custom_name: isCustomName,
    avatar_url: '',
    allow_self_responses: false,
    activation_strategy: 0,
    generation_mode: 0,
    fav: Boolean(fav),
    chat_id: chatId,
    chats: [chatId],
    date_added: now,
    past_metadata: {},
    scenario_override: '',
    bb_subprompts: true,
    bb_exclude_examples: false,
    bb_group_system_prompt_enabled: true,
    bb_group_system_prompt: DEFAULT_GROUP_SYSTEM_PROMPT,
  };

  const fileName = `${groupId}.json`;
  await writeFileAtomic(
    path.join(GROUPS_DIR, fileName),
    JSON.stringify(rawPayload, null, 2),
    'utf8',
  );

  return readGroupFile(fileName);
}

/**
 * Updates an existing group's roster, disabled members, name, or reply/generation settings.
 */
export async function updateGroup(groupId, patch = {}) {
  return withFileMutation(path.join(GROUPS_DIR, `${path.basename(String(groupId || '')).replace(/\.json$/i, '')}.json`), async () => {
    const safeId = path.basename(String(groupId || '')).replace(/\.json$/i, '');
    if (!safeId) {
      throw new Error('Group ID is required');
    }
    const fileName = `${safeId}.json`;
    const fullPath = path.join(GROUPS_DIR, fileName);
    if (!fs.existsSync(fullPath)) {
      throw new Error(`Group not found: ${safeId}`);
    }

    const raw = readStoredJson(fullPath);

    let rosterOrScenarioChanged = false;
    if (typeof patch.name === 'string' && patch.name.trim()) {
      raw.name = patch.name.trim();
      raw.bb_custom_name = patch.customName !== undefined ? Boolean(patch.customName) : true;
    } else if (patch.customName === false) {
      raw.bb_custom_name = false;
      rosterOrScenarioChanged = true;
    }
    if (patch.scenarioCard !== undefined) {
      raw.scenario_card = patch.scenarioCard ? path.basename(String(patch.scenarioCard).trim()) : '';
      if (raw.scenario_card && Array.isArray(raw.members)) {
        raw.members = raw.members.filter((m) => m !== raw.scenario_card);
      }
      rosterOrScenarioChanged = true;
    }
    if (Array.isArray(patch.members)) {
      const scen = String(raw.scenario_card || '').trim();
      raw.members = Array.from(
        new Set(
          patch.members
            .map((m) => path.basename(String(m || '').trim()))
            .filter((m) => Boolean(m) && m !== scen),
        ),
      );
      rosterOrScenarioChanged = true;
    }
    if (rosterOrScenarioChanged && !raw.bb_custom_name) {
      raw.name = resolveAutoGroupName(raw.scenario_card || '', raw.members || []);
    }
    if (Array.isArray(patch.disabledMembers)) {
      raw.disabled_members = Array.from(
        new Set(
          patch.disabledMembers
            .map((m) => path.basename(String(m || '').trim()))
            .filter(Boolean),
        ),
      );
    }
    if (patch.fav !== undefined) {
      raw.fav = Boolean(patch.fav);
    }
    if (patch.activationStrategy !== undefined) {
      raw.activation_strategy = Number(patch.activationStrategy);
    }
    if (patch.generationMode !== undefined) {
      raw.generation_mode = Number(patch.generationMode);
    }
    if (patch.allowSelfResponses !== undefined) {
      raw.allow_self_responses = Boolean(patch.allowSelfResponses);
    }
    if (patch.joinPrefix !== undefined) {
      raw.generation_mode_join_prefix = String(patch.joinPrefix);
    }
    if (patch.joinSuffix !== undefined) {
      raw.generation_mode_join_suffix = String(patch.joinSuffix);
    }
    if (patch.autoModeDelay !== undefined) {
      raw.auto_mode_delay = Math.max(1, Number(patch.autoModeDelay) || 5);
    }
    if (patch.scenarioOverride !== undefined) {
      raw.scenario_override = String(patch.scenarioOverride ?? '');
    }
    if (patch.lorebook !== undefined || patch.world !== undefined) {
      raw.world = String(patch.lorebook ?? patch.world ?? '').trim();
    }
    if (patch.subprompts !== undefined) {
      raw.bb_subprompts = Boolean(patch.subprompts);
    }
    if (patch.excludeExamples !== undefined) {
      raw.bb_exclude_examples = Boolean(patch.excludeExamples);
    }
    if (patch.systemPromptEnabled !== undefined) {
      raw.bb_group_system_prompt_enabled = Boolean(patch.systemPromptEnabled);
    }
    if (patch.systemPrompt !== undefined) {
      raw.bb_group_system_prompt = String(patch.systemPrompt ?? '');
    }
    if (typeof patch.chatId === 'string' && patch.chatId.trim()) {
      const cleanChatId = path.basename(patch.chatId.trim()).replace(/\.jsonl$/i, '');
      raw.chat_id = cleanChatId;
      const existing = Array.isArray(raw.chats) ? raw.chats.map((x) => String(x || '').trim()).filter(Boolean) : [];
      if (!existing.includes(cleanChatId)) existing.push(cleanChatId);
      raw.chats = existing;
    }

    await writeFileAtomic(fullPath, JSON.stringify(raw, null, 2), 'utf8');
    return readGroupFile(fileName);
  });
}

/**
 * Registers a `.jsonl` chat file inside a group's `chats` array and updates `chat_id`.
 */
export async function registerGroupChatFile(groupId, fileName) {
  const safeId = path.basename(String(groupId || '')).replace(/\.json$/i, '');
  const chatId = path.basename(String(fileName || '')).replace(/\.jsonl$/i, '').trim();
  if (!safeId || !chatId) return null;
  const fullPath = path.join(GROUPS_DIR, `${safeId}.json`);
  if (!fs.existsSync(fullPath)) return null;
  return updateGroup(safeId, { chatId });
}

/**
 * Deletes group JSON files and optionally their `.jsonl` group chat histories.
 */
export async function deleteGroups(groupIds = [], { deleteChats = true } = {}) {
  const deleted = [];
  for (const rawId of groupIds || []) {
    const safeId = path.basename(String(rawId || '')).replace(/\.json$/i, '');
    if (!safeId) continue;
    const filePath = path.join(GROUPS_DIR, `${safeId}.json`);
    await withFileMutation(filePath, async () => {
      if (!fs.existsSync(filePath)) return;

      const groupData = readStoredJson(filePath);
      backupFileSync(filePath, { force: true });

      if (deleteChats && groupData && fs.existsSync(GROUP_CHATS_DIR)) {
        const chatIds = new Set(
          [
            ...(Array.isArray(groupData.chats) ? groupData.chats : []),
            groupData.chat_id,
          ]
            .map((x) => String(x || '').trim())
            .filter(Boolean),
        );
        const chatFiles = [...chatIds].map((cid) => path.join(GROUP_CHATS_DIR, `${path.basename(cid)}.jsonl`));
        await withFileMutations(chatFiles, async () => {
          for (const chatPath of chatFiles) assertStoredFileReadable(chatPath);
          for (const chatPath of chatFiles) backupFileSync(chatPath, { force: true });
          for (const chatPath of chatFiles) fs.rmSync(chatPath, { force: true });
        });
      }
      fs.rmSync(filePath, { force: true });
      deleted.push(safeId);
    });
  }

  return { deleted, count: deleted.length };
}

