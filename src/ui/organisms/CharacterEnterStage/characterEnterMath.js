import { buildTimelineForest } from '@core/chats/timelineForest.js';

/**
 * Pure geometry & timeline descriptor utilities for `CharacterEnterStage`.
 * Computes distortion-free GPU FLIP transforms (`translate3d` + uniform `scale` +
 * focal-aligned `clip-path`) from the centered 2:3 hero portrait to either a
 * desktop 2:3 message portrait (`80×120px`) or a compact mobile square avatar (`36×36px`).
 */

function parseBranchFromChatFile(fileName = '') {
  const stem = String(fileName || '').replace(/\.jsonl$/i, '').trim();
  if (!stem) {
    return { baseTitle: '', branchNumber: null };
  }

  const suffixMatch = stem.match(/^(.+?)\s*-\s*Branch\s*#(\d+)$/i);
  if (suffixMatch) {
    const num = Number(suffixMatch[2]);
    return {
      baseTitle: suffixMatch[1].trim(),
      branchNumber: Number.isFinite(num) && num > 0 ? num : null,
    };
  }

  const prefixMatch = stem.match(/^Branch\s*#(\d+)\s*-\s*(.+)$/i);
  if (prefixMatch) {
    const num = Number(prefixMatch[1]);
    return {
      baseTitle: prefixMatch[2].trim(),
      branchNumber: Number.isFinite(num) && num > 0 ? num : null,
    };
  }

  return {
    baseTitle: stem,
    branchNumber: null,
  };
}

function resolveNumbersFromChats(chats, cleanFile) {
  if (!Array.isArray(chats) || chats.length === 0) {
    return { chatNumber: 1, derivedBranchNumber: null, totalRoots: 0 };
  }

  const forest = buildTimelineForest(chats);
  if (!forest.groups.length) {
    return { chatNumber: 1, derivedBranchNumber: null, totalRoots: 0 };
  }

  // Order root chats chronologically (oldest created = Chat #1, newest = Chat #N)
  // with deterministic fileName tie-breaking so Chat #N never jumps on message edits.
  const chronologicalGroups = [...forest.groups].sort((a, b) => {
    const tsA = Number(a.rootNode?.timestampMs) || 0;
    const tsB = Number(b.rootNode?.timestampMs) || 0;
    if (tsA !== tsB) return tsA - tsB;
    return String(a.rootFile || '').localeCompare(String(b.rootFile || ''));
  });

  if (!cleanFile) {
    return {
      chatNumber: chronologicalGroups.length + 1,
      derivedBranchNumber: null,
      totalRoots: chronologicalGroups.length,
    };
  }

  const lower = cleanFile.toLowerCase();
  let matchedNode = forest.byFile.get(cleanFile) || null;
  if (!matchedNode) {
    for (const node of forest.byFile.values()) {
      if (node.fileName.toLowerCase() === lower) {
        matchedNode = node;
        break;
      }
    }
  }

  if (!matchedNode) {
    return { chatNumber: 1, derivedBranchNumber: null, totalRoots: chronologicalGroups.length };
  }

  const groupIdx = chronologicalGroups.findIndex((g) => g.rootFile === matchedNode.rootFile);
  const chatNumber = groupIdx >= 0 ? groupIdx + 1 : 1;

  if (!matchedNode.parentFile) {
    return {
      chatNumber,
      derivedBranchNumber: 1,
      totalRoots: chronologicalGroups.length,
    };
  }

  const group = groupIdx >= 0 ? chronologicalGroups[groupIdx] : null;
  if (matchedNode.branchNumber && matchedNode.branchNumber > 0) {
    return {
      chatNumber,
      derivedBranchNumber: matchedNode.branchNumber,
      totalRoots: chronologicalGroups.length,
    };
  }

  if (group) {
    const nonRootNodes = group.allNodes.filter((n) => Boolean(n.parentFile));
    const childIdx = nonRootNodes.findIndex((n) => n.fileName === matchedNode.fileName);
    if (childIdx >= 0) {
      return {
        chatNumber,
        derivedBranchNumber: childIdx + 2,
        totalRoots: chronologicalGroups.length,
      };
    }
  }

  return {
    chatNumber,
    derivedBranchNumber: Math.max(2, (Number(matchedNode.depth) || 1) + 1),
    totalRoots: chronologicalGroups.length,
  };
}

/**
 * Resolves concise, scannable chat & branch numbers displayed while entering a character's chat.
 * Contains strictly the chat number and branch/intro number — no status eyebrows or message/chat totals.
 */
export function resolveCharacterTimelineDescriptor({
  activeChatFile = '',
  chats = null,
  chatNumber: explicitChatNumber = null,
  branchNumber: explicitBranchNumber = null,
  isBranchChild = false,
  branchDepth = 0,
  activeIntroIdx = 0,
  loading = false,
} = {}) {
  const cleanFile = String(activeChatFile || '').trim();
  const fromChats = resolveNumbersFromChats(chats, cleanFile);
  const resolvedChatNum =
    Number.isFinite(Number(explicitChatNumber)) && Number(explicitChatNumber) > 0
      ? Math.floor(Number(explicitChatNumber))
      : fromChats.chatNumber;
  const chatLabel = `Chat #${resolvedChatNum}`;

  if (loading && !cleanFile) {
    const branchLabel = 'Branch #1';
    return {
      variant: 'main',
      chatNumber: resolvedChatNum,
      branchNumber: 1,
      chatLabel,
      branchLabel,
      title: `${chatLabel} · ${branchLabel}`,
    };
  }

  if (!cleanFile) {
    const introNum = Math.max(1, (Number(activeIntroIdx) || 0) + 1);
    const branchLabel = `Intro #${introNum}`;
    return {
      variant: 'intro',
      chatNumber: resolvedChatNum,
      branchNumber: introNum,
      chatLabel,
      branchLabel,
      title: `${chatLabel} · ${branchLabel}`,
    };
  }

  const parsed = parseBranchFromChatFile(cleanFile);
  const isBranched = Boolean(
    parsed.branchNumber ||
      isBranchChild ||
      branchDepth > 0 ||
      (fromChats.derivedBranchNumber && fromChats.derivedBranchNumber > 1),
  );

  const resolvedBranchNum =
    Number.isFinite(Number(explicitBranchNumber)) && Number(explicitBranchNumber) > 0
      ? Math.floor(Number(explicitBranchNumber))
      : parsed.branchNumber ||
        fromChats.derivedBranchNumber ||
        (isBranched ? Math.max(2, (Number(branchDepth) || 1) + 1) : 1);

  const branchLabel = `Branch #${resolvedBranchNum}`;

  return {
    variant: isBranched ? 'branch' : 'main',
    chatNumber: resolvedChatNum,
    branchNumber: resolvedBranchNum,
    chatLabel,
    branchLabel,
    title: `${chatLabel} · ${branchLabel}`,
  };
}

function roundMetric(value) {
  return Math.round(Number(value) * 1000) / 1000;
}

/**
 * Computes a distortion-free FLIP transform that lands `sourceRect` (`object-position: center 20%`)
 * onto `targetRect` (`object-position: center 20%`) using `transform-origin: center center`.
 *
 * - When source and target share the same aspect ratio (desktop `2:3 -> 2:3`), `clipPath` stays
 *   an uncropped `inset(0px 0px 0px 0px round <scaledRadius>px)`.
 * - When target has a different aspect ratio (mobile `2:3 -> 1:1`), uniform cover scaling is
 *   paired with an exact `20% / 80%` vertical/horizontal `clip-path` inset so the portrait
 *   never stretches or shifts its focal point on arrival.
 */
export function computePortraitFlightTransform(
  sourceRect,
  targetRect,
  {
    sourceRadiusPx = 12,
    targetRadiusPx = 7,
    focalX = 0.5,
    focalY = 0.2,
  } = {},
) {
  if (
    !sourceRect ||
    !targetRect ||
    !(sourceRect.width > 0) ||
    !(sourceRect.height > 0) ||
    !(targetRect.width > 0) ||
    !(targetRect.height > 0)
  ) {
    return null;
  }

  const sw = sourceRect.width;
  const sh = sourceRect.height;
  const tw = targetRect.width;
  const th = targetRect.height;

  const scaleX = tw / sw;
  const scaleY = th / sh;
  const scale = Math.max(scaleX, scaleY);

  const visibleUnscaledW = Math.min(sw, tw / scale);
  const visibleUnscaledH = Math.min(sh, th / scale);

  const cropW = Math.max(0, sw - visibleUnscaledW);
  const cropH = Math.max(0, sh - visibleUnscaledH);

  const insetLeft = cropW * focalX;
  const insetRight = cropW * (1 - focalX);
  const insetTop = cropH * focalY;
  const insetBottom = cropH * (1 - focalY);

  // Visible window center offset relative to the uncropped element center `(sw/2, sh/2)`
  const visibleOffsetX = (insetLeft - insetRight) / 2;
  const visibleOffsetY = (insetTop - insetBottom) / 2;

  const sourceCenterX = sourceRect.left + sw / 2;
  const sourceCenterY = sourceRect.top + sh / 2;
  const targetCenterX = targetRect.left + tw / 2;
  const targetCenterY = targetRect.top + th / 2;

  const dx = roundMetric(targetCenterX - sourceCenterX - visibleOffsetX * scale);
  const dy = roundMetric(targetCenterY - sourceCenterY - visibleOffsetY * scale);
  const cleanScale = roundMetric(scale);

  const startRadius = roundMetric(Math.max(0, sourceRadiusPx));
  const endUnscaledRadius = roundMetric(Math.max(0, targetRadiusPx / scale));
  const needsAspectCrop = insetTop > 0.25 || insetBottom > 0.25 || insetLeft > 0.25 || insetRight > 0.25;

  const fromClipPath = needsAspectCrop ? `inset(0px 0px 0px 0px round ${startRadius}px)` : 'none';
  const toClipPath = needsAspectCrop
    ? `inset(${roundMetric(insetTop)}px ${roundMetric(insetRight)}px ${roundMetric(insetBottom)}px ${roundMetric(insetLeft)}px round ${endUnscaledRadius}px)`
    : 'none';

  return {
    dx,
    dy,
    scale: cleanScale,
    needsAspectCrop,
    fromBorderRadius: `${startRadius}px`,
    toBorderRadius: `${endUnscaledRadius}px`,
    insetTop: roundMetric(insetTop),
    insetRight: roundMetric(insetRight),
    insetBottom: roundMetric(insetBottom),
    insetLeft: roundMetric(insetLeft),
    fromTransform: 'translate3d(0px, 0px, 0px) scale(1)',
    toTransform: `translate3d(${dx}px, ${dy}px, 0px) scale(${cleanScale})`,
    fromClipPath,
    toClipPath,
  };
}
