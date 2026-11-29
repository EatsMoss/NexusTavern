import { apiFetchJson, getAuthorizedAssetUrl } from '@core/api/apiClient.js';

export function isDemoCardId(id) {
  return /^(?:c\d+|c_\d+)$/.test(String(id || ''));
}

function appendCacheVersion(url, lastModified) {
  if (!url) return url;
  const ts = lastModified ? new Date(lastModified).getTime() : 0;
  const sep = url.includes('?') ? '&' : '?';
  return ts ? `${url}${sep}v=${ts}&tv=3` : `${url}${sep}tv=3`;
}

const CHAT_PREVIEW_REASONING_RE =
  /<(?:think|thinking|reasoning|thought)>[\s\S]*?<\/(?:think|thinking|reasoning|thought)>/gi;

function parseOptionalTimestampMs(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return raw;
  }
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Date.parse(raw.trim());
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 0;
}

/**
 * Resolves the precomputed numeric timestamp for `Latest Messages` sorting.
 * Returns `> 0` strictly when the entity has at least one real message; cards/groups
 * with `0` messages (or empty header-only `.jsonl` files) resolve to `0` so they
 * always sink to the bottom instead of floating above active chats.
 */
export function computeLastMessageTimestampMs(entity) {
  if (!entity) return 0;

  const explicitMsgCount =
    entity.latestChatMessageCount !== undefined && entity.latestChatMessageCount !== null
      ? Number(entity.latestChatMessageCount)
      : null;

  if (explicitMsgCount !== null && Number.isFinite(explicitMsgCount)) {
    if (explicitMsgCount <= 0) return 0;
    return (
      parseOptionalTimestampMs(entity.latestChatLastMessageAt) ||
      parseOptionalTimestampMs(entity.latestChatMtime) ||
      0
    );
  }

  const explicitChatsCount =
    entity.chatsCount !== undefined && entity.chatsCount !== null
      ? Number(entity.chatsCount)
      : null;
  if (explicitChatsCount !== null && Number.isFinite(explicitChatsCount) && explicitChatsCount <= 0) {
    return 0;
  }

  if (entity.latestChatLastMessageAt !== undefined) {
    return parseOptionalTimestampMs(entity.latestChatLastMessageAt);
  }

  return parseOptionalTimestampMs(entity.latestChatMtime);
}

/**
 * Resolves the numeric timestamp for `Recently Added` sorting.
 */
export function computeAddedTimestampMs(entity) {
  if (!entity) return 0;
  const added = parseOptionalTimestampMs(entity.dateAdded);
  if (added > 0) return added;
  return parseOptionalTimestampMs(entity.lastModified);
}

/**
 * Precomputes the numeric sort timestamp once at card/group normalization so
 * `sortCards` never invokes `Date.parse()` thousands of times inside `Array.sort`.
 */
export function computeCardSortTimestampMs(entity) {
  return computeLastMessageTimestampMs(entity);
}

/**
 * Strips CoT blocks, HTML comments/tags, and collapses whitespace into a single-line
 * snippet (max 220 chars) matching server-side `cardStore.js` preview extraction.
 */
export function cleanChatPreviewSnippet(rawText) {
  if (!rawText) return '';
  return String(rawText)
    .replace(CHAT_PREVIEW_REASONING_RE, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 220);
}

function extractMessageSnippetCandidate(msg) {
  if (!msg || typeof msg !== 'object') return null;
  const rawText = msg.text !== undefined ? msg.text : msg.mes;
  const cleaned = cleanChatPreviewSnippet(rawText);
  const hasAttachments =
    Array.isArray(msg.attachments) && msg.attachments.length > 0;
  const preview = cleaned || (hasAttachments ? '[Attachment]' : '');
  if (!preview) return null;
  const sender = String(msg.sender ?? msg.name ?? '').trim();
  const isUser = Boolean(msg.isUser ?? msg.is_user);
  return { preview, sender, isUser };
}

function resolveLatestChatMtimeIso(chats = [], fallbackMtimeIso = null) {
  let maxMs = 0;
  if (Array.isArray(chats)) {
    for (let i = 0; i < chats.length; i += 1) {
      const c = chats[i];
      if (!c) continue;
      const ms =
        typeof c.lastModifiedMs === 'number' && Number.isFinite(c.lastModifiedMs)
          ? c.lastModifiedMs
          : c.lastModifiedIso
            ? Date.parse(c.lastModifiedIso)
            : 0;
      if (Number.isFinite(ms) && ms > maxMs) {
        maxMs = ms;
      }
    }
  }
  if (fallbackMtimeIso) {
    const fbMs =
      typeof fallbackMtimeIso === 'number'
        ? fallbackMtimeIso
        : Date.parse(String(fallbackMtimeIso));
    if (Number.isFinite(fbMs) && fbMs > maxMs) {
      maxMs = fbMs;
    }
  }
  return maxMs > 0 ? new Date(maxMs).toISOString() : null;
}

function parseClientChatStampMs(raw = '') {
  const str = String(raw || '').trim();
  if (!str || str === 'Saved') return 0;
  if (/^\d{10,15}$/.test(str)) {
    const num = Number(str);
    return num < 1e11 ? num * 1000 : num;
  }
  const emb = str.match(
    /(\d{4})-(\d{1,2})-(\d{1,2})\s*@\s*(\d{1,2})h\s*(\d{1,2})m\s*(\d{1,2})s(?:\s*(\d{1,3})ms)?/,
  );
  if (emb) {
    const ts = new Date(
      Number(emb[1]),
      Number(emb[2]) - 1,
      Number(emb[3]),
      Number(emb[4]),
      Number(emb[5]),
      Number(emb[6]),
      Number(emb[7] || 0),
    ).getTime();
    if (Number.isFinite(ts) && ts > 0) return ts;
  }
  const parsed = Date.parse(str.replace(/(\d)(am|pm)\b/i, '$1 $2'));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function resolveChatEntryMtimeMs(entry) {
  if (!entry) return 0;
  if (typeof entry.lastModifiedMs === 'number' && Number.isFinite(entry.lastModifiedMs)) {
    return entry.lastModifiedMs;
  }
  const parsed = entry.lastModifiedIso ? Date.parse(entry.lastModifiedIso) : 0;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

/**
 * Derives an atomic delta patch (`chatsCount`, `latestChatPreview`, `latestChatSender`,
 * `latestChatIsUser`, `latestChatMtime`, `latestChatMessageCount`, `latestChatLastMessageAt`)
 * for a single character card from its local chat list and/or active message window.
 */
export function deriveCardChatSummaryPatch({
  chatsCount,
  chats = [],
  activeChatFile = '',
  activeMessages = null,
  activeTotalMessages = null,
  fallbackMtimeIso = null,
} = {}) {
  const safeChats = Array.isArray(chats) ? chats : [];
  const resolvedCount = Math.max(
    0,
    Number(chatsCount !== undefined ? chatsCount : safeChats.length) || 0,
  );

  if (resolvedCount === 0) {
    return {
      chatsCount: 0,
      latestChatPreview: '',
      latestChatSender: '',
      latestChatIsUser: false,
      latestChatMtime: null,
      latestChatLastMessageAt: null,
      latestChatMessageCount: 0,
    };
  }

  const cleanActive = String(activeChatFile || '').trim().toLowerCase();
  const activeEntry = cleanActive
    ? safeChats.find((c) => String(c?.fileName || '').toLowerCase() === cleanActive)
    : null;
  const substantiveEntry = safeChats.find(
    (c) => c && (Number(c.messageCount ?? 0) > 1 || Boolean(c.hasUserMessages)),
  );
  const nonEmptyEntry = safeChats.find(
    (c) => c && (c.lastPreview || c.lastMessage || Number(c.messageCount ?? 0) > 0),
  );
  const picked = activeEntry || substantiveEntry || nonEmptyEntry || safeChats[0] || null;
  const hasActiveWindow = Array.isArray(activeMessages) && activeMessages.length > 0;

  let chosenSnippet = null;
  if (hasActiveWindow) {
    for (let i = activeMessages.length - 1; i >= 0; i -= 1) {
      const candidate = extractMessageSnippetCandidate(activeMessages[i]);
      if (candidate) {
        chosenSnippet = candidate;
        break;
      }
    }
  }
  if (!chosenSnippet && picked) {
    chosenSnippet =
      extractMessageSnippetCandidate(picked.lastMessage) ||
      (picked.lastPreview
        ? { preview: cleanChatPreviewSnippet(picked.lastPreview), sender: '', isUser: false }
        : null);
  }

  let latestChatMessageCount;
  if (activeTotalMessages != null && Number.isFinite(Number(activeTotalMessages))) {
    const explicit = Math.max(0, Math.floor(Number(activeTotalMessages)));
    latestChatMessageCount = hasActiveWindow
      ? Math.max(explicit, activeMessages.length)
      : explicit;
  } else if (hasActiveWindow) {
    const tailMsg = activeMessages[activeMessages.length - 1];
    const indexBound = Number.isFinite(Number(tailMsg?.index))
      ? Math.max(0, Math.floor(Number(tailMsg.index)) + 1)
      : 0;
    const entryRef = activeEntry || (!cleanActive ? picked : null);
    const entryCount =
      entryRef && Number.isFinite(Number(entryRef.messageCount))
        ? Math.max(0, Math.floor(Number(entryRef.messageCount)))
        : 0;
    latestChatMessageCount = Math.max(activeMessages.length, indexBound, entryCount);
  } else if (picked?.messageCount != null && Number.isFinite(Number(picked.messageCount))) {
    latestChatMessageCount = Math.max(0, Math.floor(Number(picked.messageCount)));
  }

  const latestChatMtime = resolveLatestChatMtimeIso(safeChats, fallbackMtimeIso);
  const rawFbMs = fallbackMtimeIso
    ? typeof fallbackMtimeIso === 'number'
      ? fallbackMtimeIso
      : Date.parse(String(fallbackMtimeIso))
    : 0;
  const safeFbMs = Number.isFinite(rawFbMs) && rawFbMs > 0 ? rawFbMs : 0;

  const hasMessagesInPatch =
    (latestChatMessageCount !== undefined && latestChatMessageCount > 0) ||
    hasActiveWindow ||
    Boolean(chosenSnippet?.preview);

  let lastMsgMs = 0;
  if (hasActiveWindow) {
    const tailMsg = activeMessages[activeMessages.length - 1];
    const sendMs = parseClientChatStampMs(tailMsg?.send_date ?? tailMsg?.time ?? '');
    const entryMtimeMs = Math.max(resolveChatEntryMtimeMs(activeEntry), safeFbMs);
    if (sendMs > 0) {
      lastMsgMs =
        entryMtimeMs >= sendMs && entryMtimeMs - sendMs <= 120_000
          ? Math.max(sendMs, entryMtimeMs)
          : sendMs;
    } else if (entryMtimeMs > 0) {
      lastMsgMs = entryMtimeMs;
    }
  }
  if (!lastMsgMs && hasMessagesInPatch && picked) {
    const sendMs = parseClientChatStampMs(
      picked.lastSendDate ?? picked.lastMessage?.send_date ?? '',
    );
    const mtimeMs = resolveChatEntryMtimeMs(picked);
    if (sendMs > 0) {
      lastMsgMs =
        mtimeMs >= sendMs && mtimeMs - sendMs <= 120_000 ? Math.max(sendMs, mtimeMs) : sendMs;
    } else {
      lastMsgMs =
        (Number(picked.sortTimestampMs) > 0 && Number(picked.sortTimestampMs)) ||
        mtimeMs ||
        parseClientChatStampMs(picked.fileName || '');
    }
  }

  // If the currently picked chat is a brand-new 0-message branch, fall back to the
  // newest sibling chat that actually contains messages rather than reporting null or mtime.
  if (!lastMsgMs) {
    const siblingWithMessages = safeChats.find(
      (c) => c && (Number(c.messageCount ?? 0) > 0 || Boolean(c.lastPreview || c.lastMessage)),
    );
    if (siblingWithMessages) {
      const sendMs = parseClientChatStampMs(
        siblingWithMessages.lastSendDate ?? siblingWithMessages.lastMessage?.send_date ?? '',
      );
      const mtimeMs = resolveChatEntryMtimeMs(siblingWithMessages);
      if (sendMs > 0) {
        lastMsgMs =
          mtimeMs >= sendMs && mtimeMs - sendMs <= 120_000 ? Math.max(sendMs, mtimeMs) : sendMs;
      } else {
        lastMsgMs =
          (Number(siblingWithMessages.sortTimestampMs) > 0 &&
            Number(siblingWithMessages.sortTimestampMs)) ||
          mtimeMs ||
          parseClientChatStampMs(siblingWithMessages.fileName || '');
      }
    }
  }

  const latestChatLastMessageAt =
    lastMsgMs > 0
      ? new Date(lastMsgMs).toISOString()
      : hasMessagesInPatch
        ? latestChatMtime
        : null;

  return {
    chatsCount: resolvedCount,
    latestChatPreview: chosenSnippet?.preview || '',
    latestChatSender: chosenSnippet?.sender || '',
    latestChatIsUser: Boolean(chosenSnippet?.isUser),
    ...(latestChatMessageCount !== undefined ? { latestChatMessageCount } : {}),
    ...(latestChatMtime !== null ? { latestChatMtime } : {}),
    latestChatLastMessageAt,
  };
}

/**
 * Applies a delta chat summary patch to a single card in `cards`, preserving strict
 * object reference identity on the remaining N-1 cards and returning `cards` untouched
 * when nothing actually changed.
 */
export function applyCardChatSummaryPatch(cards, cardId, patch) {
  if (!Array.isArray(cards) || !cardId || !patch) return cards;
  const idx = cards.findIndex((c) => c && c.id === cardId);
  if (idx === -1) return cards;

  const current = cards[idx];
  const nextChatsCount =
    patch.chatsCount !== undefined
      ? Math.max(0, Number(patch.chatsCount) || 0)
      : (current.chatsCount ?? 0);
  const nextPreview =
    patch.latestChatPreview !== undefined
      ? String(patch.latestChatPreview || '')
      : (current.latestChatPreview ?? '');
  const nextSender =
    patch.latestChatSender !== undefined
      ? String(patch.latestChatSender || '')
      : (current.latestChatSender ?? '');
  const nextIsUser =
    patch.latestChatIsUser !== undefined
      ? Boolean(patch.latestChatIsUser)
      : Boolean(current.latestChatIsUser);
  const nextMtime =
    patch.latestChatMtime !== undefined
      ? patch.latestChatMtime
      : (current.latestChatMtime ?? null);
  const nextMessageCount =
    patch.latestChatMessageCount !== undefined
      ? patch.latestChatMessageCount === null
        ? null
        : Math.max(0, Math.floor(Number(patch.latestChatMessageCount) || 0))
      : (current.latestChatMessageCount ?? null);
  const nextLastMessageAt =
    patch.latestChatLastMessageAt !== undefined
      ? patch.latestChatLastMessageAt
      : (current.latestChatLastMessageAt ??
        (nextMessageCount !== null && nextMessageCount <= 0 ? null : nextMtime ?? null));

  const nextLastMessageTimestampMs = computeLastMessageTimestampMs({
    chatsCount: nextChatsCount,
    latestChatMessageCount: nextMessageCount,
    latestChatLastMessageAt: nextLastMessageAt,
    latestChatMtime: nextMtime,
  });
  const nextAddedTimestampMs =
    typeof current.addedTimestampMs === 'number' && Number.isFinite(current.addedTimestampMs)
      ? current.addedTimestampMs
      : computeAddedTimestampMs(current);
  const nextSortTimestampMs = nextLastMessageTimestampMs;

  if (
    current.chatsCount === nextChatsCount &&
    current.latestChatPreview === nextPreview &&
    (current.latestChatSender ?? '') === nextSender &&
    Boolean(current.latestChatIsUser) === nextIsUser &&
    (current.latestChatMtime ?? null) === nextMtime &&
    (current.latestChatMessageCount ?? null) === nextMessageCount &&
    (current.latestChatLastMessageAt ?? null) === nextLastMessageAt &&
    current.lastMessageTimestampMs === nextLastMessageTimestampMs &&
    current.addedTimestampMs === nextAddedTimestampMs &&
    current.sortTimestampMs === nextSortTimestampMs
  ) {
    return cards;
  }

  const updatedCard = {
    ...current,
    chatsCount: nextChatsCount,
    latestChatPreview: nextPreview,
    latestChatSender: nextSender,
    latestChatIsUser: nextIsUser,
    latestChatMtime: nextMtime,
    latestChatMessageCount: nextMessageCount,
    latestChatLastMessageAt: nextLastMessageAt,
    lastMessageTimestampMs: nextLastMessageTimestampMs,
    addedTimestampMs: nextAddedTimestampMs,
    sortTimestampMs: nextSortTimestampMs,
  };

  const next = cards.slice();
  next[idx] = updatedCard;
  return next;
}

/**
 * Rewrites a full-resolution or gallery thumbnail URL into its dedicated
 * smooth 128px chat portrait thumbnail URL (`?size=chat&tv=3` or `/api/thumbnails/portrait/...`).
 */
export function toChatPortraitUrl(inputUrl) {
  if (!inputUrl || typeof inputUrl !== 'string') return inputUrl || null;
  if (inputUrl.startsWith('data:') || inputUrl.startsWith('blob:')) {
    return inputUrl;
  }

  const qIdx = inputUrl.indexOf('?');
  const pathPart = qIdx !== -1 ? inputUrl.slice(0, qIdx) : inputUrl;
  const queryStr = qIdx !== -1 ? inputUrl.slice(qIdx + 1) : '';
  const params = new URLSearchParams(queryStr);

  // 1. Existing /api/thumbnails/avatar/:file or /api/thumbnails/persona/:file
  if (
    pathPart.startsWith('/api/thumbnails/avatar/') ||
    pathPart.startsWith('/api/thumbnails/persona/')
  ) {
    params.set('size', 'chat');
    params.set('tv', '3');
    return `${pathPart}?${params.toString()}`;
  }

  // 2. Already a custom portrait thumbnail
  if (pathPart.startsWith('/api/thumbnails/portrait/')) {
    params.set('tv', '3');
    return `${pathPart}?${params.toString()}`;
  }

  // 3. Custom character/intro portrait `/user-data/.nexustavern/portraits/:slug/:file`
  const portraitPrefix = '/user-data/.nexustavern/portraits/';
  if (pathPart.startsWith(portraitPrefix)) {
    const rest = pathPart.slice(portraitPrefix.length);
    const slashIdx = rest.indexOf('/');
    if (slashIdx > 0) {
      const slug = rest.slice(0, slashIdx);
      const file = rest.slice(slashIdx + 1);
      params.set('tv', '3');
      const nextUrl = `/api/thumbnails/portrait/${slug}/${file}?${params.toString()}`;
      return getAuthorizedAssetUrl(nextUrl);
    }
  }

  // 4. Full character PNG `/user-data/characters/:file`
  const charPrefix = '/user-data/characters/';
  if (pathPart.startsWith(charPrefix)) {
    const file = pathPart.slice(charPrefix.length);
    params.set('size', 'chat');
    params.set('tv', '3');
    return getAuthorizedAssetUrl(`/api/thumbnails/avatar/${file}?${params.toString()}`);
  }

  // 5. Full persona avatar `/user-data/User%20Avatars/:file`
  const personaPrefix = '/user-data/User%20Avatars/';
  if (pathPart.startsWith(personaPrefix)) {
    const file = pathPart.slice(personaPrefix.length);
    params.set('size', 'chat');
    params.set('tv', '3');
    return getAuthorizedAssetUrl(`/api/thumbnails/persona/${file}?${params.toString()}`);
  }

  return inputUrl;
}

/**
 * Reverses `toChatPortraitUrl` / gallery thumbnail URLs back to their original
 * full-resolution `/user-data/...` asset URLs so enlarged portrait viewers stay crisp.
 */
export function toFullResPortraitUrl(inputUrl) {
  if (!inputUrl || typeof inputUrl !== 'string') return inputUrl || null;
  if (inputUrl.startsWith('data:') || inputUrl.startsWith('blob:')) {
    return inputUrl;
  }

  const qIdx = inputUrl.indexOf('?');
  const pathPart = qIdx !== -1 ? inputUrl.slice(0, qIdx) : inputUrl;
  const queryStr = qIdx !== -1 ? inputUrl.slice(qIdx + 1) : '';
  const params = new URLSearchParams(queryStr);
  params.delete('size');
  params.delete('tv');
  const suffix = params.toString() ? `?${params.toString()}` : '';

  const avatarThumbPrefix = '/api/thumbnails/avatar/';
  if (pathPart.startsWith(avatarThumbPrefix)) {
    const file = pathPart.slice(avatarThumbPrefix.length);
    return getAuthorizedAssetUrl(`/user-data/characters/${file}${suffix}`);
  }

  const personaThumbPrefix = '/api/thumbnails/persona/';
  if (pathPart.startsWith(personaThumbPrefix)) {
    const file = pathPart.slice(personaThumbPrefix.length);
    return getAuthorizedAssetUrl(`/user-data/User%20Avatars/${file}${suffix}`);
  }

  const portraitThumbPrefix = '/api/thumbnails/portrait/';
  if (pathPart.startsWith(portraitThumbPrefix)) {
    const rest = pathPart.slice(portraitThumbPrefix.length);
    return getAuthorizedAssetUrl(`/user-data/.nexustavern/portraits/${rest}${suffix}`);
  }

  return inputUrl;
}

/**
 * Fetches lightweight summaries of all character cards (`GET /api/characters`).
 */
export async function fetchCharacterSummaries() {
  const res = await apiFetchJson('/api/characters');
  const characters = (res?.characters || []).map((c) => {
    const normalizedMsgCount = Number.isFinite(Number(c.latestChatMessageCount))
      ? Math.max(0, Math.floor(Number(c.latestChatMessageCount)))
      : null;
    const normalizedLastMsgAt =
      c.latestChatLastMessageAt !== undefined
        ? c.latestChatLastMessageAt
        : normalizedMsgCount !== null && normalizedMsgCount <= 0
          ? null
          : c.latestChatMtime || null;
    const lastMessageTimestampMs = computeLastMessageTimestampMs({
      ...c,
      latestChatMessageCount: normalizedMsgCount,
      latestChatLastMessageAt: normalizedLastMsgAt,
    });
    const addedTimestampMs = computeAddedTimestampMs(c);

    return {
      ...c,
      id: c.avatar,
      subtitle: String(c.subtitle || ''),
      latestChatPreview: String(c.latestChatPreview || ''),
      latestChatSender: String(c.latestChatSender || ''),
      latestChatIsUser: Boolean(c.latestChatIsUser),
      latestChatMessageCount: normalizedMsgCount,
      latestChatLastMessageAt: normalizedLastMsgAt,
      initials: String(c.name || 'CH').slice(0, 2).toUpperCase(),
      pinned: Boolean(c.fav),
      lastMessageTimestampMs,
      addedTimestampMs,
      sortTimestampMs: lastMessageTimestampMs,
      thumbnailUrl: appendCacheVersion(
        getAuthorizedAssetUrl(c.thumbnailUrl),
        c.lastModified,
      ),
      avatarUrl: appendCacheVersion(
        getAuthorizedAssetUrl(c.avatarUrl),
        c.lastModified,
      ),
    };
  });
  return {
    count: res?.count || characters.length,
    elapsedMs: res?.elapsedMs || 0,
    characters,
  };
}

function mapIntroMetaUrls(list) {
  if (!Array.isArray(list)) return [];
  return list.map((im) => ({
    ...im,
    rawPortraitUrl: im?.portraitUrl || null,
    portraitUrl: im?.portraitUrl ? getAuthorizedAssetUrl(im.portraitUrl) : null,
  }));
}

function normalizeCharacterMetaUrls(characterMeta) {
  if (!characterMeta || typeof characterMeta !== 'object') return null;
  return {
    ...characterMeta,
    introsMeta: mapIntroMetaUrls(characterMeta.introsMeta),
    groupIntrosMeta: mapIntroMetaUrls(characterMeta.groupIntrosMeta),
    avatarGallery: Array.isArray(characterMeta.avatarGallery)
      ? characterMeta.avatarGallery.map((g) => ({
          ...g,
          rawUrl: g.url,
          url: getAuthorizedAssetUrl(g.url),
        }))
      : [],
  };
}

function normalizeFullCard(card) {
  if (!card) return null;
  const characterMeta = normalizeCharacterMetaUrls(card.characterMeta);
  const chatStats = card.chatStats || null;
  const mergedTimingSource = {
    latestChatMtime: chatStats?.latestChatMtime ?? card.latestChatMtime,
    dateAdded: card.dateAdded,
  };
  const rawMsgCount =
    chatStats?.latestChatMessageCount ?? card.latestChatMessageCount;
  return {
    ...card,
    id: card.avatar,
    subtitle: String(characterMeta?.subtitle || card.subtitle || ''),
    latestChatMessageCount:
      rawMsgCount !== undefined && rawMsgCount !== null && Number.isFinite(Number(rawMsgCount))
        ? Math.max(0, Math.floor(Number(rawMsgCount)))
        : null,
    latestChatLastMessageAt:
      chatStats?.latestChatLastMessageAt ??
      card.latestChatLastMessageAt ??
      chatStats?.latestChatMtime ??
      card.latestChatMtime ??
      null,
    initials: String(card.name || 'CH').slice(0, 2).toUpperCase(),
    pinned: Boolean(card.fav),
    sortTimestampMs: computeCardSortTimestampMs(mergedTimingSource),
    thumbnailUrl: appendCacheVersion(
      getAuthorizedAssetUrl(card.thumbnailUrl),
      card.lastModified,
    ),
    avatarUrl: appendCacheVersion(
      getAuthorizedAssetUrl(card.avatarUrl),
      card.lastModified,
    ),
    characterMeta,
  };
}

/**
 * Fetches the full V2/V3 metadata for a single character card (`GET /api/characters/:avatar`).
 */
export async function fetchCharacterCard(avatarFilename) {
  const res = await apiFetchJson(`/api/characters/${encodeURIComponent(avatarFilename)}`);
  return normalizeFullCard(res?.card);
}

/**
 * Atomically updates a character card's PNG chunks (`chara`/`ccv3`) (`PUT /api/characters/:avatar`).
 */
export async function updateCharacterCard(avatarFilename, updates) {
  const res = await apiFetchJson(`/api/characters/${encodeURIComponent(avatarFilename)}`, {
    method: 'PUT',
    body: updates,
  });
  return normalizeFullCard(res?.card);
}

/**
 * Creates a new character card (`POST /api/characters`).
 */
export async function createCharacterCard({
  fields = {},
  avatarBase64 = null,
  characterMeta = null,
  asJson = false,
} = {}) {
  const res = await apiFetchJson('/api/characters', {
    method: 'POST',
    body: { fields, avatarBase64, characterMeta, asJson },
  });
  return {
    card: normalizeFullCard(res?.card),
    tags: res?.tags || [],
    tagMap: res?.tagMap || {},
  };
}

/**
 * Imports one or more `.png` (v2/v3) or `.json` character cards (`POST /api/characters/import`).
 */
export async function importCharacterCards(
  items = [],
  { importEmbeddedTags = true } = {},
) {
  const res = await apiFetchJson('/api/characters/import', {
    method: 'POST',
    body: { items, importEmbeddedTags },
  });
  return {
    count: res?.count || 0,
    imported: (res?.imported || []).map(normalizeFullCard).filter(Boolean),
    tags: res?.tags || [],
    tagMap: res?.tagMap || {},
  };
}

function mapPersonasResponse(res) {
  const personas = (res?.personas || []).map((p) => ({
    ...p,
    thumbnailUrl: p.thumbnailUrl ? getAuthorizedAssetUrl(p.thumbnailUrl) : null,
    avatarUrl: p.avatarUrl ? getAuthorizedAssetUrl(p.avatarUrl) : null,
  }));
  return {
    createdPersonaAvatar: res?.createdPersonaAvatar || null,
    activePersonaAvatar: res?.activePersonaAvatar || null,
    personas,
  };
}

/**
 * Fetches all user personas (`GET /api/personas`).
 */
export async function fetchPersonas() {
  const res = await apiFetchJson('/api/personas');
  return mapPersonasResponse(res);
}

/**
 * Creates a new user persona (`POST /api/personas`).
 */
export async function createPersona(payload) {
  const res = await apiFetchJson('/api/personas', {
    method: 'POST',
    body: payload,
  });
  return mapPersonasResponse(res);
}

/**
 * Updates a persona's display name, subtitle, description, and connections (`PUT /api/personas/:avatar`).
 */
export async function updatePersona(avatarFilename, updates) {
  const res = await apiFetchJson(`/api/personas/${encodeURIComponent(avatarFilename)}`, {
    method: 'PUT',
    body: updates,
  });
  return mapPersonasResponse(res);
}

/**
 * Uploads/replaces the image of an existing persona (`POST /api/personas/:avatar/avatar`).
 */
export async function uploadPersonaAvatar(avatarFilename, imageBase64) {
  const res = await apiFetchJson(
    `/api/personas/${encodeURIComponent(avatarFilename)}/avatar`,
    {
      method: 'POST',
      body: { imageBase64 },
    },
  );
  return mapPersonasResponse(res);
}

/**
 * Duplicates an existing persona (`POST /api/personas/:avatar/duplicate`).
 */
export async function duplicatePersona(avatarFilename) {
  const res = await apiFetchJson(
    `/api/personas/${encodeURIComponent(avatarFilename)}/duplicate`,
    {
      method: 'POST',
    },
  );
  return mapPersonasResponse(res);
}

/**
 * Deletes a persona (`DELETE /api/personas/:avatar`).
 */
export async function deletePersona(avatarFilename) {
  const res = await apiFetchJson(`/api/personas/${encodeURIComponent(avatarFilename)}`, {
    method: 'DELETE',
  });
  return mapPersonasResponse(res);
}

/**
 * Selects the active user persona (`POST /api/personas/select`).
 */
export async function selectPersona(avatarFilename) {
  const res = await apiFetchJson('/api/personas/select', {
    method: 'POST',
    body: { avatar: avatarFilename },
  });
  return mapPersonasResponse(res);
}

/**
 * Fetches `settings.json -> tags` plus the raw avatar -> tag-id assignments
 * (`GET /api/characters/tags`).
 */
export async function fetchTags() {
  const res = await apiFetchJson('/api/characters/tags');
  return {
    tags: res?.tags || [],
    tagMap: res?.tagMap || {},
  };
}

/**
 * Creates a tag (`POST /api/characters/tags`).
 */
export async function createTag(name, folderType = 'NONE') {
  const res = await apiFetchJson('/api/characters/tags', {
    method: 'POST',
    body: { name, folderType },
  });
  return { tags: res?.tags || [], tagMap: res?.tagMap || {} };
}

/**
 * Renames a tag (`PATCH /api/characters/tags/:tagId`).
 */
export async function renameTag(tagId, name) {
  const res = await apiFetchJson(`/api/characters/tags/${encodeURIComponent(tagId)}`, {
    method: 'PATCH',
    body: { name },
  });
  return { tags: res?.tags || [], tagMap: res?.tagMap || {} };
}

/**
 * Deletes a tag and detaches it from every card (`DELETE /api/characters/tags/:tagId`).
 */
export async function deleteTag(tagId) {
  const res = await apiFetchJson(`/api/characters/tags/${encodeURIComponent(tagId)}`, {
    method: 'DELETE',
  });
  return { tags: res?.tags || [], tagMap: res?.tagMap || {} };
}

/**
 * Replaces the tag-id list assigned to one card (`PUT /api/characters/:avatar/tags`).
 */
export async function setCardTags(avatarFilename, tagIds = []) {
  const res = await apiFetchJson(
    `/api/characters/${encodeURIComponent(avatarFilename)}/tags`,
    { method: 'PUT', body: { tagIds } },
  );
  return { tags: res?.tags || [], tagMap: res?.tagMap || {} };
}

/**
 * Applies one tag operation to many cards (`POST /api/characters/tags/bulk`).
 * mode: 'add' | 'remove' | 'replace'
 */
export async function bulkSetCardTags(avatars = [], tagId, mode = 'add') {
  const res = await apiFetchJson('/api/characters/tags/bulk', {
    method: 'POST',
    body: { avatars, tagId, mode },
  });
  return { tags: res?.tags || [], tagMap: res?.tagMap || {} };
}

function normalizeGroupItem(g) {
  if (!g) return null;
  const lastMessageTimestampMs = computeLastMessageTimestampMs(g);
  const addedTimestampMs = computeAddedTimestampMs(g);
  return {
    ...g,
    id: g.id,
    pinned: Boolean(g.fav),
    lastMessageTimestampMs,
    addedTimestampMs,
    sortTimestampMs: lastMessageTimestampMs,
    avatarUrl: getAuthorizedAssetUrl(g.avatarUrl),
  };
}

/**
 * Fetches group definitions from `data/default-user/groups` (`GET /api/characters/groups`).
 */
export async function fetchGroups() {
  const res = await apiFetchJson('/api/characters/groups');
  const groups = (res?.groups || []).map(normalizeGroupItem).filter(Boolean);
  return { count: res?.count || groups.length, groups };
}

/**
 * Creates a new group chat definition (`POST /api/characters/groups`).
 */
export async function createGroupChat({ name, members = [], fav = false } = {}) {
  const res = await apiFetchJson('/api/characters/groups', {
    method: 'POST',
    body: { name, members, fav },
  });
  const groups = (res?.groups || []).map(normalizeGroupItem).filter(Boolean);
  return {
    group: res?.group ? normalizeGroupItem(res.group) : null,
    groups,
  };
}

/**
 * Duplicates a card file together with its tag assignments
 * (`POST /api/characters/:avatar/duplicate`).
 */
export async function duplicateCharacterCard(avatarFilename) {
  const res = await apiFetchJson(
    `/api/characters/${encodeURIComponent(avatarFilename)}/duplicate`,
    { method: 'POST' },
  );
  return res?.card || null;
}

/**
 * Deletes one card together with its thumbnail, tags and (optionally) chat folder
 * (`DELETE /api/characters/:avatar?deleteChats=true|false`).
 */
export async function deleteCharacterCard(avatarFilename, { deleteChats = true } = {}) {
  const params = new URLSearchParams({
    deleteChats: deleteChats ? 'true' : 'false',
  });
  const res = await apiFetchJson(
    `/api/characters/${encodeURIComponent(avatarFilename)}?${params.toString()}`,
    { method: 'DELETE' },
  );
  return res?.deleted || [];
}

/**
 * Deletes many cards and/or groups at once (`POST /api/characters/bulk/delete`).
 */
export async function deleteCharacterCards(
  avatars = [],
  { groupIds = [], deleteChats = true } = {},
) {
  const res = await apiFetchJson('/api/characters/bulk/delete', {
    method: 'POST',
    body: { avatars, groupIds, deleteChats },
  });
  return {
    deleted: res?.deleted || [],
    deletedGroups: res?.deletedGroups || [],
    count: res?.count || 0,
  };
}

/**
 * Builds the authenticated URL that streams a card export
 * (`GET /api/characters/:avatar/export?format=png|json`).
 */
export function getCardExportUrl(avatarFilename, format = 'png') {
  return getAuthorizedAssetUrl(
    `/api/characters/${encodeURIComponent(avatarFilename)}/export?format=${format}`,
  );
}

/**
 * Downloads multiple character cards as a single `.zip` archive (`png` or `json` format).
 */
export async function downloadCharacterCardsZip(avatars = [], format = 'png') {
  const res = await apiFetchJson('/api/characters/bulk/export-zip', {
    method: 'POST',
    body: { avatars, format },
  });
  if (!res?.zipBase64) {
    throw new Error('Failed to build ZIP archive');
  }

  const binString = window.atob(res.zipBase64);
  const bytes = new Uint8Array(binString.length);
  for (let i = 0; i < binString.length; i += 1) {
    bytes[i] = binString.charCodeAt(i);
  }

  const blob = new Blob([bytes], { type: 'application/zip' });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = res.fileName || `characters-${format}.zip`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 5000);

  return { fileName: res.fileName, count: res.count };
}

/**
 * Updates an existing group chat definition (`PATCH /api/characters/groups/:groupId`).
 */
export async function updateGroupChat(groupId, patch = {}) {
  const res = await apiFetchJson(
    `/api/characters/groups/${encodeURIComponent(groupId)}`,
    {
      method: 'PATCH',
      body: patch,
    },
  );
  const groups = (res?.groups || []).map(normalizeGroupItem).filter(Boolean);
  return {
    group: res?.group ? normalizeGroupItem(res.group) : null,
    groups,
  };
}

/**
 * Replaces the main PNG portrait of a card (`POST /api/characters/:avatar/avatar`).
 */
export async function replaceCharacterCardAvatar(avatarFilename, imageBase64) {
  const res = await apiFetchJson(
    `/api/characters/${encodeURIComponent(avatarFilename)}/avatar`,
    {
      method: 'POST',
      body: { imageBase64 },
    },
  );
  return normalizeFullCard(res?.card);
}

/**
 * Replaces/updates an existing character card from a newly uploaded `.png` or `.json` file
 * (`POST /api/characters/:avatar/replace`).
 */
export async function replaceCharacterCardFromFile(
  avatarFilename,
  { fileBase64, jsonPayload } = {},
) {
  const res = await apiFetchJson(
    `/api/characters/${encodeURIComponent(avatarFilename)}/replace`,
    {
      method: 'POST',
      body: { fileBase64, jsonPayload },
    },
  );
  return normalizeFullCard(res?.card);
}

/**
 * Imports the card's embedded `data.tags` into `settings.json -> tags` and `tag_map`
 * (`POST /api/characters/:avatar/tags/import-embedded`).
 */
export async function importEmbeddedCardTags(avatarFilename) {
  const res = await apiFetchJson(
    `/api/characters/${encodeURIComponent(avatarFilename)}/tags/import-embedded`,
    { method: 'POST' },
  );
  return {
    card: normalizeFullCard(res?.card),
    tags: res?.tags || [],
    tagMap: res?.tagMap || {},
  };
}

/**
 * Updates `.nexustavern/characters/<avatar>.json` metadata (`PUT /api/characters/:avatar/meta`).
 */
export async function updateCharacterMeta(avatarFilename, patch = {}) {
  const res = await apiFetchJson(
    `/api/characters/${encodeURIComponent(avatarFilename)}/meta`,
    {
      method: 'PUT',
      body: patch,
    },
  );
  return normalizeCharacterMetaUrls(res?.characterMeta);
}

/**
 * Uploads a portrait into the character's gallery (`POST /api/characters/:avatar/portraits`).
 */
export async function uploadCharacterGalleryPortrait(
  avatarFilename,
  { imageBase64, fileName, label } = {},
) {
  const res = await apiFetchJson(
    `/api/characters/${encodeURIComponent(avatarFilename)}/portraits`,
    {
      method: 'POST',
      body: { imageBase64, fileName, label },
    },
  );
  return {
    entry: res?.entry
      ? {
          ...res.entry,
          rawUrl: res.entry.url,
          url: getAuthorizedAssetUrl(res.entry.url),
        }
      : null,
    characterMeta: normalizeCharacterMetaUrls(res?.characterMeta),
  };
}

/**
 * Removes a portrait from the character's gallery (`DELETE /api/characters/:avatar/portraits/:portraitId`).
 */
export async function removeCharacterGalleryPortrait(avatarFilename, portraitId) {
  const res = await apiFetchJson(
    `/api/characters/${encodeURIComponent(avatarFilename)}/portraits/${encodeURIComponent(portraitId)}`,
    { method: 'DELETE' },
  );
  return {
    characterMeta: normalizeCharacterMetaUrls(res?.characterMeta),
    card: res?.card ? normalizeFullCard(res.card) : null,
  };
}

/**
 * Switches the card's main PNG portrait to an item from `avatarGallery` (`POST /api/characters/:avatar/portraits/:portraitId/apply`).
 */
export async function applyCharacterGalleryPortrait(avatarFilename, portraitId) {
  const res = await apiFetchJson(
    `/api/characters/${encodeURIComponent(avatarFilename)}/portraits/${encodeURIComponent(portraitId)}/apply`,
    { method: 'POST' },
  );
  return normalizeFullCard(res?.card);
}

/**
 * Converts a character card into a SillyTavern user persona (`POST /api/characters/:avatar/convert-to-persona`).
 */
export async function convertCardToPersona(avatarFilename) {
  const res = await apiFetchJson(
    `/api/characters/${encodeURIComponent(avatarFilename)}/convert-to-persona`,
    { method: 'POST' },
  );
  return mapPersonasResponse(res);
}

/**
 * Lists available World Info / Lorebook files (`GET /api/characters/worlds/list`).
 */
export async function fetchAvailableWorlds() {
  const res = await apiFetchJson('/api/characters/worlds/list');
  return res?.worlds || [];
}

/**
 * Updates `extensions.world` and/or `world_info.charLore` (`PUT /api/characters/:avatar/lore-bindings`).
 */
export async function updateCharacterLoreBindings(avatarFilename, payload = {}) {
  const res = await apiFetchJson(
    `/api/characters/${encodeURIComponent(avatarFilename)}/lore-bindings`,
    {
      method: 'PUT',
      body: payload,
    },
  );
  return normalizeFullCard(res?.card);
}

/**
 * Extracts embedded `character_book` into `worlds/<Name>.json` (`POST /api/characters/:avatar/import-embedded-lore`).
 */
export async function importEmbeddedCardLore(avatarFilename) {
  const res = await apiFetchJson(
    `/api/characters/${encodeURIComponent(avatarFilename)}/import-embedded-lore`,
    { method: 'POST' },
  );
  return {
    worldName: res?.worldName || '',
    entriesCount: res?.entriesCount || 0,
    card: normalizeFullCard(res?.card),
    worlds: res?.worlds || [],
  };
}
