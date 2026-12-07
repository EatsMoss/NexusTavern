import {
  createCheckpointRecord,
  readSwipeCheckpoint,
  writeSwipeCheckpoint,
  collectChatCheckpointsIndex,
  resolveMessageActiveSwipeId,
} from './chatCheckpoints.js';
import {
  getActiveMessageText,
  enrichLegacyMergeEntry,
  compareTargetFilePriority,
  compareActiveLeafPriority,
  selectClusterActiveSource,
  resolveDisplayLabelForBranch,
} from './legacyBranchMerger.js';

const ATTACHMENT_EXTRA_KEYS = ['media', 'image', 'title', 'files', 'file'];
const SWIPE_METADATA_EXTRA_KEYS = [
  'bias',
  'token_count',
  'api',
  'model',
  'reasoning',
  'reasoning_duration',
  'time_spent',
  'token_usage',
  'fallback_info',
  'world_info_activated',
  ...ATTACHMENT_EXTRA_KEYS,
];

function estimateTokensFallback(text) {
  if (!text) return 0;
  return Math.max(1, Math.ceil(String(text).length / 3.8));
}

function extractSwipeInfoSnapshot(msg, swipeId, isActiveSwipe, swipeText) {
  const existingInfo =
    Array.isArray(msg?.swipe_info) &&
    msg.swipe_info[swipeId] &&
    typeof msg.swipe_info[swipeId] === 'object'
      ? structuredClone(msg.swipe_info[swipeId])
      : null;

  const baseExtra =
    existingInfo?.extra && typeof existingInfo.extra === 'object'
      ? { ...existingInfo.extra }
      : {};

  if (isActiveSwipe && msg?.extra && typeof msg.extra === 'object') {
    for (const [key, val] of Object.entries(msg.extra)) {
      if (key === 'nexustavern') continue;
      if (baseExtra[key] === undefined || baseExtra[key] === '' || baseExtra[key] === null) {
        baseExtra[key] = structuredClone(val);
      }
    }
  }

  if (baseExtra.token_count === undefined || baseExtra.token_count === null) {
    baseExtra.token_count = estimateTokensFallback(swipeText);
  }

  const sendDate = String(existingInfo?.send_date || msg?.send_date || '');
  const genStarted =
    existingInfo?.gen_started ?? (isActiveSwipe ? msg?.gen_started : undefined);
  const genFinished =
    existingInfo?.gen_finished ?? (isActiveSwipe ? msg?.gen_finished : undefined);

  return {
    ...(existingInfo || {}),
    send_date: sendDate,
    ...(genStarted !== undefined && genStarted !== null ? { gen_started: genStarted } : {}),
    ...(genFinished !== undefined && genFinished !== null ? { gen_finished: genFinished } : {}),
    extra: baseExtra,
  };
}

function mergeTwoSwipeInfos(primary, secondary) {
  if (!primary) return secondary ? structuredClone(secondary) : { send_date: '', extra: {} };
  if (!secondary) return structuredClone(primary);

  const merged = structuredClone(primary);
  if (!merged.send_date && secondary.send_date) {
    merged.send_date = secondary.send_date;
  }
  if (!merged.gen_started && secondary.gen_started) {
    merged.gen_started = secondary.gen_started;
  }
  if (!merged.gen_finished && secondary.gen_finished) {
    merged.gen_finished = secondary.gen_finished;
  }

  merged.extra = merged.extra && typeof merged.extra === 'object' ? merged.extra : {};
  const secExtra = secondary.extra && typeof secondary.extra === 'object' ? secondary.extra : {};

  for (const [k, v] of Object.entries(secExtra)) {
    if (k === 'nexustavern') {
      const curNt =
        merged.extra.nexustavern && typeof merged.extra.nexustavern === 'object'
          ? merged.extra.nexustavern
          : {};
      const secNt = v && typeof v === 'object' ? v : {};
      const combinedNt = { ...secNt, ...curNt };
      if (Object.keys(combinedNt).length > 0) {
        merged.extra.nexustavern = combinedNt;
      }
      continue;
    }
    if (
      merged.extra[k] === undefined ||
      merged.extra[k] === null ||
      merged.extra[k] === ''
    ) {
      merged.extra[k] = structuredClone(v);
    }
  }

  return merged;
}

function syncTopLevelMessageWithActiveSwipe(baseMsg, swipes, swipeInfo, activeSwipeId) {
  const next = structuredClone(baseMsg);
  const activeText = String(swipes[activeSwipeId] ?? '');
  const activeInfo = swipeInfo[activeSwipeId] || { send_date: next.send_date || '', extra: {} };
  const activeExtra = activeInfo.extra || {};

  next.mes = activeText;
  next.swipes = swipes;
  next.swipe_id = activeSwipeId;
  next.swipe_info = swipeInfo;

  if (activeInfo.send_date) {
    next.send_date = activeInfo.send_date;
  }
  if (activeInfo.gen_started !== undefined) {
    next.gen_started = activeInfo.gen_started;
  } else {
    delete next.gen_started;
  }
  if (activeInfo.gen_finished !== undefined) {
    next.gen_finished = activeInfo.gen_finished;
  } else {
    delete next.gen_finished;
  }

  const nextTopExtra =
    next.extra && typeof next.extra === 'object' ? structuredClone(next.extra) : {};
  for (const key of SWIPE_METADATA_EXTRA_KEYS) {
    delete nextTopExtra[key];
  }
  delete nextTopExtra.nexustavern;

  for (const [key, val] of Object.entries(activeExtra)) {
    if (key === 'nexustavern') continue;
    nextTopExtra[key] = structuredClone(val);
  }
  next.extra = nextTopExtra;

  return next;
}

function countContinuedVariantsOnMergedMessage(mergedMsg) {
  if (!mergedMsg || typeof mergedMsg !== 'object') return 0;
  const swipes =
    Array.isArray(mergedMsg.swipes) && mergedMsg.swipes.length > 0
      ? mergedMsg.swipes
      : [String(mergedMsg.mes ?? '')];
  const activeId = resolveMessageActiveSwipeId(mergedMsg);
  let count = 0;

  for (let s = 0; s < swipes.length; s += 1) {
    if (s === activeId) {
      count += 1;
      continue;
    }
    const info = mergedMsg.swipe_info?.[s];
    const hasRef = Boolean(info?.extra?.nexustavern?.continuation);
    const cp = readSwipeCheckpoint(mergedMsg, s);
    const isMergedBranchEndpoint = cp?.kind === 'merged-endpoint';
    if (hasRef || isMergedBranchEndpoint) {
      count += 1;
    }
  }
  return count;
}

export async function mergeLegacyBranchGroup(
  groupPlan,
  rawEntriesByFile,
  {
    saveContinuation,
    loadContinuation,
    nowMs = Date.now(),
  } = {},
) {
  if (typeof saveContinuation !== 'function' || typeof loadContinuation !== 'function') {
    throw new Error('saveContinuation and loadContinuation callbacks are required');
  }

  const lookupEntry = (fileName) => {
    if (rawEntriesByFile instanceof Map) {
      if (rawEntriesByFile.has(fileName)) return rawEntriesByFile.get(fileName);
      const lower = fileName.toLowerCase();
      for (const [k, v] of rawEntriesByFile.entries()) {
        if (String(k).toLowerCase() === lower) return v;
      }
      return null;
    }
    return rawEntriesByFile?.[fileName] || null;
  };

  const entries = (groupPlan.sourceFiles || []).map((fileName) => {
    const found = lookupEntry(fileName);
    if (!found) throw new Error(`Missing source chat "${fileName}" during merge`);
    return enrichLegacyMergeEntry(found);
  });

  const targetEntry =
    entries.find((e) => e.lowerFileName === groupPlan.targetFile.toLowerCase()) || entries[0];
  const activeSourceEntry =
    entries.find((e) => e.lowerFileName === groupPlan.activeSourceFile.toLowerCase()) ||
    selectClusterActiveSource(entries, '');

  const continuationRefs = new Set();
  let forkCount = 0;

  async function buildMergedTail(subset, depth, activeFocusEntry) {
    const continuing = subset.filter((e) => e.messages.length > depth);
    if (continuing.length === 0) return [];

    const orderedContinuing = [...continuing].sort((a, b) => {
      const aFocus = a.lowerFileName === activeFocusEntry.lowerFileName ? 0 : 1;
      const bFocus = b.lowerFileName === activeFocusEntry.lowerFileName ? 0 : 1;
      if (aFocus !== bFocus) return aFocus - bFocus;
      return compareTargetFilePriority(a, b);
    });

    const variantGroupsMap = new Map();
    for (const entry of orderedContinuing) {
      const text = getActiveMessageText(entry.messages[depth]);
      if (!variantGroupsMap.has(text)) {
        variantGroupsMap.set(text, { text, entries: [] });
      }
      variantGroupsMap.get(text).entries.push(entry);
    }

    const swipeCatalog = new Map();
    for (const entry of orderedContinuing) {
      const msg = entry.messages[depth];
      const rawSwipes =
        Array.isArray(msg.swipes) && msg.swipes.length > 0
          ? msg.swipes.map((s) => String(s ?? ''))
          : [String(msg.mes ?? '')];
      const entryActiveId = resolveMessageActiveSwipeId(msg);

      for (let sIdx = 0; sIdx < rawSwipes.length; sIdx += 1) {
        const swText = rawSwipes[sIdx];
        const isEntryActive = sIdx === entryActiveId;
        const snap = extractSwipeInfoSnapshot(msg, sIdx, isEntryActive, swText);
        const existingRef = !isEntryActive
          ? snap.extra?.nexustavern?.continuation ?? null
          : null;
        const existingCp = readSwipeCheckpoint(msg, sIdx);

        if (snap.extra?.nexustavern?.continuation) {
          const nextNt = { ...snap.extra.nexustavern };
          delete nextNt.continuation;
          if (Object.keys(nextNt).length > 0) {
            snap.extra.nexustavern = nextNt;
          } else {
            delete snap.extra.nexustavern;
          }
        }

        if (!swipeCatalog.has(swText)) {
          swipeCatalog.set(swText, {
            info: snap,
            existingContinuationRefs: new Set(),
            existingCheckpoint: existingCp || null,
          });
        } else {
          const rec = swipeCatalog.get(swText);
          rec.info = isEntryActive
            ? mergeTwoSwipeInfos(snap, rec.info)
            : mergeTwoSwipeInfos(rec.info, snap);
          if (!rec.existingCheckpoint && existingCp) {
            rec.existingCheckpoint = existingCp;
          }
        }

        if (existingRef) {
          swipeCatalog.get(swText).existingContinuationRefs.add(existingRef);
        }
      }
    }

    for (const [swText, catRec] of swipeCatalog.entries()) {
      const vGroup = variantGroupsMap.get(swText);
      const refs = Array.from(catRec.existingContinuationRefs);
      if (vGroup && refs.length > 0) {
        for (let rIdx = 0; rIdx < refs.length; rIdx += 1) {
          const loadedTail = await loadContinuation(refs[rIdx]);
          if (Array.isArray(loadedTail) && loadedTail.length > 0) {
            const prefixMsgs = vGroup.entries[0].messages.slice(0, depth + 1);
            vGroup.entries.push(
              enrichLegacyMergeEntry({
                fileName: `__existing_continuation_${depth}_${rIdx}.jsonl`,
                header: {},
                messages: [...prefixMsgs, ...loadedTail],
                isVirtualContinuation: true,
              }),
            );
          }
        }
        catRec.existingContinuationRefs.clear();
      } else if (!vGroup && refs.length > 1) {
        const virtualEntries = [];
        const basePrefix = orderedContinuing[0].messages.slice(0, depth);
        const stubCurrent = {
          ...orderedContinuing[0].messages[depth],
          mes: swText,
          swipes: [swText],
          swipe_id: 0,
          swipe_info: [structuredClone(catRec.info)],
        };
        for (let rIdx = 0; rIdx < refs.length; rIdx += 1) {
          const loadedTail = await loadContinuation(refs[rIdx]);
          if (Array.isArray(loadedTail) && loadedTail.length > 0) {
            virtualEntries.push(
              enrichLegacyMergeEntry({
                fileName: `__existing_continuation_${depth}_${rIdx}.jsonl`,
                header: {},
                messages: [...basePrefix, stubCurrent, ...loadedTail],
                isVirtualContinuation: true,
              }),
            );
          }
        }
        if (virtualEntries.length > 0) {
          variantGroupsMap.set(swText, { text: swText, entries: virtualEntries });
          catRec.existingContinuationRefs.clear();
        }
      }
    }

    const activeVariantText = getActiveMessageText(activeFocusEntry.messages[depth]);
    if (variantGroupsMap.size > 1 && depth >= 1) {
      forkCount += 1;
    }

    const finalSwipes = Array.from(swipeCatalog.keys());
    for (const vText of variantGroupsMap.keys()) {
      if (!swipeCatalog.has(vText)) {
        finalSwipes.push(vText);
        swipeCatalog.set(vText, {
          info: { send_date: '', extra: { token_count: estimateTokensFallback(vText) } },
          existingContinuationRefs: new Set(),
          existingCheckpoint: null,
        });
      }
    }

    let finalSwipeInfo = finalSwipes.map((swText) =>
      structuredClone(swipeCatalog.get(swText).info),
    );
    const swipeIndexByText = new Map(finalSwipes.map((t, idx) => [t, idx]));
    const assignCheckpointIfEmpty = (sIdx, record) => {
      const holder = { swipes: finalSwipes, swipe_id: sIdx, swipe_info: finalSwipeInfo };
      if (!readSwipeCheckpoint(holder, sIdx)) {
        writeSwipeCheckpoint(holder, sIdx, record);
        finalSwipeInfo = holder.swipe_info;
      }
    };

    let activeTailMessages = [];

    for (const [vText, vGroup] of variantGroupsMap.entries()) {
      const sIdx = swipeIndexByText.get(vText);
      const isSubtreeActiveVariant = vText === activeVariantText;
      const realGroupEntries = vGroup.entries.filter((e) => !e.isVirtualContinuation);

      const groupFocus = isSubtreeActiveVariant
        ? activeFocusEntry
        : selectClusterActiveSource(
            realGroupEntries.length > 0 ? realGroupEntries : vGroup.entries,
            '',
          );

      const deeperEntries = vGroup.entries.filter((e) => e.messages.length > depth + 1);
      const terminatingAtNext = realGroupEntries.filter((e) => e.messages.length === depth + 1);

      let branchTail = [];
      if (deeperEntries.length > 0) {
        branchTail = await buildMergedTail(deeperEntries, depth + 1, groupFocus);
      }

      if (branchTail.length > 0) {
        const nextMsg = branchTail[0];
        const nextContinuedVariants = countContinuedVariantsOnMergedMessage(nextMsg);
        if (nextContinuedVariants > 1) {
          const intermediateTitled = terminatingAtNext.find((e) => Boolean(e.customTitle));
          assignCheckpointIfEmpty(
            sIdx,
            createCheckpointRecord({
              label: intermediateTitled?.customTitle || `Fork · Msg #${depth + 1}`,
              kind: 'merged-fork',
              createdAt: nowMs,
            }),
          );
        } else {
          const customIntermediate = terminatingAtNext.find(
            (e) =>
              Boolean(e.customTitle) &&
              e.lowerFileName !== targetEntry.lowerFileName &&
              e.lowerFileName !== activeSourceEntry.lowerFileName,
          );
          if (customIntermediate) {
            assignCheckpointIfEmpty(
              sIdx,
              createCheckpointRecord({
                label: customIntermediate.customTitle,
                kind: 'merged-fork',
                createdAt: nowMs,
              }),
            );
          }
        }
      }

      const isGlobalActiveTip =
        realGroupEntries.some((e) => e.lowerFileName === activeSourceEntry.lowerFileName) &&
        activeSourceEntry.messages.length === depth + 1 &&
        branchTail.length === 0;

      if (branchTail.length === 0 && !isGlobalActiveTip && realGroupEntries.length > 0) {
        const bestLeaf = [...realGroupEntries].sort((a, b) => {
          if (Boolean(a.customTitle) !== Boolean(b.customTitle)) {
            return a.customTitle ? -1 : 1;
          }
          return compareActiveLeafPriority(a, b, '');
        })[0];
        assignCheckpointIfEmpty(
          sIdx,
          createCheckpointRecord({
            label: resolveDisplayLabelForBranch(bestLeaf),
            kind: 'merged-endpoint',
            createdAt: nowMs,
          }),
        );
      }

      if (isSubtreeActiveVariant) {
        activeTailMessages = branchTail;
      } else if (branchTail.length > 0) {
        const ref = await saveContinuation(branchTail);
        if (ref) {
          continuationRefs.add(ref);
          const targetInfo = finalSwipeInfo[sIdx];
          targetInfo.extra = targetInfo.extra || {};
          targetInfo.extra.nexustavern = {
            ...(targetInfo.extra.nexustavern || {}),
            continuation: ref,
          };
        }
      }
    }
    for (const [swText, catRec] of swipeCatalog.entries()) {
      if (variantGroupsMap.has(swText)) continue;
      const refs = Array.from(catRec.existingContinuationRefs);
      if (refs.length === 1) {
        const sIdx = swipeIndexByText.get(swText);
        const targetInfo = finalSwipeInfo[sIdx];
        targetInfo.extra = targetInfo.extra || {};
        targetInfo.extra.nexustavern = {
          ...(targetInfo.extra.nexustavern || {}),
          continuation: refs[0],
        };
      }
    }

    const chosenActiveSwipeId = Math.max(0, swipeIndexByText.get(activeVariantText) ?? 0);
    const baseMessageTemplate =
      activeFocusEntry.messages[depth] || orderedContinuing[0].messages[depth];
    const mergedHeadMsg = syncTopLevelMessageWithActiveSwipe(
      baseMessageTemplate,
      finalSwipes,
      finalSwipeInfo,
      chosenActiveSwipeId,
    );

    return [mergedHeadMsg, ...activeTailMessages];
  }

  const mergedMessages = await buildMergedTail(entries, 0, activeSourceEntry);

  const baseHeader =
    targetEntry.header && typeof targetEntry.header === 'object'
      ? structuredClone(targetEntry.header)
      : {};
  const activeHeader =
    activeSourceEntry.header && typeof activeSourceEntry.header === 'object'
      ? activeSourceEntry.header
      : {};

  const nextMeta = { ...(baseHeader.chat_metadata || {}) };
  delete nextMeta.main_chat;
  delete nextMeta.bbFork;

  if (activeHeader.chat_metadata?.persona) {
    nextMeta.persona = activeHeader.chat_metadata.persona;
  }
  if (
    activeHeader.chat_metadata?.variables &&
    typeof activeHeader.chat_metadata.variables === 'object'
  ) {
    nextMeta.variables = {
      ...(nextMeta.variables || {}),
      ...activeHeader.chat_metadata.variables,
    };
  }
  if (!nextMeta.timeline_title && groupPlan.timelineTitle) {
    const cleanStem = targetEntry.baseTitle;
    if (groupPlan.timelineTitle !== cleanStem) {
      nextMeta.timeline_title = groupPlan.timelineTitle;
    }
  }

  const checkpoints = await collectChatCheckpointsIndex(mergedMessages, {
    loadContinuation,
  });
  if (checkpoints.length > 0) {
    nextMeta.nexustavern_checkpoints = checkpoints;
  } else {
    delete nextMeta.nexustavern_checkpoints;
  }

  const mergedHeader = {
    ...baseHeader,
    ...(activeHeader.user_name ? { user_name: activeHeader.user_name } : {}),
    ...(baseHeader.character_name || activeHeader.character_name
      ? { character_name: baseHeader.character_name || activeHeader.character_name }
      : {}),
    chat_metadata: nextMeta,
  };

  return {
    targetFile: targetEntry.fileName,
    activeSourceFile: activeSourceEntry.fileName,
    absorbedFiles: groupPlan.absorbedFiles.slice(),
    header: mergedHeader,
    messages: mergedMessages,
    checkpoints,
    forkCount,
    continuationRefs: Array.from(continuationRefs),
  };
}
