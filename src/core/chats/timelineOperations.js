import { buildTimelineForest } from './timelineForest.js';

/**
 * Normalizes a single `.jsonl` message into a deterministic content snapshot
 * (speaker, role, active text, all swipe variants, reasoning, attachments).
 */
export function normalizeMessageForIdentity(msg) {
  if (!msg || typeof msg !== 'object') return null;

  const mes = String(msg.mes ?? '');
  const rawSwipes =
    Array.isArray(msg.swipes) && msg.swipes.length > 0
      ? msg.swipes.map((s) => String(s ?? ''))
      : [mes];
  const rawSwipeId = Number.isInteger(msg.swipe_id) ? msg.swipe_id : 0;
  const safeSwipeId =
    rawSwipes.length > 0
      ? ((rawSwipeId % rawSwipes.length) + rawSwipes.length) % rawSwipes.length
      : 0;

  const swipeReasoning = Array.isArray(msg.swipe_info)
    ? msg.swipe_info.map((info) => String(info?.extra?.reasoning ?? ''))
    : [];
  const activeReasoning = String(
    msg.extra?.reasoning ?? msg.reasoning ?? swipeReasoning[safeSwipeId] ?? '',
  );

  const image = msg.extra?.image ? String(msg.extra.image) : '';
  const fileUrl = msg.extra?.file?.url
    ? String(msg.extra.file.url)
    : msg.extra?.file?.name
      ? String(msg.extra.file.name)
      : '';

  return {
    u: Boolean(msg.is_user),
    s: Boolean(msg.is_system),
    n: String(msg.name ?? ''),
    m: mes,
    sid: safeSwipeId,
    sw: rawSwipes,
    r: activeReasoning,
    sr: swipeReasoning.some(Boolean) ? swipeReasoning : [],
    img: image,
    fl: fileUrl,
  };
}

export function serializeCanonicalChatMessages(messages = []) {
  if (!Array.isArray(messages) || messages.length === 0) return '[]';
  return JSON.stringify(messages.map(normalizeMessageForIdentity));
}

function compareKeeperPriority(a, b, activeChatFile = '') {
  if ((a.depth ?? 0) !== (b.depth ?? 0)) return (a.depth ?? 0) - (b.depth ?? 0);
  const aIsRootStem = a.branchNumber === null ? 0 : 1;
  const bIsRootStem = b.branchNumber === null ? 0 : 1;
  if (aIsRootStem !== bIsRootStem) return aIsRootStem - bIsRootStem;

  const aActive = a.fileName === activeChatFile ? 0 : 1;
  const bActive = b.fileName === activeChatFile ? 0 : 1;
  if (aActive !== bActive) return aActive - bActive;

  const aChildren = Array.isArray(a.children) ? a.children.length : 0;
  const bChildren = Array.isArray(b.children) ? b.children.length : 0;
  if (aChildren !== bChildren) return bChildren - aChildren;

  if (a.branchNumber !== null && b.branchNumber !== null && a.branchNumber !== b.branchNumber) {
    return a.branchNumber - b.branchNumber;
  }
  const aTs = Number(a.timestampMs || a.sortTimestampMs || 0);
  const bTs = Number(b.timestampMs || b.sortTimestampMs || 0);
  if (aTs !== bTs && aTs > 0 && bTs > 0) return aTs - bTs;

  return String(a.fileName || '').localeCompare(String(b.fileName || ''));
}

/**
 * Plans safe removal of 100%-identical duplicate chat branches while preserving
 * tree connectivity via child reparenting and active-chat remapping.
 */
export function planDuplicateBranchRemoval(
  entries = [],
  { scopeRootFile = null, activeChatFile = '' } = {},
) {
  if (!Array.isArray(entries) || entries.length < 2) {
    return {
      duplicateGroups: [],
      filesToDelete: [],
      reparents: [],
      replacementActiveFile: activeChatFile || '',
    };
  }

  const forest = buildTimelineForest(entries);
  const scopeLower = scopeRootFile ? String(scopeRootFile).trim().toLowerCase() : '';

  const candidateNodes = forest.records.filter((rec) => {
    if (!rec?.signature) return false;
    if (!scopeLower) return true;
    return String(rec.rootFile || '').toLowerCase() === scopeLower;
  });

  const buckets = new Map();
  for (const node of candidateNodes) {
    const sig = String(node.signature);
    if (!buckets.has(sig)) buckets.set(sig, []);
    buckets.get(sig).push(node);
  }

  const duplicateGroups = [];
  const deleteToKeeper = new Map();

  for (const [, bucket] of buckets) {
    if (bucket.length < 2) continue;
    const sorted = [...bucket].sort((a, b) => compareKeeperPriority(a, b, activeChatFile));
    const keeper = sorted[0];
    const duplicates = sorted.slice(1);

    for (const dup of duplicates) {
      deleteToKeeper.set(dup.fileName, keeper.fileName);
    }

    duplicateGroups.push({
      keeperFile: keeper.fileName,
      keeperTitle: keeper.branchLabel
        ? `${keeper.baseTitle} (${keeper.branchLabel})`
        : keeper.baseTitle,
      rootFile: keeper.rootFile,
      messageCount: Number(keeper.messageCount ?? 0),
      lastPreview: keeper.lastPreview || '',
      duplicates: duplicates.map((dup) => ({
        fileName: dup.fileName,
        displayTitle: dup.branchLabel
          ? `${dup.baseTitle} (${dup.branchLabel})`
          : dup.baseTitle,
        branchLabel: dup.branchLabel || null,
        rootFile: dup.rootFile,
        messageCount: Number(dup.messageCount ?? 0),
      })),
    });
  }

  const filesToDelete = Array.from(deleteToKeeper.keys());
  if (filesToDelete.length === 0) {
    return {
      duplicateGroups: [],
      filesToDelete: [],
      reparents: [],
      replacementActiveFile: activeChatFile || '',
    };
  }

  const resolveSurvivingTarget = (fileName) => {
    let cur = fileName;
    const seen = new Set();
    while (cur && deleteToKeeper.has(cur) && !seen.has(cur)) {
      seen.add(cur);
      cur = deleteToKeeper.get(cur);
    }
    return cur;
  };

  const reparents = [];
  for (const rec of forest.records) {
    if (deleteToKeeper.has(rec.fileName) || !rec.parentFile) continue;
    if (!deleteToKeeper.has(rec.parentFile)) continue;

    const newParentFile = resolveSurvivingTarget(rec.parentFile);
    if (newParentFile && newParentFile !== rec.fileName && newParentFile !== rec.parentFile) {
      reparents.push({
        fileName: rec.fileName,
        oldParentFile: rec.parentFile,
        newParentFile,
      });
    }
  }

  const replacementActiveFile =
    activeChatFile && deleteToKeeper.has(activeChatFile)
      ? resolveSurvivingTarget(activeChatFile)
      : activeChatFile || '';

  return {
    duplicateGroups,
    filesToDelete,
    reparents,
    replacementActiveFile,
  };
}

export const DAY_MS = 86_400_000;

/**
 * Computes exact common prefix message count between a parent and child `.jsonl` message array.
 */
export function countSharedMessagePrefix(parentMessages = [], childMessages = []) {
  const maxLen = Math.min(
    Array.isArray(parentMessages) ? parentMessages.length : 0,
    Array.isArray(childMessages) ? childMessages.length : 0,
  );
  let shared = 0;
  for (let i = 0; i < maxLen; i += 1) {
    const p = normalizeMessageForIdentity(parentMessages[i]);
    const c = normalizeMessageForIdentity(childMessages[i]);
    if (!p || !c) break;
    if (p.u !== c.u || p.s !== c.s || p.n !== c.n || p.m !== c.m) {
      break;
    }
    shared += 1;
  }
  return shared;
}

/**
 * Evaluates all leaf branches in the character's forest (or a single timeline family)
 * and extracts dead-end branch candidates annotated with `newMessagesCount` and `ageMs`
 * so the UI can filter interactively across age & message thresholds without extra round-trips.
 */
export function inspectDeadEndCandidates(
  entries = [],
  { scopeRootFile = null, activeChatFile = '', nowMs = Date.now() } = {},
) {
  if (!Array.isArray(entries) || entries.length === 0) {
    return [];
  }

  const forest = buildTimelineForest(entries);
  const scopeLower = scopeRootFile ? String(scopeRootFile).trim().toLowerCase() : '';
  const safeNow = Number.isFinite(Number(nowMs)) && Number(nowMs) > 0 ? Number(nowMs) : Date.now();

  const candidates = [];
  for (const node of forest.records) {
    if (!node || !node.isLeaf) continue;
    if (activeChatFile && node.fileName === activeChatFile) continue;
    if (scopeLower && String(node.rootFile || '').toLowerCase() !== scopeLower) continue;

    // Never classify the sole root chat of a single-chat character if it is the only chat?
    // Even standalone abandoned 0-reply chats can be cleaned if old & untouched, EXCEPT activeChatFile (already excluded above).
    const totalMessages = Math.max(0, Number(node.messageCount ?? 0));
    let newMessagesCount;

    if (typeof node.computedNewMessages === 'number' && node.computedNewMessages >= 0) {
      newMessagesCount = node.computedNewMessages;
    } else if (node.parentFile) {
      if (Number.isFinite(node.forkMesId) && node.forkMesId >= 0) {
        newMessagesCount = Math.max(0, totalMessages - (Number(node.forkMesId) + 1));
      } else {
        const parentNode = forest.byFile.get(node.parentFile);
        const parentTotal = Math.max(0, Number(parentNode?.messageCount ?? 0));
        newMessagesCount = Math.max(0, totalMessages - parentTotal);
      }
    } else {
      // Unbranched standalone chat: messages written beyond the initial greeting
      newMessagesCount = node.hasUserMessages
        ? Math.max(0, totalMessages - 1)
        : 0;
    }

    const lastActivityMs = Math.max(
      Number(node.lastModifiedMs || 0),
      Number(node.timestampMs || node.sortTimestampMs || 0),
    );
    const ageMs = lastActivityMs > 0 ? Math.max(0, safeNow - lastActivityMs) : 0;
    const ageDays = ageMs / DAY_MS;

    const rootNode = forest.byFile.get(node.rootFile) || node;
    candidates.push({
      fileName: node.fileName,
      displayTitle: node.branchLabel
        ? `${node.baseTitle} (${node.branchLabel})`
        : node.baseTitle,
      timelineTitle: rootNode?.baseTitle || node.baseTitle,
      branchLabel: node.branchLabel || null,
      rootFile: node.rootFile,
      parentFile: node.parentFile || null,
      isStandaloneRoot: !node.parentFile,
      totalMessages,
      newMessagesCount,
      lastActivityMs,
      ageMs,
      ageDays,
      lastPreview: node.lastPreview || '',
    });
  }

  candidates.sort((a, b) => {
    if (a.newMessagesCount !== b.newMessagesCount) {
      return a.newMessagesCount - b.newMessagesCount;
    }
    return b.ageMs - a.ageMs;
  });

  return candidates;
}

/**
 * Filters pre-inspected dead-end leaf candidates by `maxNewMessages` and `minAgeDays`.
 */
export function filterDeadEndCandidates(
  candidates = [],
  { maxNewMessages = 2, minAgeDays = 7 } = {},
) {
  if (!Array.isArray(candidates) || candidates.length === 0) return [];
  const safeMaxNew = Math.max(0, Number(maxNewMessages) || 0);
  const safeMinDays = Math.max(0, Number(minAgeDays) || 0);

  return candidates.filter(
    (item) =>
      item &&
      Number(item.newMessagesCount) <= safeMaxNew &&
      Number(item.ageDays) >= safeMinDays,
  );
}

