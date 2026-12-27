import fs from 'node:fs';
import { withChatFilesMutation } from './chatMutationQueue.js';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  resolveCharacterChatDir,
  readParsedJsonlChat,
  writeParsedJsonlChat,
  listCharacterChats,
  invalidateChatSummaryFileCache,
} from './chatJsonlCodec.js';
import { deleteCharacterChatFiles } from './chatMutations.js';
import { ensureChatBackup } from './chatAttachmentsAndBackups.js';
import {
  serializeCanonicalChatMessages,
  planDuplicateBranchRemoval,
  countSharedMessagePrefix,
  inspectDeadEndCandidates,
  filterDeadEndCandidates,
} from '../../src/core/chats/timelineOperations.js';
import { buildTimelineForest } from '../../src/core/chats/timelineForest.js';

/**
 * Scans a character's `.jsonl` chats for 100%-identical duplicate branches/chats.
 * - When `dryRun === true`, returns the inspection plan without touching disk.
 * - When `dryRun === false`, safely reparents any surviving child branches away from
 *   deleted duplicates, saves rotating backups, deletes duplicate `.jsonl` files,
 *   and returns the refreshed chat list.
 */
export async function deduplicateCharacterChats(
  avatarOrFolder,
  { dryRun = false, rootFile = null, activeChatFile = '' } = {},
) {
  return withChatFilesMutation(resolveCharacterChatDir(avatarOrFolder).dirPath, async () => {
    const { chatFolder, dirPath } = resolveCharacterChatDir(avatarOrFolder);
    const listed = listCharacterChats(avatarOrFolder, { offset: 0, limit: null });
    const summaries = Array.isArray(listed?.chats) ? listed.chats : [];

    if (summaries.length < 2 || !fs.existsSync(dirPath)) {
      return {
        chatFolder,
        dryRun: Boolean(dryRun),
        duplicateCount: 0,
        duplicateGroups: [],
        deleted: [],
        reparentedCount: 0,
        replacementActiveFile: activeChatFile || '',
        totalChats: summaries.length,
        chats: summaries,
      };
    }

    const entriesWithSig = [];
    for (const summary of summaries) {
      const fullPath = path.join(dirPath, summary.fileName);
      const parsed = readParsedJsonlChat(fullPath);
      if (!parsed) continue;
      const canonical = serializeCanonicalChatMessages(parsed.messages);
      const signature = crypto.createHash('sha256').update(canonical).digest('hex');
      entriesWithSig.push({
        ...summary,
        signature,
      });
    }

    const plan = planDuplicateBranchRemoval(entriesWithSig, {
      scopeRootFile: rootFile || null,
      activeChatFile: activeChatFile || '',
    });

    if (dryRun || plan.filesToDelete.length === 0) {
      return {
        chatFolder,
        dryRun: Boolean(dryRun),
        duplicateCount: plan.filesToDelete.length,
        duplicateGroups: plan.duplicateGroups,
        filesToDelete: plan.filesToDelete,
        reparents: plan.reparents,
        deleted: [],
        reparentedCount: 0,
        replacementActiveFile: plan.replacementActiveFile,
        totalChats: summaries.length,
        chats: summaries,
      };
    }

    // 1. Reparent surviving children BEFORE unlinking duplicate parents
    let reparentedCount = 0;
    for (const rep of plan.reparents) {
      const childPath = path.join(dirPath, rep.fileName);
      const parsedChild = readParsedJsonlChat(childPath);
      if (!parsedChild) continue;

      await ensureChatBackup(childPath, chatFolder, false);

      const newParentStem = rep.newParentFile.replace(/\.jsonl$/i, '');
      const prevMeta = parsedChild.header?.chat_metadata || {};
      const nextMeta = {
        ...prevMeta,
        main_chat: newParentStem,
        ...(prevMeta.bbFork && typeof prevMeta.bbFork === 'object'
          ? {
              bbFork: {
                ...prevMeta.bbFork,
                parent: newParentStem,
              },
            }
          : {}),
      };
      const nextHeader = {
        ...(parsedChild.header || {}),
        chat_metadata: nextMeta,
      };

      await writeParsedJsonlChat(childPath, nextHeader, parsedChild.messages);
      invalidateChatSummaryFileCache(childPath);
      reparentedCount += 1;
    }

    // 2. Delete the duplicate `.jsonl` files (automatically creates rotating backups)
    const delRes = await deleteCharacterChatFiles(avatarOrFolder, plan.filesToDelete);

    // 3. Re-list fresh chat summaries
    const refreshed = listCharacterChats(avatarOrFolder, { offset: 0, limit: null });

    return {
      chatFolder,
      dryRun: false,
      duplicateCount: delRes.deletedCount,
      duplicateGroups: plan.duplicateGroups,
      deleted: delRes.deleted,
      reparentedCount,
      replacementActiveFile: plan.replacementActiveFile,
      totalChats: refreshed.totalChats,
      chats: refreshed.chats,
    };
  });
}

/**
 * Inspects (`dryRun: true`) or deletes (`dryRun: false`) abandoned dead-end leaf branches.
 * Computes exact `computedNewMessages` from actual parent-child message prefix comparison
 * when `forkMesId` metadata is absent on legacy SillyTavern branches.
 */
export async function cleanDeadEndCharacterChats(
  avatarOrFolder,
  {
    dryRun = true,
    rootFile = null,
    activeChatFile = '',
    maxNewMessages = 2,
    minAgeDays = 7,
    filesToDelete = null,
  } = {},
) {
  return withChatFilesMutation(resolveCharacterChatDir(avatarOrFolder).dirPath, async () => {
    const { chatFolder, dirPath } = resolveCharacterChatDir(avatarOrFolder);
    const listed = listCharacterChats(avatarOrFolder, { offset: 0, limit: null });
    const summaries = Array.isArray(listed?.chats) ? listed.chats : [];

    if (summaries.length === 0 || !fs.existsSync(dirPath)) {
      return {
        chatFolder,
        dryRun: Boolean(dryRun),
        candidates: [],
        matchedCount: 0,
        deleted: [],
        deletedCount: 0,
        totalChats: summaries.length,
        chats: summaries,
      };
    }

    if (!dryRun && Array.isArray(filesToDelete)) {
      const safeTargets = filesToDelete.filter(
        (f) => f && f !== activeChatFile,
      );
      if (safeTargets.length === 0) {
        return {
          chatFolder,
          dryRun: false,
          deleted: [],
          deletedCount: 0,
          totalChats: summaries.length,
          chats: summaries,
        };
      }
      const delRes = await deleteCharacterChatFiles(avatarOrFolder, safeTargets);
      const refreshed = listCharacterChats(avatarOrFolder, { offset: 0, limit: null });
      return {
        chatFolder,
        dryRun: false,
        deleted: delRes.deleted,
        deletedCount: delRes.deletedCount,
        totalChats: refreshed.totalChats,
        chats: refreshed.chats,
      };
    }

    // Build forest first so we only parse `.jsonl` bodies for leaf nodes and their parents
    const preliminaryForest = buildTimelineForest(summaries);
    const parsedByFile = new Map();
    const readCachedMessages = (fileName) => {
      if (!fileName) return null;
      if (parsedByFile.has(fileName)) return parsedByFile.get(fileName);
      const fullPath = path.join(dirPath, fileName);
      const parsed = readParsedJsonlChat(fullPath);
      const msgs = parsed?.messages || null;
      parsedByFile.set(fileName, msgs);
      return msgs;
    };

    const enrichedEntries = summaries.map((summary) => {
      const node = preliminaryForest.byFile.get(summary.fileName);
      if (!node || !node.isLeaf) return summary;

      let computedNewMessages = undefined;
      if (node.parentFile) {
        if (Number.isFinite(node.forkMesId) && node.forkMesId >= 0) {
          computedNewMessages = Math.max(
            0,
            Number(node.messageCount || 0) - (Number(node.forkMesId) + 1),
          );
        } else {
          const childMsgs = readCachedMessages(node.fileName);
          const parentMsgs = readCachedMessages(node.parentFile);
          if (childMsgs && parentMsgs) {
            const shared = countSharedMessagePrefix(parentMsgs, childMsgs);
            computedNewMessages = Math.max(0, childMsgs.length - shared);
          }
        }
      } else {
        const msgs = readCachedMessages(node.fileName);
        if (msgs) {
          const hasUser = msgs.some((m) => m && m.is_user);
          computedNewMessages = hasUser ? Math.max(0, msgs.length - 1) : 0;
        }
      }

      return {
        ...summary,
        ...(computedNewMessages !== undefined ? { computedNewMessages } : {}),
      };
    });

    const candidates = inspectDeadEndCandidates(enrichedEntries, {
      scopeRootFile: rootFile || null,
      activeChatFile: activeChatFile || '',
      nowMs: Date.now(),
    });

    const matched = filterDeadEndCandidates(candidates, {
      maxNewMessages,
      minAgeDays,
    });

    if (dryRun) {
      return {
        chatFolder,
        dryRun: true,
        candidates,
        matchedFiles: matched.map((m) => m.fileName),
        matchedCount: matched.length,
        deleted: [],
        deletedCount: 0,
        totalChats: summaries.length,
        chats: summaries,
      };
    }

    if (matched.length === 0) {
      return {
        chatFolder,
        dryRun: false,
        candidates,
        matchedCount: 0,
        deleted: [],
        deletedCount: 0,
        totalChats: summaries.length,
        chats: summaries,
      };
    }

    const delRes = await deleteCharacterChatFiles(
      avatarOrFolder,
      matched.map((m) => m.fileName),
    );
    const refreshed = listCharacterChats(avatarOrFolder, { offset: 0, limit: null });

    return {
      chatFolder,
      dryRun: false,
      candidates,
      matchedCount: matched.length,
      deleted: delRes.deleted,
      deletedCount: delRes.deletedCount,
      totalChats: refreshed.totalChats,
      chats: refreshed.chats,
    };
  });
}
