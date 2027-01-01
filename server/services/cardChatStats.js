import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { CHATS_DIR } from './cardPaths.js';
import { ensurePersistentIndexLoadedSync, chatFolderCache, schedulePersistentIndexSave } from './cardIndexCache.js';

/** Reads JSONL chat statistics and updates the shared folder index. */
const REASONING_BLOCKS_RE =
  /<(?:think|thinking|reasoning|thinking_block|thought)>[\s\S]*?<\/(?:think|thinking|reasoning|thinking_block|thought)>/gi;

function parseEmbeddedChatStampMs(raw = '') {
  const m = String(raw || '').match(
    /(\d{4})-(\d{1,2})-(\d{1,2})\s*@\s*(\d{1,2})h\s*(\d{1,2})m\s*(\d{1,2})s(?:\s*(\d{1,3})ms)?/,
  );
  if (!m) return 0;
  const ts = new Date(
    Number(m[1]),
    Number(m[2]) - 1,
    Number(m[3]),
    Number(m[4]),
    Number(m[5]),
    Number(m[6]),
    Number(m[7] || 0),
  ).getTime();
  return Number.isFinite(ts) && ts > 0 ? ts : 0;
}

function parseChatSendDateMs(rawSendDate = '') {
  const str = String(rawSendDate || '').trim();
  if (!str) return 0;
  if (/^\d{10,15}$/.test(str)) {
    const num = Number(str);
    return num < 1e11 ? num * 1000 : num;
  }
  const embedded = parseEmbeddedChatStampMs(str);
  if (embedded > 0) return embedded;

  const normalized = str.replace(/(\d)(am|pm)\b/i, '$1 $2');
  const parsed = Date.parse(normalized);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function isJsonlMetadataHeaderLine(rawLine) {
  const trimmed = String(rawLine || '').trim();
  if (!trimmed || !trimmed.startsWith('{')) return false;
  try {
    const parsed = JSON.parse(trimmed);
    return Boolean(
      parsed &&
        typeof parsed === 'object' &&
        parsed.mes === undefined &&
        !Array.isArray(parsed.swipes) &&
        (parsed.chat_metadata !== undefined || parsed.user_name !== undefined),
    );
  } catch {
    return false;
  }
}

function createJsonlMessageLineCounter() {
  let nonEmptyLines = 0;
  let lineHasNonWs = false;
  let firstLineResolved = false;
  let firstLineParts = [];
  let hasHeader = false;

  return {
    feed(buf, bytesRead) {
      let firstLineSliceStart = 0;
      for (let i = 0; i < bytesRead; i += 1) {
        const byte = buf[i];
        if (byte === 0x0a) {
          if (lineHasNonWs) {
            if (!firstLineResolved) {
              firstLineParts.push(buf.subarray(firstLineSliceStart, i));
              hasHeader = isJsonlMetadataHeaderLine(
                Buffer.concat(firstLineParts).toString('utf8'),
              );
              firstLineParts = [];
              firstLineResolved = true;
            }
            nonEmptyLines += 1;
            lineHasNonWs = false;
          } else if (!firstLineResolved) {
            firstLineParts = [];
            firstLineSliceStart = i + 1;
          }
        } else if (byte > 0x20) {
          lineHasNonWs = true;
        }
      }

      if (!firstLineResolved && lineHasNonWs) {
        firstLineParts.push(Buffer.from(buf.subarray(firstLineSliceStart, bytesRead)));
      }
    },
    finish() {
      if (lineHasNonWs) {
        if (!firstLineResolved && firstLineParts.length > 0) {
          hasHeader = isJsonlMetadataHeaderLine(
            Buffer.concat(firstLineParts).toString('utf8'),
          );
        }
        nonEmptyLines += 1;
      }
      return Math.max(0, hasHeader ? nonEmptyLines - 1 : nonEmptyLines);
    },
  };
}

function countJsonlMessagesSync(filePath, fileSize = 0) {
  try {
    const size = fileSize || fs.statSync(filePath).size;
    if (!size || size <= 2) return 0;

    const chunkSize = Math.min(size, 65536);
    const buf = Buffer.allocUnsafe(chunkSize);
    const counter = createJsonlMessageLineCounter();
    let offset = 0;

    const fd = fs.openSync(filePath, 'r');
    try {
      while (offset < size) {
        const bytesRead = fs.readSync(fd, buf, 0, Math.min(chunkSize, size - offset), offset);
        if (bytesRead <= 0) break;
        counter.feed(buf, bytesRead);
        offset += bytesRead;
      }
    } finally {
      fs.closeSync(fd);
    }

    return counter.finish();
  } catch {
    return 0;
  }
}

async function countJsonlMessagesAsync(filePath, fileSize = 0) {
  try {
    const size = fileSize || (await fsp.stat(filePath)).size;
    if (!size || size <= 2) return 0;

    const chunkSize = Math.min(size, 65536);
    const buf = Buffer.allocUnsafe(chunkSize);
    const counter = createJsonlMessageLineCounter();
    let offset = 0;

    const fh = await fsp.open(filePath, 'r');
    try {
      while (offset < size) {
        const { bytesRead } = await fh.read(
          buf,
          0,
          Math.min(chunkSize, size - offset),
          offset,
        );
        if (bytesRead <= 0) break;
        counter.feed(buf, bytesRead);
        offset += bytesRead;
      }
    } finally {
      await fh.close();
    }

    return counter.finish();
  } catch {
    return 0;
  }
}

const CHAT_STATS_SCHEMA_VER = 2;

function resolveChosenChatLastMessageIso({
  chosenFile = '',
  chosenEntryMtimeMs = 0,
  lastSendDate = '',
  fallbackMtimeMs = 0,
  hasMessages = true,
} = {}) {
  if (!hasMessages) return null;
  const embeddedMs = parseEmbeddedChatStampMs(chosenFile);
  const parsedSendMs = parseChatSendDateMs(lastSendDate);
  let resolvedMs;

  if (parsedSendMs > 0) {
    resolvedMs = parsedSendMs;
    if (
      chosenEntryMtimeMs >= parsedSendMs &&
      chosenEntryMtimeMs - parsedSendMs <= 120_000
    ) {
      resolvedMs = Math.max(resolvedMs, chosenEntryMtimeMs);
    }
  } else {
    resolvedMs = chosenEntryMtimeMs || fallbackMtimeMs || embeddedMs || 0;
  }

  return resolvedMs > 0 ? new Date(resolvedMs).toISOString() : null;
}

function hasCompleteCachedChatStats(cachedStats) {
  const st = cachedStats?.stats;
  return Boolean(
    st &&
      st.statsSchemaVer === CHAT_STATS_SCHEMA_VER &&
      typeof st.latestChatMessageCount === 'number' &&
      st.latestChatLastMessageAt !== undefined,
  );
}

function cleanChatRecordText(msg) {
  if (!msg || typeof msg !== 'object') return '';
  const swipes = Array.isArray(msg.swipes) ? msg.swipes : null;
  const rawSwipeId = Number(msg.swipe_id ?? 0);
  const activeSwipeId =
    swipes && swipes.length > 0
      ? Math.max(0, Math.min(rawSwipeId, swipes.length - 1))
      : 0;
  const rawText =
    swipes && swipes.length > 0 && swipes[activeSwipeId] !== undefined
      ? String(swipes[activeSwipeId])
      : String(msg.mes ?? '');

  return rawText
    .replace(REASONING_BLOCKS_RE, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function hasChatRecordAttachment(msg) {
  const extra = msg?.extra;
  if (!extra || typeof extra !== 'object') return false;
  if (extra.image || extra.inline_image) return true;
  if (Array.isArray(extra.media) && extra.media.length > 0) return true;
  if (Array.isArray(extra.image_swipes) && extra.image_swipes.length > 0) return true;
  return false;
}

const EMPTY_CHAT_SNIPPET = Object.freeze({
  preview: '',
  sender: '',
  isUser: false,
  lastSendDate: '',
  hasMessages: false,
  hasConversation: false,
});

function parseTailLinesChunk(chunkText, startOffset) {
  const lines = chunkText.split(/\r?\n/);
  // When `startOffset > 0`, `lines[0]` may begin mid-line or mid-UTF-8 sequence;
  // every subsequent element starts right after `\n` (0x0A) on a clean boundary.
  const minLineIdx = startOffset === 0 ? 0 : 1;

  let newestMsg = null;
  let snippetMsg = null;
  let snippetText = '';
  let messageLinesSeen = 0;
  let sawUserMessage = false;

  for (let i = lines.length - 1; i >= minLineIdx; i -= 1) {
    const trimmed = lines[i].trim();
    if (!trimmed || !trimmed.startsWith('{')) continue;
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      continue;
    }
    if (!parsed || typeof parsed !== 'object') continue;
    // Skip JSONL metadata header line when scanning up to line 0
    if (
      parsed.mes === undefined &&
      !Array.isArray(parsed.swipes) &&
      (parsed.chat_metadata !== undefined || parsed.user_name !== undefined)
    ) {
      continue;
    }

    messageLinesSeen += 1;
    if (parsed.is_user) sawUserMessage = true;
    if (!newestMsg) {
      newestMsg = parsed;
    }
    if (!snippetMsg) {
      const cleaned = cleanChatRecordText(parsed);
      if (cleaned) {
        snippetMsg = parsed;
        snippetText = cleaned;
      }
    }

    if (snippetMsg && (messageLinesSeen >= 2 || sawUserMessage)) {
      break;
    }
  }

  const done =
    Boolean(snippetMsg && (messageLinesSeen >= 2 || sawUserMessage)) ||
    startOffset === 0;

  return {
    done,
    newestMsg,
    snippetMsg,
    snippetText,
    messageLinesSeen,
    sawUserMessage,
  };
}

function finalizeChatSnippetResult(scanState) {
  if (!scanState) return EMPTY_CHAT_SNIPPET;
  const chosenMsg = scanState.snippetMsg || scanState.newestMsg;
  if (!chosenMsg) return EMPTY_CHAT_SNIPPET;

  const preview = scanState.snippetText
    ? scanState.snippetText.slice(0, 220)
    : hasChatRecordAttachment(chosenMsg)
      ? '[Attachment]'
      : '';
  const newestSendDate = String(
    scanState.newestMsg?.send_date ?? chosenMsg.send_date ?? '',
  ).trim();
  return {
    preview,
    sender: String(chosenMsg.name || '').trim(),
    isUser: Boolean(chosenMsg.is_user),
    lastSendDate: newestSendDate,
    hasMessages: scanState.messageLinesSeen > 0,
    hasConversation: Boolean(
      scanState.messageLinesSeen > 1 || scanState.sawUserMessage,
    ),
  };
}

function extractLatestChatSnippet(filePath, fileSize = 0) {
  try {
    const size = fileSize || fs.statSync(filePath).size;
    if (!size || size <= 2) return EMPTY_CHAT_SNIPPET;

    let tailBytes = Math.min(size, 65536);
    let scanState = null;

    const fd = fs.openSync(filePath, 'r');
    try {
      while (true) {
        const startOffset = size - tailBytes;
        const buf = Buffer.allocUnsafe(tailBytes);
        const bytesRead = fs.readSync(fd, buf, 0, tailBytes, startOffset);
        const chunk = buf.subarray(0, bytesRead).toString('utf8');
        scanState = parseTailLinesChunk(chunk, startOffset);
        if (scanState.done) break;
        tailBytes = Math.min(size, tailBytes * 4);
      }
    } finally {
      fs.closeSync(fd);
    }

    return finalizeChatSnippetResult(scanState);
  } catch {
    return EMPTY_CHAT_SNIPPET;
  }
}

async function extractLatestChatSnippetAsync(filePath, fileSize = 0) {
  try {
    const size = fileSize || (await fsp.stat(filePath)).size;
    if (!size || size <= 2) return EMPTY_CHAT_SNIPPET;

    let tailBytes = Math.min(size, 65536);
    let scanState = null;

    const fh = await fsp.open(filePath, 'r');
    try {
      while (true) {
        const startOffset = size - tailBytes;
        const buf = Buffer.allocUnsafe(tailBytes);
        const { bytesRead } = await fh.read(buf, 0, tailBytes, startOffset);
        const chunk = buf.subarray(0, bytesRead).toString('utf8');
        scanState = parseTailLinesChunk(chunk, startOffset);
        if (scanState.done) break;
        tailBytes = Math.min(size, tailBytes * 4);
      }
    } finally {
      await fh.close();
    }

    return finalizeChatSnippetResult(scanState);
  } catch {
    return EMPTY_CHAT_SNIPPET;
  }
}

function normalizeJsonlChatName(raw) {
  const clean = path.basename(String(raw || '').trim());
  if (!clean) return '';
  return clean.toLowerCase().endsWith('.jsonl') ? clean : `${clean}.jsonl`;
}

function createEmptyChatFolderStats(chatFolder) {
  return {
    statsSchemaVer: CHAT_STATS_SCHEMA_VER,
    chatFolder,
    chatsCount: 0,
    latestChatFile: null,
    latestChatMtime: null,
    latestChatLastMessageAt: null,
    latestChatMessageCount: 0,
    latestChatPreview: '',
    latestChatSender: '',
    latestChatIsUser: false,
    totalChatBytes: 0,
  };
}

function sortChatEntryMetaCandidates(entryMeta) {
  return [...entryMeta].sort((a, b) => {
    if (Math.abs(b.mtimeMs - a.mtimeMs) > 1000) {
      return b.mtimeMs - a.mtimeMs;
    }
    const embDiff =
      parseEmbeddedChatStampMs(b.name) - parseEmbeddedChatStampMs(a.name);
    if (embDiff !== 0) return embDiff;
    return b.size - a.size;
  });
}

function findEntryMetaByName(entryMeta, targetName) {
  if (!targetName) return null;
  const lower = targetName.toLowerCase();
  return (
    entryMeta.find((e) => e.name === targetName) ||
    entryMeta.find((e) => e.name.toLowerCase() === lower) ||
    null
  );
}

async function statOrNullAsync(filePath) {
  try {
    return await fsp.stat(filePath);
  } catch {
    return null;
  }
}

function getCharacterChatStats(card, options = {}) {
  ensurePersistentIndexLoadedSync();
  const { rememberedChatFile = '' } = options;
  const baseFolder = String(card.avatar || '')
    .replace(/\.(png|json)$/i, '')
    .trim();

  const candidates = [baseFolder].filter(Boolean);

  const preferredRemembered = normalizeJsonlChatName(rememberedChatFile);
  const preferredCardChat = normalizeJsonlChatName(card.chat || '');

  for (const folderName of candidates) {
    const dirPath = path.join(CHATS_DIR, folderName);
    if (!fs.existsSync(dirPath)) continue;
    const dirStat = fs.statSync(dirPath);
    if (!dirStat.isDirectory()) continue;

    const cacheKey = `${card.avatar || folderName}::${folderName}`;
    const cachedStats = chatFolderCache.get(cacheKey);
    const cacheHasRowTelemetry = hasCompleteCachedChatStats(cachedStats);
    if (
      cachedStats &&
      cacheHasRowTelemetry &&
      cachedStats.dirMtimeMs === dirStat.mtimeMs &&
      cachedStats.rememberedFile === preferredRemembered &&
      cachedStats.preferredCardChat === preferredCardChat
    ) {
      if (!cachedStats.latestFile) {
        return cachedStats.stats;
      }
      try {
        const latestSt = fs.statSync(path.join(dirPath, cachedStats.latestFile));
        if (
          latestSt.mtimeMs === cachedStats.latestFileMtimeMs &&
          latestSt.size === cachedStats.latestFileSize
        ) {
          return cachedStats.stats;
        }
      } catch {
        // fall through to full folder scan
      }
    }

    const entries = fs
      .readdirSync(dirPath, { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.jsonl'));

    let latestFile = null;
    let latestMtime = 0;
    let latestSize = 0;
    let totalBytes = 0;
    const entryMeta = [];

    for (const entry of entries) {
      try {
        const st = fs.statSync(path.join(dirPath, entry.name));
        totalBytes += st.size;
        entryMeta.push({ name: entry.name, mtimeMs: st.mtimeMs, size: st.size });
        if (st.mtimeMs > latestMtime) {
          latestMtime = st.mtimeMs;
          latestFile = entry.name;
          latestSize = st.size;
        }
      } catch {
        // ignore unreadable entry
      }
    }

    const cacheSignature = `${entries.length}:${latestFile || ''}:${latestMtime}:${latestSize}:${totalBytes}:${preferredRemembered}:${preferredCardChat}`;
    if (cachedStats && cacheHasRowTelemetry && cachedStats.signature === cacheSignature) {
      cachedStats.dirMtimeMs = dirStat.mtimeMs;
      cachedStats.latestFile = latestFile;
      cachedStats.latestFileMtimeMs = latestMtime;
      cachedStats.latestFileSize = latestSize;
      cachedStats.rememberedFile = preferredRemembered;
      cachedStats.preferredCardChat = preferredCardChat;
      return cachedStats.stats;
    }

    let chosenFile = latestFile;
    let latestSnippet = EMPTY_CHAT_SNIPPET;
    const snippetMemo = new Map();
    const readEntrySnippet = (entryObj) => {
      if (!entryObj || entryObj.size <= 2) return EMPTY_CHAT_SNIPPET;
      if (snippetMemo.has(entryObj.name)) return snippetMemo.get(entryObj.name);
      const res = extractLatestChatSnippet(path.join(dirPath, entryObj.name), entryObj.size);
      snippetMemo.set(entryObj.name, res);
      return res;
    };

    const rememberedEntry = findEntryMetaByName(entryMeta, preferredRemembered);
    const rememberedSnippet = rememberedEntry ? readEntrySnippet(rememberedEntry) : null;

    if (rememberedEntry && (rememberedSnippet.hasMessages || entryMeta.length === 1)) {
      chosenFile = rememberedEntry.name;
      latestSnippet = rememberedSnippet;
    } else if (entryMeta.length > 0) {
      const sortedCandidates = sortChatEntryMetaCandidates(entryMeta);
      let fallbackNonEmpty = null;
      let foundSubstantive = false;

      for (const cand of sortedCandidates) {
        if (cand.size <= 2) continue;
        const candSnippet = readEntrySnippet(cand);
        if (candSnippet.hasConversation) {
          chosenFile = cand.name;
          latestSnippet = candSnippet;
          foundSubstantive = true;
          break;
        }
        if (!fallbackNonEmpty && (candSnippet.preview || candSnippet.hasMessages)) {
          fallbackNonEmpty = { name: cand.name, snippet: candSnippet };
        }
      }

      if (!foundSubstantive) {
        const cardChatEntry = findEntryMetaByName(entryMeta, preferredCardChat);
        const cardChatSnippet = cardChatEntry ? readEntrySnippet(cardChatEntry) : null;
        if (cardChatEntry && (cardChatSnippet.preview || cardChatSnippet.hasMessages)) {
          chosenFile = cardChatEntry.name;
          latestSnippet = cardChatSnippet;
        } else if (fallbackNonEmpty) {
          chosenFile = fallbackNonEmpty.name;
          latestSnippet = fallbackNonEmpty.snippet;
        } else {
          chosenFile = sortedCandidates[0].name;
          latestSnippet = readEntrySnippet(sortedCandidates[0]);
        }
      }
    }

    const chosenEntry = chosenFile ? findEntryMetaByName(entryMeta, chosenFile) : null;
    const latestChatMessageCount = chosenEntry
      ? countJsonlMessagesSync(path.join(dirPath, chosenEntry.name), chosenEntry.size)
      : 0;
    const hasRealMessages = Boolean(
      latestChatMessageCount > 0 || latestSnippet.hasMessages || latestSnippet.preview,
    );

    // Find the freshest timestamp across chats that actually contain messages so
    // an empty 0-message `.jsonl` header never inflates Latest Messages sorting.
    let newestActiveMessageAt = null;
    if (entryMeta.length > 0) {
      const sortedByRecency = sortChatEntryMetaCandidates(entryMeta);
      for (const cand of sortedByRecency) {
        if (cand.size <= 2) continue;
        const candSnippet = readEntrySnippet(cand);
        if (candSnippet.hasMessages || candSnippet.preview) {
          newestActiveMessageAt = resolveChosenChatLastMessageIso({
            chosenFile: cand.name,
            chosenEntryMtimeMs: cand.mtimeMs || 0,
            lastSendDate: candSnippet.lastSendDate,
            fallbackMtimeMs: cand.mtimeMs || 0,
            hasMessages: true,
          });
          break;
        }
      }
    }

    const chosenLastMessageAt = chosenFile
      ? resolveChosenChatLastMessageIso({
          chosenFile,
          chosenEntryMtimeMs: chosenEntry?.mtimeMs || 0,
          lastSendDate: latestSnippet.lastSendDate,
          fallbackMtimeMs: chosenEntry?.mtimeMs || latestMtime,
          hasMessages: hasRealMessages,
        })
      : null;

    const chosenMs = chosenLastMessageAt ? Date.parse(chosenLastMessageAt) : 0;
    const newestActiveMs = newestActiveMessageAt ? Date.parse(newestActiveMessageAt) : 0;
    const latestChatLastMessageAt =
      newestActiveMs > chosenMs ? newestActiveMessageAt : chosenLastMessageAt;

    const stats = {
      statsSchemaVer: CHAT_STATS_SCHEMA_VER,
      chatFolder: folderName,
      chatsCount: entries.length,
      latestChatFile: chosenFile,
      latestChatMtime: latestMtime ? new Date(latestMtime).toISOString() : null,
      latestChatLastMessageAt,
      latestChatMessageCount,
      latestChatPreview: latestSnippet.preview,
      latestChatSender: latestSnippet.sender,
      latestChatIsUser: latestSnippet.isUser,
      totalChatBytes: totalBytes,
    };
    chatFolderCache.set(cacheKey, {
      folderName,
      dirMtimeMs: dirStat.mtimeMs,
      latestFile,
      latestFileMtimeMs: latestMtime,
      latestFileSize: latestSize,
      rememberedFile: preferredRemembered,
      preferredCardChat,
      signature: cacheSignature,
      stats,
    });
    schedulePersistentIndexSave();
    return stats;
  }

  return createEmptyChatFolderStats(baseFolder);
}

async function pickPreferredChatAsync(
  entryMeta,
  latestFile,
  preferredRemembered,
  preferredCardChat,
  readEntrySnippetAsync,
) {
  let chosenFile = latestFile;
  let latestSnippet = EMPTY_CHAT_SNIPPET;

  const rememberedEntry = findEntryMetaByName(entryMeta, preferredRemembered);
  const rememberedSnippet = rememberedEntry
    ? await readEntrySnippetAsync(rememberedEntry)
    : null;

  if (rememberedEntry && (rememberedSnippet.hasMessages || entryMeta.length === 1)) {
    return { chosenFile: rememberedEntry.name, latestSnippet: rememberedSnippet };
  }

  if (entryMeta.length > 0) {
    const sortedCandidates = sortChatEntryMetaCandidates(entryMeta);
    let fallbackNonEmpty = null;

    for (const cand of sortedCandidates) {
      if (cand.size <= 2) continue;
      const candSnippet = await readEntrySnippetAsync(cand);
      if (candSnippet.hasConversation) {
        return { chosenFile: cand.name, latestSnippet: candSnippet };
      }
      if (!fallbackNonEmpty && (candSnippet.preview || candSnippet.hasMessages)) {
        fallbackNonEmpty = { name: cand.name, snippet: candSnippet };
      }
    }

    const cardChatEntry = findEntryMetaByName(entryMeta, preferredCardChat);
    const cardChatSnippet = cardChatEntry
      ? await readEntrySnippetAsync(cardChatEntry)
      : null;
    if (cardChatEntry && (cardChatSnippet.preview || cardChatSnippet.hasMessages)) {
      chosenFile = cardChatEntry.name;
      latestSnippet = cardChatSnippet;
    } else if (fallbackNonEmpty) {
      chosenFile = fallbackNonEmpty.name;
      latestSnippet = fallbackNonEmpty.snippet;
    } else {
      chosenFile = sortedCandidates[0].name;
      latestSnippet = await readEntrySnippetAsync(sortedCandidates[0]);
    }
  }

  return { chosenFile, latestSnippet };
}

async function getCharacterChatStatsAsync(
  cardCore,
  {
    rememberedChatFile = '',
    chatDirsMap = null,
  } = {},
) {
  const baseFolder = String(cardCore.avatar || '')
    .replace(/\.(png|json)$/i, '')
    .trim();

  const candidates = [baseFolder].filter(Boolean);

  const preferredRemembered = normalizeJsonlChatName(rememberedChatFile);
  const preferredCardChat = normalizeJsonlChatName(cardCore.chat || '');

  for (const rawFolderName of candidates) {
    let folderName = rawFolderName;
    if (chatDirsMap) {
      const key =
        process.platform === 'win32' ? rawFolderName.toLowerCase() : rawFolderName;
      const mapped = chatDirsMap.get(key);
      if (!mapped) continue;
      folderName = mapped;
    }

    const dirPath = path.join(CHATS_DIR, folderName);
    const dirStat = await statOrNullAsync(dirPath);
    if (!dirStat || !dirStat.isDirectory()) continue;

    const cacheKey = `${cardCore.avatar || folderName}::${folderName}`;
    const cachedStats = chatFolderCache.get(cacheKey);
    const cacheHasRowTelemetry = hasCompleteCachedChatStats(cachedStats);
    if (
      cachedStats &&
      cacheHasRowTelemetry &&
      cachedStats.dirMtimeMs === dirStat.mtimeMs &&
      cachedStats.rememberedFile === preferredRemembered &&
      cachedStats.preferredCardChat === preferredCardChat
    ) {
      if (!cachedStats.latestFile) return cachedStats.stats;
      const latestSt = await statOrNullAsync(
        path.join(dirPath, cachedStats.latestFile),
      );
      if (
        latestSt &&
        latestSt.mtimeMs === cachedStats.latestFileMtimeMs &&
        latestSt.size === cachedStats.latestFileSize
      ) {
        return cachedStats.stats;
      }
    }

    let rawEntries;
    try {
      rawEntries = await fsp.readdir(dirPath, { withFileTypes: true });
    } catch {
      continue;
    }
    const entries = rawEntries.filter(
      (e) => e.isFile() && e.name.toLowerCase().endsWith('.jsonl'),
    );
    const entryStats = await Promise.all(
      entries.map(async (entry) => {
        const st = await statOrNullAsync(path.join(dirPath, entry.name));
        return st ? { name: entry.name, mtimeMs: st.mtimeMs, size: st.size } : null;
      }),
    );

    let latestFile = null;
    let latestMtime = 0;
    let latestSize = 0;
    let totalBytes = 0;
    const entryMeta = [];

    for (const meta of entryStats) {
      if (!meta) continue;
      totalBytes += meta.size;
      entryMeta.push(meta);
      if (meta.mtimeMs > latestMtime) {
        latestMtime = meta.mtimeMs;
        latestFile = meta.name;
        latestSize = meta.size;
      }
    }

    const cacheSignature = `${entries.length}:${latestFile || ''}:${latestMtime}:${latestSize}:${totalBytes}:${preferredRemembered}:${preferredCardChat}`;
    if (cachedStats && cacheHasRowTelemetry && cachedStats.signature === cacheSignature) {
      cachedStats.dirMtimeMs = dirStat.mtimeMs;
      cachedStats.latestFile = latestFile;
      cachedStats.latestFileMtimeMs = latestMtime;
      cachedStats.latestFileSize = latestSize;
      cachedStats.rememberedFile = preferredRemembered;
      cachedStats.preferredCardChat = preferredCardChat;
      return cachedStats.stats;
    }

    const snippetMemo = new Map();
    const readEntrySnippetAsync = async (entryObj) => {
      if (!entryObj || entryObj.size <= 2) return EMPTY_CHAT_SNIPPET;
      if (snippetMemo.has(entryObj.name)) return snippetMemo.get(entryObj.name);
      const res = await extractLatestChatSnippetAsync(
        path.join(dirPath, entryObj.name),
        entryObj.size,
      );
      snippetMemo.set(entryObj.name, res);
      return res;
    };

    const { chosenFile, latestSnippet } = await pickPreferredChatAsync(
      entryMeta,
      latestFile,
      preferredRemembered,
      preferredCardChat,
      readEntrySnippetAsync,
    );

    const chosenEntry = chosenFile ? findEntryMetaByName(entryMeta, chosenFile) : null;
    const latestChatMessageCount = chosenEntry
      ? await countJsonlMessagesAsync(path.join(dirPath, chosenEntry.name), chosenEntry.size)
      : 0;
    const hasRealMessages = Boolean(
      latestChatMessageCount > 0 || latestSnippet.hasMessages || latestSnippet.preview,
    );

    let newestActiveMessageAt = null;
    if (entryMeta.length > 0) {
      const sortedByRecency = sortChatEntryMetaCandidates(entryMeta);
      for (const cand of sortedByRecency) {
        if (cand.size <= 2) continue;
        const candSnippet = await readEntrySnippetAsync(cand);
        if (candSnippet.hasMessages || candSnippet.preview) {
          newestActiveMessageAt = resolveChosenChatLastMessageIso({
            chosenFile: cand.name,
            chosenEntryMtimeMs: cand.mtimeMs || 0,
            lastSendDate: candSnippet.lastSendDate,
            fallbackMtimeMs: cand.mtimeMs || 0,
            hasMessages: true,
          });
          break;
        }
      }
    }

    const chosenLastMessageAt = chosenFile
      ? resolveChosenChatLastMessageIso({
          chosenFile,
          chosenEntryMtimeMs: chosenEntry?.mtimeMs || 0,
          lastSendDate: latestSnippet.lastSendDate,
          fallbackMtimeMs: chosenEntry?.mtimeMs || latestMtime,
          hasMessages: hasRealMessages,
        })
      : null;

    const chosenMs = chosenLastMessageAt ? Date.parse(chosenLastMessageAt) : 0;
    const newestActiveMs = newestActiveMessageAt ? Date.parse(newestActiveMessageAt) : 0;
    const latestChatLastMessageAt =
      newestActiveMs > chosenMs ? newestActiveMessageAt : chosenLastMessageAt;

    const stats = {
      statsSchemaVer: CHAT_STATS_SCHEMA_VER,
      chatFolder: folderName,
      chatsCount: entries.length,
      latestChatFile: chosenFile,
      latestChatMtime: latestMtime ? new Date(latestMtime).toISOString() : null,
      latestChatLastMessageAt,
      latestChatMessageCount,
      latestChatPreview: latestSnippet.preview,
      latestChatSender: latestSnippet.sender,
      latestChatIsUser: latestSnippet.isUser,
      totalChatBytes: totalBytes,
    };
    chatFolderCache.set(cacheKey, {
      folderName,
      dirMtimeMs: dirStat.mtimeMs,
      latestFile,
      latestFileMtimeMs: latestMtime,
      latestFileSize: latestSize,
      rememberedFile: preferredRemembered,
      preferredCardChat,
      signature: cacheSignature,
      stats,
    });
    schedulePersistentIndexSave();
    return stats;
  }

  return createEmptyChatFolderStats(baseFolder);
}

export { statOrNullAsync, getCharacterChatStats, getCharacterChatStatsAsync };
