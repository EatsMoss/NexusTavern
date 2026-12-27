import fs from 'node:fs';
import { withChatFilesMutation } from './chatMutationQueue.js';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { NEXUSTAVERN_LEGACY_BRANCH_BACKUPS_DIR } from '../utils/paths.js';
import { safeWriteFileAtomic, restoreStoredFileAtomic } from '../utils/safeWriteFile.js';
import { invalidateCardStoreCaches } from './cardStore.js';
import {
  resolveCharacterChatDir,
  readParsedJsonlChat,
  writeParsedJsonlChat,
  listCharacterChats,
  invalidateChatFileCache,
  invalidateChatSummaryFileCache,
} from './chatJsonlCodec.js';
import {
  ensureChatBackup,
  clearChatBackupTimestamp,
} from './chatAttachmentsAndBackups.js';
import { chatSwipeContinuationStore } from './chatSwipeContinuationStore.js';
import {
  planLegacyBranchMerge,
  mergeLegacyBranchGroup,
} from '../../src/core/chats/legacyBranchMerger.js';

const SAFE_BATCH_ID_RE = /^batch_[0-9]{10,17}_[a-f0-9]{6,16}$/;

function resolveCharacterBackupDir(chatFolder, backupsRootDir = NEXUSTAVERN_LEGACY_BRANCH_BACKUPS_DIR) {
  const safeFolder = path.basename(String(chatFolder || '').trim());
  if (!safeFolder || safeFolder === '.' || safeFolder === '..') {
    throw new Error('Invalid character chat folder for backup resolution');
  }
  return path.join(backupsRootDir, safeFolder);
}

function resolveBatchDir(chatFolder, batchId, backupsRootDir = NEXUSTAVERN_LEGACY_BRANCH_BACKUPS_DIR) {
  const cleanBatchId = String(batchId || '').trim();
  if (!SAFE_BATCH_ID_RE.test(cleanBatchId)) {
    throw new Error('Invalid legacy branch backup batch ID');
  }
  return path.join(resolveCharacterBackupDir(chatFolder, backupsRootDir), cleanBatchId);
}

function generateBackupBatchId(nowMs = Date.now()) {
  const rand = crypto.randomBytes(4).toString('hex');
  return `batch_${Math.trunc(nowMs)}_${rand}`;
}

async function pruneEmptyBackupParentDirs(characterBackupDir, backupsRootDir) {
  try {
    const remaining = await fsp.readdir(characterBackupDir);
    if (remaining.length === 0) {
      await fsp.rmdir(characterBackupDir);
    }
  } catch {
    // ignore missing or non-empty
  }
  try {
    const rootRemaining = await fsp.readdir(backupsRootDir);
    if (rootRemaining.length === 0) {
      await fsp.rmdir(backupsRootDir);
    }
  } catch {
    // ignore missing or non-empty
  }
}

export function listLegacyBranchBackups(
  avatarOrFolder,
  { backupsRootDir = NEXUSTAVERN_LEGACY_BRANCH_BACKUPS_DIR } = {},
) {
  const { chatFolder } = resolveCharacterChatDir(avatarOrFolder);
  const charBackupDir = resolveCharacterBackupDir(chatFolder, backupsRootDir);
  if (!fs.existsSync(charBackupDir)) {
    return {
      chatFolder,
      totalBatches: 0,
      totalFiles: 0,
      totalBytes: 0,
      batches: [],
    };
  }

  const entries = fs
    .readdirSync(charBackupDir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && SAFE_BATCH_ID_RE.test(e.name));

  const batches = [];
  let totalFiles = 0;
  let totalBytes = 0;

  for (const dirEntry of entries) {
    const batchDir = path.join(charBackupDir, dirEntry.name);
    const manifestPath = path.join(batchDir, 'manifest.json');
    let manifest = null;
    if (fs.existsSync(manifestPath)) {
      try {
        manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      } catch {
        manifest = null;
      }
    }

    const diskJsonlFiles = fs
      .readdirSync(batchDir, { withFileTypes: true })
      .filter((f) => f.isFile() && f.name.toLowerCase().endsWith('.jsonl'));

    if (diskJsonlFiles.length === 0) continue;

    const manifestFilesByName = new Map(
      (Array.isArray(manifest?.files) ? manifest.files : []).map((f) => [f.fileName, f]),
    );

    let batchBytes = 0;
    const files = diskJsonlFiles.map((f) => {
      const full = path.join(batchDir, f.name);
      const st = fs.statSync(full);
      batchBytes += st.size;
      const meta = manifestFilesByName.get(f.name) || null;
      return {
        fileName: f.name,
        role: meta?.role || 'archived',
        mergedInto: meta?.mergedInto || null,
        messageCount: typeof meta?.messageCount === 'number' ? meta.messageCount : null,
        displayTitle: meta?.displayTitle || f.name.replace(/\.jsonl$/i, ''),
        fileSize: st.size,
      };
    });

    files.sort((a, b) => a.fileName.localeCompare(b.fileName));

    const createdAt =
      typeof manifest?.createdAt === 'number' && manifest.createdAt > 0
        ? manifest.createdAt
        : fs.statSync(batchDir).mtimeMs;

    totalFiles += files.length;
    totalBytes += batchBytes;

    batches.push({
      batchId: dirEntry.name,
      chatFolder,
      createdAt,
      createdAtIso: new Date(createdAt).toISOString(),
      groupCount: Number(manifest?.groupCount || 1),
      absorbedFileCount: Number(
        manifest?.absorbedFileCount ??
          files.filter((f) => f.role === 'absorbed').length,
      ),
      targetFiles: Array.isArray(manifest?.targetFiles) ? manifest.targetFiles : [],
      fileCount: files.length,
      totalBytes: batchBytes,
      files,
    });
  }

  batches.sort((a, b) => b.createdAt - a.createdAt);

  return {
    chatFolder,
    totalBatches: batches.length,
    totalFiles,
    totalBytes,
    batches,
  };
}

export async function deleteLegacyBranchBackup(
  avatarOrFolder,
  batchId = null,
  { backupsRootDir = NEXUSTAVERN_LEGACY_BRANCH_BACKUPS_DIR } = {},
) {
  const { chatFolder } = resolveCharacterChatDir(avatarOrFolder);
  const charBackupDir = resolveCharacterBackupDir(chatFolder, backupsRootDir);

  if (batchId !== null && batchId !== undefined && String(batchId).trim() !== '') {
    const batchDir = resolveBatchDir(chatFolder, batchId, backupsRootDir);
    let deletedBatches = 0;
    if (fs.existsSync(batchDir)) {
      await fsp.rm(batchDir, { recursive: true, force: true });
      deletedBatches = 1;
    }
    await pruneEmptyBackupParentDirs(charBackupDir, backupsRootDir);
    const backups = listLegacyBranchBackups(avatarOrFolder, { backupsRootDir });
    return {
      chatFolder,
      deletedBatchId: String(batchId).trim(),
      deletedBatches,
      backups,
    };
  }

  let deletedBatches = 0;
  if (fs.existsSync(charBackupDir)) {
    const existing = listLegacyBranchBackups(avatarOrFolder, { backupsRootDir });
    deletedBatches = existing.totalBatches;
    await fsp.rm(charBackupDir, { recursive: true, force: true });
  }
  await pruneEmptyBackupParentDirs(charBackupDir, backupsRootDir);
  const backups = listLegacyBranchBackups(avatarOrFolder, { backupsRootDir });
  return {
    chatFolder,
    deletedBatchId: null,
    deletedBatches,
    backups,
  };
}

export async function restoreLegacyBranchBackup(
  avatarOrFolder,
  batchId,
  {
    fileNames = null,
    removeBatchAfterRestore = false,
    backupsRootDir = NEXUSTAVERN_LEGACY_BRANCH_BACKUPS_DIR,
  } = {},
) {
  return withChatFilesMutation(resolveCharacterChatDir(avatarOrFolder).dirPath, async () => {
    const { chatFolder, dirPath } = resolveCharacterChatDir(avatarOrFolder);
    const charBackupDir = resolveCharacterBackupDir(chatFolder, backupsRootDir);
    const batchDir = resolveBatchDir(chatFolder, batchId, backupsRootDir);
    if (!fs.existsSync(batchDir)) {
      throw new Error(`Legacy branch backup "${batchId}" was not found`);
    }

    const availableFiles = fs
      .readdirSync(batchDir, { withFileTypes: true })
      .filter((f) => f.isFile() && f.name.toLowerCase().endsWith('.jsonl'))
      .map((f) => f.name);

    if (availableFiles.length === 0) {
      throw new Error('Selected backup batch contains no .jsonl chat files');
    }

    let selectedFiles = availableFiles;
    if (Array.isArray(fileNames) && fileNames.length > 0) {
      const requestedLower = new Set(
        fileNames.map((n) => path.basename(String(n || '').trim()).toLowerCase()),
      );
      selectedFiles = availableFiles.filter((name) => requestedLower.has(name.toLowerCase()));
      if (selectedFiles.length === 0) {
        throw new Error('None of the requested backup files were found in this batch');
      }
    }

    await fsp.mkdir(dirPath, { recursive: true });
    const restoredFiles = [];

    for (const fileName of selectedFiles) {
      const srcPath = path.join(batchDir, fileName);
      const dstPath = path.join(dirPath, fileName);
      if (fs.existsSync(dstPath)) {
        await ensureChatBackup(dstPath, chatFolder, false);
      }
      const rawContent = await fsp.readFile(srcPath, 'utf8');
      await restoreStoredFileAtomic(dstPath, rawContent);
      invalidateChatFileCache(dstPath);
      clearChatBackupTimestamp(dstPath);
      restoredFiles.push(fileName);
    }

    if (removeBatchAfterRestore && restoredFiles.length === availableFiles.length) {
      await fsp.rm(batchDir, { recursive: true, force: true });
      await pruneEmptyBackupParentDirs(charBackupDir, backupsRootDir);
    }

    invalidateCardStoreCaches();
    const refreshed = listCharacterChats(avatarOrFolder, { offset: 0, limit: null });
    const backups = listLegacyBranchBackups(avatarOrFolder, { backupsRootDir });

    return {
      chatFolder,
      batchId: String(batchId).trim(),
      restoredFiles,
      restoredCount: restoredFiles.length,
      removedBatch: Boolean(
        removeBatchAfterRestore && restoredFiles.length === availableFiles.length,
      ),
      totalChats: refreshed.totalChats,
      chats: refreshed.chats,
      backups,
    };
  });
}

export async function mergeCharacterLegacyBranches(
  avatarOrFolder,
  {
    dryRun = true,
    mode = 'archive',
    rootFile = null,
    activeChatFile = '',
    targetFiles = null,
    continuationStore = chatSwipeContinuationStore,
    backupsRootDir = NEXUSTAVERN_LEGACY_BRANCH_BACKUPS_DIR,
    nowMs = Date.now(),
  } = {},
) {
  return withChatFilesMutation(resolveCharacterChatDir(avatarOrFolder).dirPath, async () => {
    const normalizedMode = mode === 'delete' ? 'delete' : 'archive';
    const { chatFolder, dirPath } = resolveCharacterChatDir(avatarOrFolder);
    const listed = listCharacterChats(avatarOrFolder, { offset: 0, limit: null });
    const summaries = Array.isArray(listed?.chats) ? listed.chats : [];

    const parsedEntries = [];
    const entriesByFile = new Map();

    if (fs.existsSync(dirPath)) {
      for (const summary of summaries) {
        const fullPath = path.join(dirPath, summary.fileName);
        const parsed = readParsedJsonlChat(fullPath);
        if (!parsed) continue;
        const entry = {
          ...summary,
          header: parsed.header || {},
          messages: parsed.messages || [],
        };
        parsedEntries.push(entry);
        entriesByFile.set(summary.fileName, entry);
      }
    }

    const plan = planLegacyBranchMerge(parsedEntries, {
      scopeRootFile: rootFile || null,
      activeChatFile: activeChatFile || '',
    });

    if (dryRun || plan.mergeGroups.length === 0) {
      const backups = listLegacyBranchBackups(avatarOrFolder, { backupsRootDir });
      return {
        chatFolder,
        dryRun: Boolean(dryRun),
        mode: normalizedMode,
        ...plan,
        mergedGroups: [],
        absorbedDeletedFiles: [],
        detachedFiles: [],
        backupBatchId: null,
        totalChats: summaries.length,
        chats: summaries,
        backups,
      };
    }

    let selectedGroups = plan.mergeGroups;
    if (Array.isArray(targetFiles) && targetFiles.length > 0) {
      const allowedTargets = new Set(targetFiles.map((f) => String(f || '').trim().toLowerCase()));
      selectedGroups = plan.mergeGroups.filter((g) =>
        allowedTargets.has(g.targetFile.toLowerCase()),
      );
    }

    if (selectedGroups.length === 0) {
      const backups = listLegacyBranchBackups(avatarOrFolder, { backupsRootDir });
      return {
        chatFolder,
        dryRun: false,
        mode: normalizedMode,
        ...plan,
        mergedGroups: [],
        absorbedDeletedFiles: [],
        detachedFiles: [],
        backupBatchId: null,
        totalChats: summaries.length,
        chats: summaries,
        backups,
      };
    }

    const compiledResults = [];
    for (const grp of selectedGroups) {
      const merged = await mergeLegacyBranchGroup(grp, entriesByFile, {
        saveContinuation: (tail) => continuationStore.save(tail),
        loadContinuation: (ref) => continuationStore.load(ref),
        nowMs,
      });
      for (const ref of merged.continuationRefs) {
        const verified = await continuationStore.load(ref);
        if (!Array.isArray(verified) || verified.length === 0) {
          throw new Error(`Failed to verify saved continuation snapshot "${ref}"`);
        }
      }
      compiledResults.push({ planGroup: grp, merged });
    }
    const selectedAbsorbedLower = new Set();
    const activeRemap = new Map();
    for (const { planGroup } of compiledResults) {
      activeRemap.set(planGroup.targetFile.toLowerCase(), planGroup.targetFile);
      for (const abs of planGroup.absorbedFiles) {
        selectedAbsorbedLower.add(abs.toLowerCase());
        activeRemap.set(abs.toLowerCase(), planGroup.targetFile);
      }
    }

    const detachCandidates = plan.filesToDetachMainChat.filter((fileName) => {
      const entry = entriesByFile.get(fileName);
      if (!entry) return false;
      const parentLower = String(entry.parentChat || '').toLowerCase();
      return Boolean(parentLower);
    });

    let backupBatchId = null;
    if (normalizedMode === 'archive') {
      backupBatchId = generateBackupBatchId(nowMs);
      const batchDir = resolveBatchDir(chatFolder, backupBatchId, backupsRootDir);
      await fsp.mkdir(batchDir, { recursive: true });

      const manifestFiles = [];
      const archivedSet = new Set();

      const archiveOriginalFile = async (fileName, role, mergedInto = null) => {
        if (archivedSet.has(fileName.toLowerCase())) return;
        archivedSet.add(fileName.toLowerCase());
        const srcPath = path.join(dirPath, fileName);
        if (!fs.existsSync(srcPath)) return;
        const dstPath = path.join(batchDir, fileName);
        const rawBuf = await fsp.readFile(srcPath);
        await safeWriteFileAtomic(dstPath, rawBuf);
        const entry = entriesByFile.get(fileName);
        manifestFiles.push({
          fileName,
          role,
          mergedInto,
          displayTitle: entry?.customTitle || fileName.replace(/\.jsonl$/i, ''),
          messageCount: Array.isArray(entry?.messages) ? entry.messages.length : null,
          fileSize: rawBuf.byteLength,
        });
      };

      for (const { planGroup } of compiledResults) {
        await archiveOriginalFile(planGroup.targetFile, 'target', planGroup.targetFile);
        for (const abs of planGroup.absorbedFiles) {
          await archiveOriginalFile(abs, 'absorbed', planGroup.targetFile);
        }
      }
      for (const detFile of detachCandidates) {
        await archiveOriginalFile(detFile, 'detached', null);
      }

      const manifest = {
        version: 1,
        batchId: backupBatchId,
        chatFolder,
        createdAt: Math.trunc(nowMs),
        createdAtIso: new Date(Math.trunc(nowMs)).toISOString(),
        groupCount: compiledResults.length,
        absorbedFileCount: compiledResults.reduce(
          (acc, r) => acc + r.planGroup.absorbedFiles.length,
          0,
        ),
        targetFiles: compiledResults.map((r) => r.planGroup.targetFile),
        absorbedFiles: compiledResults.flatMap((r) => r.planGroup.absorbedFiles),
        detachedFiles: detachCandidates,
        files: manifestFiles,
      };
      await safeWriteFileAtomic(
        path.join(batchDir, 'manifest.json'),
        JSON.stringify(manifest, null, 2),
        'utf8',
      );
    }

    const mergedGroupsSummary = [];
    const absorbedDeletedFiles = [];
    const detachedFiles = [];

    for (const { merged } of compiledResults) {
      const targetPath = path.join(dirPath, merged.targetFile);
      if (fs.existsSync(targetPath)) {
        await ensureChatBackup(targetPath, chatFolder, false);
      }
      await writeParsedJsonlChat(targetPath, merged.header, merged.messages);
      invalidateChatSummaryFileCache(targetPath);

      for (const absFile of merged.absorbedFiles) {
        const absPath = path.join(dirPath, absFile);
        if (fs.existsSync(absPath)) {
          await ensureChatBackup(absPath, chatFolder, false);
          await fsp.unlink(absPath);
          invalidateChatFileCache(absPath);
          clearChatBackupTimestamp(absPath);
          absorbedDeletedFiles.push(absFile);
        }
      }

      mergedGroupsSummary.push({
        targetFile: merged.targetFile,
        activeSourceFile: merged.activeSourceFile,
        absorbedFiles: merged.absorbedFiles,
        forkCount: merged.forkCount,
        checkpointCount: merged.checkpoints.length,
      });
    }

    for (const detFile of detachCandidates) {
      if (selectedAbsorbedLower.has(detFile.toLowerCase())) continue;
      const detPath = path.join(dirPath, detFile);
      const parsedDet = readParsedJsonlChat(detPath);
      if (!parsedDet) continue;
      await ensureChatBackup(detPath, chatFolder, false);
      const nextMeta = { ...(parsedDet.header?.chat_metadata || {}) };
      delete nextMeta.main_chat;
      delete nextMeta.bbFork;
      const nextHeader = {
        ...(parsedDet.header || {}),
        chat_metadata: nextMeta,
      };
      await writeParsedJsonlChat(detPath, nextHeader, parsedDet.messages);
      invalidateChatSummaryFileCache(detPath);
      detachedFiles.push(detFile);
    }

    invalidateCardStoreCaches();
    const refreshed = listCharacterChats(avatarOrFolder, { offset: 0, limit: null });
    const backups = listLegacyBranchBackups(avatarOrFolder, { backupsRootDir });
    const activeLower = String(activeChatFile || '').trim().toLowerCase();
    const replacementActiveFile =
      activeLower && activeRemap.has(activeLower)
        ? activeRemap.get(activeLower)
        : activeChatFile || '';

    return {
      chatFolder,
      dryRun: false,
      mode: normalizedMode,
      ...plan,
      replacementActiveFile,
      mergedGroups: mergedGroupsSummary,
      absorbedDeletedFiles,
      detachedFiles,
      backupBatchId,
      totalChats: refreshed.totalChats,
      chats: refreshed.chats,
      backups,
    };
  });
}
