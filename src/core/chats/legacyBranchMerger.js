import {
  buildTimelineForest,
  parseChatTitleAndBranch,
  resolveChatTimestampMs,
  isSubstantiveChatSummary,
} from './timelineForest.js';
import { resolveMessageActiveSwipeId } from './chatCheckpoints.js';

export function normalizeLegacyChatFileName(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim().replace(/^.*[\\/]/, '');
  if (!trimmed) return '';
  return trimmed.toLowerCase().endsWith('.jsonl') ? trimmed : `${trimmed}.jsonl`;
}

export function getActiveMessageText(msg) {
  if (!msg || typeof msg !== 'object') return '';
  if (Array.isArray(msg.swipes) && msg.swipes.length > 0) {
    const activeId = resolveMessageActiveSwipeId(msg);
    if (msg.swipes[activeId] !== undefined) {
      return String(msg.swipes[activeId] ?? '');
    }
  }
  return String(msg.mes ?? '');
}

export function getMessageRoleKey(msg) {
  if (!msg || typeof msg !== 'object') return 'none';
  return `${msg.is_user ? 'u' : 'c'}:${msg.is_system ? 's' : 'n'}`;
}

export function messagesMatchAtStep(msgA, msgB) {
  if (!msgA || !msgB || typeof msgA !== 'object' || typeof msgB !== 'object') {
    return false;
  }
  if (Boolean(msgA.is_user) !== Boolean(msgB.is_user)) return false;
  if (Boolean(msgA.is_system) !== Boolean(msgB.is_system)) return false;
  return getActiveMessageText(msgA) === getActiveMessageText(msgB);
}

export function countActiveSharedPrefix(messagesA = [], messagesB = []) {
  const len = Math.min(
    Array.isArray(messagesA) ? messagesA.length : 0,
    Array.isArray(messagesB) ? messagesB.length : 0,
  );
  let shared = 0;
  for (let i = 0; i < len; i += 1) {
    if (!messagesMatchAtStep(messagesA[i], messagesB[i])) break;
    shared += 1;
  }
  return shared;
}

function extractParentChatFromEntry(entry) {
  const explicit = entry?.parentChat || null;
  if (explicit) return normalizeLegacyChatFileName(explicit);
  const rawMain =
    entry?.header?.chat_metadata?.main_chat ||
    entry?.header?.chat_metadata?.bbFork?.parent ||
    null;
  return normalizeLegacyChatFileName(rawMain);
}

export function enrichLegacyMergeEntry(raw) {
  const fileName = String(raw?.fileName || '').trim();
  const messages = Array.isArray(raw?.messages) ? raw.messages : [];
  const header = raw?.header && typeof raw.header === 'object' ? raw.header : {};
  const meta =
    header.chat_metadata && typeof header.chat_metadata === 'object'
      ? header.chat_metadata
      : {};
  const parsedName = parseChatTitleAndBranch(fileName);
  const parentChat = extractParentChatFromEntry(raw);
  const customTitle = String(
    raw?.customTitle ?? (typeof meta.chat_title === 'string' ? meta.chat_title : ''),
  ).trim();
  const customTimelineTitle = String(
    raw?.customTimelineTitle ??
      (typeof meta.timeline_title === 'string' ? meta.timeline_title : ''),
  ).trim();
  const hasUserMessages =
    raw?.hasUserMessages !== undefined
      ? Boolean(raw.hasUserMessages)
      : messages.some((m) => Boolean(m?.is_user));
  const lastMsg = messages.length > 0 ? messages[messages.length - 1] : null;
  const lastPreview = String(
    raw?.lastPreview ?? (lastMsg ? getActiveMessageText(lastMsg).slice(0, 160) : ''),
  );
  const timestampMs = resolveChatTimestampMs({
    fileName,
    sortTimestampMs: raw?.sortTimestampMs,
    lastModifiedMs: raw?.lastModifiedMs,
  });
  const lastActivityMs = Math.max(
    Number(raw?.lastModifiedMs || 0),
    Number(timestampMs || 0),
  );

  return {
    ...raw,
    fileName,
    lowerFileName: fileName.toLowerCase(),
    header,
    messages,
    messageCount: messages.length,
    hasUserMessages,
    parentChat: parentChat || null,
    parentChatLower: parentChat ? parentChat.toLowerCase() : '',
    customTitle,
    customTimelineTitle,
    baseTitle: parsedName.baseTitle,
    baseTitleLower: parsedName.baseTitle.toLowerCase(),
    branchNumber: parsedName.branchNumber,
    branchLabel: parsedName.branchLabel,
    timestampMs,
    lastActivityMs,
    lastPreview,
  };
}

export function compareTargetFilePriority(a, b) {
  const aIsCleanStem = a.branchNumber === null ? 0 : 1;
  const bIsCleanStem = b.branchNumber === null ? 0 : 1;
  if (aIsCleanStem !== bIsCleanStem) return aIsCleanStem - bIsCleanStem;

  const aDepth = Number.isFinite(a.forestDepth) ? a.forestDepth : 999;
  const bDepth = Number.isFinite(b.forestDepth) ? b.forestDepth : 999;
  if (aDepth !== bDepth) return aDepth - bDepth;

  if (a.branchNumber !== null && b.branchNumber !== null && a.branchNumber !== b.branchNumber) {
    return a.branchNumber - b.branchNumber;
  }

  if (a.timestampMs !== b.timestampMs && a.timestampMs > 0 && b.timestampMs > 0) {
    return a.timestampMs - b.timestampMs;
  }

  return a.fileName.localeCompare(b.fileName);
}

export function compareActiveLeafPriority(a, b, activeChatFileLower = '') {
  const aIsActive = activeChatFileLower && a.lowerFileName === activeChatFileLower ? 1 : 0;
  const bIsActive = activeChatFileLower && b.lowerFileName === activeChatFileLower ? 1 : 0;
  if (aIsActive !== bIsActive) return bIsActive - aIsActive;

  const aSub = isSubstantiveChatSummary(a) ? 1 : 0;
  const bSub = isSubstantiveChatSummary(b) ? 1 : 0;
  if (aSub !== bSub) return bSub - aSub;

  if (a.lastActivityMs !== b.lastActivityMs) {
    return b.lastActivityMs - a.lastActivityMs;
  }

  if (a.messageCount !== b.messageCount) {
    return b.messageCount - a.messageCount;
  }

  if ((a.branchNumber ?? -1) !== (b.branchNumber ?? -1)) {
    return (b.branchNumber ?? -1) - (a.branchNumber ?? -1);
  }

  return b.fileName.localeCompare(a.fileName);
}

export function isStrictMessagePrefix(shorterMessages, longerMessages) {
  if (shorterMessages.length >= longerMessages.length) return false;
  return countActiveSharedPrefix(shorterMessages, longerMessages) === shorterMessages.length;
}

function areEntriesRelatedInSameStory(a, b, sharedPrefix) {
  if (sharedPrefix < 1) return false;
  if (a.parentChatLower && a.parentChatLower === b.lowerFileName) return true;
  if (b.parentChatLower && b.parentChatLower === a.lowerFileName) return true;
  if (a.parentChatLower && b.parentChatLower && a.parentChatLower === b.parentChatLower) {
    return true;
  }
  if (
    a.baseTitleLower &&
    a.baseTitleLower === b.baseTitleLower &&
    (a.branchNumber !== null || b.branchNumber !== null)
  ) {
    return true;
  }
  if (sharedPrefix >= 2) return true;
  if (sharedPrefix === Math.min(a.messageCount, b.messageCount)) return true;
  return false;
}

function partitionByRoleCompatibility(componentEntries) {
  const acceptedClusters = [];

  function partitionRec(entries, startDepth, splitMeta = null) {
    if (entries.length === 0) return;
    const primaryTarget = [...entries].sort(compareTargetFilePriority)[0];
    if (entries.length === 1) {
      acceptedClusters.push({ entries, splitMeta });
      return;
    }

    const splitBuckets = new Map();
    const splitFileSet = new Set();

    function inspectTrieDepth(subset, depth) {
      const continuing = subset.filter((e) => e.messages.length > depth);
      if (continuing.length <= 1) return;

      const byRole = new Map();
      for (const entry of continuing) {
        const rk = getMessageRoleKey(entry.messages[depth]);
        if (!byRole.has(rk)) byRole.set(rk, []);
        byRole.get(rk).push(entry);
      }

      let chosenRoleKey;
      if (byRole.size > 1) {
        const primaryHasDepth = continuing.some(
          (e) => e.lowerFileName === primaryTarget.lowerFileName,
        );
        if (primaryHasDepth) {
          chosenRoleKey = getMessageRoleKey(primaryTarget.messages[depth]);
        } else {
          const bestContinuing = [...continuing].sort(compareTargetFilePriority)[0];
          chosenRoleKey = getMessageRoleKey(bestContinuing.messages[depth]);
        }

        for (const [rk, roleEntries] of byRole.entries()) {
          if (rk === chosenRoleKey) continue;
          const bucketKey = `${depth}::${rk}`;
          if (!splitBuckets.has(bucketKey)) {
            splitBuckets.set(bucketKey, {
              divergenceIndex: depth,
              splitFromFile: primaryTarget.fileName,
              entries: [],
            });
          }
          const bucket = splitBuckets.get(bucketKey);
          for (const re of roleEntries) {
            if (!splitFileSet.has(re.lowerFileName)) {
              splitFileSet.add(re.lowerFileName);
              bucket.entries.push(re);
            }
          }
        }
      } else {
        chosenRoleKey = byRole.keys().next().value;
      }

      const compatibleContinuing = byRole.get(chosenRoleKey) || [];
      if (compatibleContinuing.length <= 1) return;

      const byText = new Map();
      for (const entry of compatibleContinuing) {
        const text = getActiveMessageText(entry.messages[depth]);
        if (!byText.has(text)) byText.set(text, []);
        byText.get(text).push(entry);
      }
      for (const textGroup of byText.values()) {
        if (textGroup.length > 1) inspectTrieDepth(textGroup, depth + 1);
      }
    }

    inspectTrieDepth(entries, Math.max(1, startDepth));
    acceptedClusters.push({
      entries: entries.filter((e) => !splitFileSet.has(e.lowerFileName)),
      splitMeta,
    });

    for (const bucket of splitBuckets.values()) {
      partitionRec(bucket.entries, bucket.divergenceIndex + 1, {
        reason: 'rule-b-role-mismatch',
        divergenceIndex: bucket.divergenceIndex,
        splitFromFile: bucket.splitFromFile,
      });
    }
  }

  partitionRec(componentEntries, 1, null);
  return acceptedClusters;
}

export function selectClusterActiveSource(entries, activeChatFileLower = '') {
  const leafEntries = entries.filter(
    (candidate) =>
      !entries.some(
        (other) =>
          other.lowerFileName !== candidate.lowerFileName &&
          isStrictMessagePrefix(candidate.messages, other.messages),
      ),
  );
  const pool = leafEntries.length > 0 ? leafEntries : entries;

  if (activeChatFileLower) {
    const exactLeaf = pool.find((e) => e.lowerFileName === activeChatFileLower);
    if (exactLeaf) return exactLeaf;
    const activeEntry = entries.find((e) => e.lowerFileName === activeChatFileLower);
    if (activeEntry) {
      const extending = pool.filter((leaf) =>
        isStrictMessagePrefix(activeEntry.messages, leaf.messages),
      );
      if (extending.length > 0) {
        return [...extending].sort((a, b) =>
          compareActiveLeafPriority(a, b, activeChatFileLower),
        )[0];
      }
    }
  }
  return [...pool].sort((a, b) => compareActiveLeafPriority(a, b, activeChatFileLower))[0];
}

export function resolveDisplayLabelForBranch(entry) {
  if (entry.customTitle) return entry.customTitle;
  if (entry.branchLabel) return entry.branchLabel;
  return entry.baseTitle || entry.fileName.replace(/\.jsonl$/i, '');
}

function simulateClusterTrieStats(entries, targetEntry, activeSourceEntry) {
  let forkCount = 0;
  const plannedCheckpoints = [];

  function walk(subset, depth, isOnActivePath) {
    const continuing = subset.filter((e) => e.messages.length > depth);
    const terminatingHere = subset.filter((e) => e.messages.length === depth);
    if (continuing.length === 0) return;

    const byText = new Map();
    for (const entry of continuing) {
      const text = getActiveMessageText(entry.messages[depth]);
      if (!byText.has(text)) byText.set(text, []);
      byText.get(text).push(entry);
    }

    if (byText.size > 1 && depth >= 1) {
      forkCount += 1;
      const intermediateTitled = terminatingHere.find((e) => Boolean(e.customTitle));
      plannedCheckpoints.push({
        kind: 'merged-fork',
        messageIndex: depth - 1,
        label: intermediateTitled?.customTitle || `Fork · Msg #${depth}`,
      });
    } else if (byText.size === 1 && depth >= 1) {
      const intermediateTitled = terminatingHere.find(
        (e) =>
          Boolean(e.customTitle) &&
          e.lowerFileName !== targetEntry.lowerFileName &&
          e.lowerFileName !== activeSourceEntry.lowerFileName,
      );
      if (intermediateTitled) {
        plannedCheckpoints.push({
          kind: 'merged-fork',
          messageIndex: depth - 1,
          label: intermediateTitled.customTitle,
        });
      }
    }

    for (const groupEntries of byText.values()) {
      const groupHasActive =
        isOnActivePath &&
        groupEntries.some((e) => e.lowerFileName === activeSourceEntry.lowerFileName);
      const deeper = groupEntries.filter((e) => e.messages.length > depth + 1);

      if (deeper.length === 0) {
        if (!groupHasActive) {
          const bestEndpoint = [...groupEntries].sort((a, b) => {
            if (Boolean(a.customTitle) !== Boolean(b.customTitle)) {
              return a.customTitle ? -1 : 1;
            }
            return compareActiveLeafPriority(a, b, '');
          })[0];
          plannedCheckpoints.push({
            kind: 'merged-endpoint',
            messageIndex: depth,
            label: resolveDisplayLabelForBranch(bestEndpoint),
            sourceFile: bestEndpoint.fileName,
          });
        }
      } else {
        walk(groupEntries, depth + 1, groupHasActive);
      }
    }
  }

  walk(entries, 0, true);
  return {
    estimatedForkCount: forkCount,
    estimatedCheckpointCount: plannedCheckpoints.length,
    checkpointsPreview: plannedCheckpoints,
  };
}
export function planLegacyBranchMerge(
  rawEntries = [],
  { scopeRootFile = null, activeChatFile = '' } = {},
) {
  const allEnriched = (Array.isArray(rawEntries) ? rawEntries : [])
    .filter((e) => e && typeof e.fileName === 'string' && e.fileName.trim())
    .map(enrichLegacyMergeEntry);

  if (allEnriched.length === 0) {
    return {
      canMerge: false,
      scopeRootFile: scopeRootFile || null,
      scopeTitle: '',
      mergeGroups: [],
      keptSeparate: [],
      filesToDetachMainChat: [],
      replacementActiveFile: activeChatFile || '',
      summary: {
        mergeableGroupCount: 0,
        absorbedFileCount: 0,
        targetFileCount: 0,
        estimatedForkCount: 0,
        estimatedCheckpointCount: 0,
        keptSeparateCount: 0,
      },
    };
  }

  const forest = buildTimelineForest(allEnriched);
  for (const entry of allEnriched) {
    const fNode = forest.byFile.get(entry.fileName);
    entry.forestRootFile = fNode?.rootFile || entry.fileName;
    entry.forestDepth = fNode?.depth ?? 0;
    entry.forestTimelineTitle =
      fNode?.timelineTitle || entry.customTimelineTitle || entry.baseTitle;
  }

  const scopeLower = scopeRootFile ? normalizeLegacyChatFileName(scopeRootFile).toLowerCase() : '';
  const activeLower = activeChatFile
    ? normalizeLegacyChatFileName(activeChatFile).toLowerCase()
    : '';

  let scopedEntries = allEnriched;
  let scopeTitle = '';
  if (scopeLower) {
    const resolvedScopeNode =
      forest.byFile.get(scopeRootFile) ||
      allEnriched.find((e) => e.lowerFileName === scopeLower) ||
      null;
    const effectiveRootLower = String(
      resolvedScopeNode?.forestRootFile || scopeLower,
    ).toLowerCase();
    scopedEntries = allEnriched.filter(
      (e) => String(e.forestRootFile || '').toLowerCase() === effectiveRootLower,
    );
    const rootNode = forest.byFile.get(resolvedScopeNode?.forestRootFile || '');
    scopeTitle = rootNode?.timelineTitle || resolvedScopeNode?.forestTimelineTitle || '';
  }

  const byLower = new Map(scopedEntries.map((e) => [e.lowerFileName, e]));
  const keptSeparate = [];
  const nonEmptyEntries = [];

  for (const entry of scopedEntries) {
    if (entry.messages.length === 0) {
      keptSeparate.push({
        fileName: entry.fileName,
        displayTitle: resolveDisplayLabelForBranch(entry),
        reason: 'empty-chat',
        divergenceIndex: null,
        splitFromFile: null,
        messageCount: 0,
        lastPreview: '',
        willDetachMainChat: false,
      });
    } else {
      nonEmptyEntries.push(entry);
    }
  }

  const n = nonEmptyEntries.length;
  const parentUf = Array.from({ length: n }, (_, i) => i);
  const findUf = (x) => {
    let r = x;
    while (parentUf[r] !== r) r = parentUf[r];
    let cur = x;
    while (parentUf[cur] !== r) {
      const nxt = parentUf[cur];
      parentUf[cur] = r;
      cur = nxt;
    }
    return r;
  };
  const unionUf = (a, b) => {
    const ra = findUf(a);
    const rb = findUf(b);
    if (ra !== rb) parentUf[rb] = ra;
  };

  const ruleANotes = new Map();

  for (let i = 0; i < n; i += 1) {
    const a = nonEmptyEntries[i];
    for (let j = i + 1; j < n; j += 1) {
      const b = nonEmptyEntries[j];
      const shared = countActiveSharedPrefix(a.messages, b.messages);
      if (shared === 0) {
        const linkedByMeta =
          (a.parentChatLower && a.parentChatLower === b.lowerFileName) ||
          (b.parentChatLower && b.parentChatLower === a.lowerFileName) ||
          (a.parentChatLower && a.parentChatLower === b.parentChatLower) ||
          (a.baseTitleLower &&
            a.baseTitleLower === b.baseTitleLower &&
            (a.branchNumber !== null || b.branchNumber !== null));
        if (linkedByMeta) {
          if (
            a.parentChatLower === b.lowerFileName ||
            (a.branchNumber !== null && b.branchNumber === null)
          ) {
            ruleANotes.set(a.lowerFileName, b.fileName);
          } else if (
            b.parentChatLower === a.lowerFileName ||
            (b.branchNumber !== null && a.branchNumber === null)
          ) {
            ruleANotes.set(b.lowerFileName, a.fileName);
          } else {
            const later = compareTargetFilePriority(a, b) <= 0 ? b : a;
            const earlier = later === b ? a : b;
            ruleANotes.set(later.lowerFileName, earlier.fileName);
          }
        }
        continue;
      }

      if (areEntriesRelatedInSameStory(a, b, shared)) {
        unionUf(i, j);
      }
    }
  }
  const componentsMap = new Map();
  for (let i = 0; i < n; i += 1) {
    const rootIdx = findUf(i);
    if (!componentsMap.has(rootIdx)) componentsMap.set(rootIdx, []);
    componentsMap.get(rootIdx).push(nonEmptyEntries[i]);
  }

  const mergeGroups = [];
  const standaloneClusters = [];

  for (const compEntries of componentsMap.values()) {
    if (compEntries.length === 1) {
      standaloneClusters.push({ entries: compEntries, splitMeta: null });
      continue;
    }

    const acceptedClusters = partitionByRoleCompatibility(compEntries);
    for (const cluster of acceptedClusters) {
      if (cluster.entries.length <= 1) {
        standaloneClusters.push(cluster);
        continue;
      }

      const sortedTargets = [...cluster.entries].sort(compareTargetFilePriority);
      const targetEntry = sortedTargets[0];
      const activeSourceEntry = selectClusterActiveSource(cluster.entries, activeLower);
      const absorbedEntries = cluster.entries
        .filter((e) => e.lowerFileName !== targetEntry.lowerFileName)
        .sort(compareTargetFilePriority);

      const stats = simulateClusterTrieStats(cluster.entries, targetEntry, activeSourceEntry);
      const timelineTitle =
        targetEntry.customTimelineTitle ||
        cluster.entries.find((e) => Boolean(e.customTimelineTitle))?.customTimelineTitle ||
        targetEntry.customTitle ||
        targetEntry.baseTitle;

      mergeGroups.push({
        targetFile: targetEntry.fileName,
        targetTitle: resolveDisplayLabelForBranch(targetEntry),
        timelineTitle,
        activeSourceFile: activeSourceEntry.fileName,
        activeSourceTitle: resolveDisplayLabelForBranch(activeSourceEntry),
        totalSourceFiles: cluster.entries.length,
        sourceFiles: cluster.entries.map((e) => e.fileName),
        absorbedFiles: absorbedEntries.map((e) => e.fileName),
        absorbedBranches: absorbedEntries.map((e) => ({
          fileName: e.fileName,
          displayTitle: resolveDisplayLabelForBranch(e),
          branchLabel: e.branchLabel || null,
          messageCount: e.messageCount,
          lastPreview: e.lastPreview || '',
          isActiveChat: Boolean(activeLower && e.lowerFileName === activeLower),
        })),
        estimatedForkCount: stats.estimatedForkCount,
        estimatedCheckpointCount: stats.estimatedCheckpointCount,
        checkpointsPreview: stats.checkpointsPreview,
        lastPreview: activeSourceEntry.lastPreview || targetEntry.lastPreview || '',
        latestActivityMs: Math.max(...cluster.entries.map((e) => e.lastActivityMs || 0)),
        splitMeta: cluster.splitMeta || null,
        willDetachTargetMainChat: Boolean(
          targetEntry.parentChatLower &&
            !cluster.entries.some((e) => e.lowerFileName === targetEntry.parentChatLower),
        ),
      });
    }
  }

  mergeGroups.sort((a, b) => (b.latestActivityMs || 0) - (a.latestActivityMs || 0));

  const absorbedSetLower = new Set();
  const fileToTargetMap = new Map();
  for (const grp of mergeGroups) {
    fileToTargetMap.set(grp.targetFile.toLowerCase(), grp.targetFile);
    for (const abs of grp.absorbedFiles) {
      absorbedSetLower.add(abs.toLowerCase());
      fileToTargetMap.set(abs.toLowerCase(), grp.targetFile);
    }
  }

  const filesToDetachMainChat = [];

  for (const cluster of standaloneClusters) {
    const entry = cluster.entries[0];
    if (!entry) continue;
    const ruleASplitFrom = ruleANotes.get(entry.lowerFileName) || null;
    const isRoleSplit = cluster.splitMeta?.reason === 'rule-b-role-mismatch';
    const hasExistingCheckpoints =
      Array.isArray(entry.header?.chat_metadata?.nexustavern_checkpoints) &&
      entry.header.chat_metadata.nexustavern_checkpoints.length > 0;

    let reason = 'standalone';
    let divergenceIndex = null;
    let splitFromFile = null;

    if (isRoleSplit) {
      reason = 'rule-b-role-mismatch';
      divergenceIndex = cluster.splitMeta.divergenceIndex;
      splitFromFile = cluster.splitMeta.splitFromFile;
    } else if (ruleASplitFrom) {
      reason = 'rule-a-root-mismatch';
      divergenceIndex = 0;
      splitFromFile = ruleASplitFrom;
    } else if (hasExistingCheckpoints) {
      reason = 'already-migrated';
    }

    const parentPointsIntoOtherMergedGroup = Boolean(
      entry.parentChatLower &&
        (absorbedSetLower.has(entry.parentChatLower) ||
          (isRoleSplit && byLower.has(entry.parentChatLower)) ||
          (ruleASplitFrom && entry.parentChatLower === ruleASplitFrom.toLowerCase())),
    );

    if (parentPointsIntoOtherMergedGroup) {
      filesToDetachMainChat.push(entry.fileName);
    }

    keptSeparate.push({
      fileName: entry.fileName,
      displayTitle: resolveDisplayLabelForBranch(entry),
      reason,
      divergenceIndex,
      splitFromFile,
      messageCount: entry.messageCount,
      lastPreview: entry.lastPreview || '',
      willDetachMainChat: parentPointsIntoOtherMergedGroup,
    });
  }

  const replacementActiveFile =
    activeLower && fileToTargetMap.has(activeLower)
      ? fileToTargetMap.get(activeLower)
      : activeChatFile || '';

  const absorbedFileCount = mergeGroups.reduce((acc, g) => acc + g.absorbedFiles.length, 0);
  const estimatedForkCount = mergeGroups.reduce((acc, g) => acc + g.estimatedForkCount, 0);
  const estimatedCheckpointCount = mergeGroups.reduce(
    (acc, g) => acc + g.estimatedCheckpointCount,
    0,
  );

  return {
    canMerge: mergeGroups.length > 0,
    scopeRootFile: scopeRootFile || null,
    scopeTitle,
    mergeGroups,
    keptSeparate,
    filesToDetachMainChat,
    replacementActiveFile,
    summary: {
      mergeableGroupCount: mergeGroups.length,
      absorbedFileCount,
      targetFileCount: mergeGroups.length,
      estimatedForkCount,
      estimatedCheckpointCount,
      keptSeparateCount: keptSeparate.length,
    },
  };
}

export { mergeLegacyBranchGroup } from './legacyBranchTrieMerge.js';
