import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { readStoredJson } from '../utils/storedJson.js';
import { WORLDS_DIR, resolveCharacterAuxWorlds } from './worldBindingsStore.js';
import { estimateTokens } from './macroResolver.js';
import { renderTemplate } from '../../src/core/templates/engine.js';
import {
  WI_POSITION,
  normalizeWorldScanSettings,
} from '../../src/core/worlds/worldInfoModel.js';
import {
  parseWorldBookDocument,
  resolveLoreEntryDisplayTitle,
} from '../../src/core/worlds/worldInfoSerializer.js';
import { runWorldInfoEngine } from '../../src/core/worlds/worldInfoEngine.js';
import { chunkWorldBook, buildChunkIndexText } from '../../src/core/lore/chunker.js';
import { buildBm25Index } from '../../src/core/lore/bm25.js';
import { buildLoreRetrievalQuery, retrieveLoreEntries } from '../../src/core/lore/retriever.js';
import { loreIndexStore } from './loreIndexStore.js';
import { recordConsoleLog } from './consoleLogger.js';

const embeddedIndexes = new Map();

function getEmbeddedIndex(book, chunker) {
  const hash = crypto.createHash('sha1').update(JSON.stringify(book.entries)).digest('hex');
  const key = `${book.name}::${book.entries.length}::${chunker.targetTokens}::${chunker.maxTokens}::${chunker.respectStructuralBreaks}::${hash}`;
  let index = embeddedIndexes.get(key);
  if (!index) {
    const chunks = chunkWorldBook(book, chunker);
    index = { name: book.name, chunks, bm25: buildBm25Index(chunks.map(buildChunkIndexText)) };
  }
  embeddedIndexes.delete(key);
  embeddedIndexes.set(key, index);
  while (embeddedIndexes.size > 8) embeddedIndexes.delete(embeddedIndexes.keys().next().value);
  return index;
}

function loadParsedWorldBook(worldName, sourceTag = 'world') {
  const clean = String(worldName || '').trim().replace(/\.json$/i, '');
  if (!clean) return null;
  const filePath = path.join(WORLDS_DIR, `${path.basename(clean)}.json`);
  if (!fs.existsSync(filePath)) return null;
  const raw = readStoredJson(filePath);
  const parsed = parseWorldBookDocument(raw);
  return { name: clean, source: sourceTag, filePath, entries: parsed.entries };
}

export function collectActiveWorldBooksForContext({
  card = null,
  settings = {},
  chatMetadata = {},
  personaLorebook = '',
} = {}) {
  const books = [];
  const loadedWorldNames = new Set();

  const pushNamedWorld = (rawName, sourceTag) => {
    const clean = String(rawName || '').trim().replace(/\.json$/i, '');
    if (!clean || loadedWorldNames.has(clean.toLowerCase())) return;
    const loaded = loadParsedWorldBook(clean, sourceTag);
    if (loaded) {
      loadedWorldNames.add(clean.toLowerCase());
      books.push(loaded);
    }
  };

  const primaryWorld = String(card?.extensions?.world || '').trim();
  if (card?.character_book && !primaryWorld) {
    const parsedEmbedded = parseWorldBookDocument(card.character_book);
    if (parsedEmbedded.entries.length > 0) {
      books.push({
        name: String(card.character_book?.name || `${card.name || 'Character'} Book`).trim(),
        source: 'embedded',
        entries: parsedEmbedded.entries,
      });
    }
  }

  if (primaryWorld) pushNamedWorld(primaryWorld, 'character-primary');
  for (const aux of resolveCharacterAuxWorlds(card?.avatar, settings)) {
    pushNamedWorld(aux, 'character-aux');
  }

  const chatWorld = String(chatMetadata?.world_info || chatMetadata?.world || '').trim();
  if (chatWorld) pushNamedWorld(chatWorld, 'chat');
  if (personaLorebook) pushNamedWorld(personaLorebook, 'persona');

  const scanCfg = normalizeWorldScanSettings(settings);
  for (const gw of scanCfg.globalSelect) {
    pushNamedWorld(gw, 'global');
  }

  return { books, scanSettings: scanCfg };
}


export function prepareLoreRetrievalContext({
  card, settings, chatMetadata = {}, personaLorebook = '', messages = [], recentMessagesText = '',
  macroCtx = {}, generationType = 'normal', renderMessage,
}) {
  const { books, scanSettings } = collectActiveWorldBooksForContext({ card, settings, chatMetadata, personaLorebook });
  const effectiveMessages = messages.length ? messages : recentMessagesText ? [String(recentMessagesText)] : [];
  const extraContext = {
    charName: macroCtx.charName || card?.name || '', cardAvatar: card?.avatar || '',
    cardTags: Array.isArray(card?.tags) ? card.tags : [], personaDescription: macroCtx.personaDescription || '',
    charDescription: macroCtx.charDescription || '', charPersonality: macroCtx.charPersonality || card?.personality || '',
    scenario: macroCtx.charScenario || '',
    creatorNotes: card?.creator_notes || '', depthPrompt: card?.extensions?.depth_prompt?.prompt || '',
  };
  const flags = { personaDescription: 'matchPersonaDescription', charDescription: 'matchCharacterDescription',
    charPersonality: 'matchCharacterPersonality',
    scenario: 'matchScenario', creatorNotes: 'matchCreatorNotes', depthPrompt: 'matchCharacterDepthPrompt' };
  const entries = books.flatMap((book) => book.entries).filter((entry) => !entry.disable);
  const include = Object.fromEntries(Object.entries(flags).map(([field, flag]) => [field, entries.some((entry) => entry[flag] === true)]));
  const queryMessages = effectiveMessages.map((m) => {
    const text = renderMessage ? renderMessage(m) : renderTemplate(
      typeof m === 'string' ? m : m?.rawContent ?? m?.text, macroCtx,
    );
    return typeof m === 'string' ? text : { ...m, rawContent: text, text };
  });
  const query = buildLoreRetrievalQuery({ messages: queryMessages, scanDepth: scanSettings.scanDepth,
    includeNames: scanSettings.includeNames, extraContext, include });
  const chunker = { targetTokens: scanSettings.retrieval.chunkTargetTokens, maxTokens: scanSettings.retrieval.chunkMaxTokens,
    respectStructuralBreaks: scanSettings.retrieval.facets.respectStructuralBreaks };
  const chunkSets = books.map((book) => book.filePath
    ? loreIndexStore.ensureIndex({ name: book.name, filePath: book.filePath, entries: book.entries, chunker })
    : getEmbeddedIndex(book, chunker));
  return { chunkSets, entries: books, activationContext: { ...extraContext, generationType }, queryText: query.text,
    topK: scanSettings.retrieval.topK, wholeEntryThresholdPercent: scanSettings.retrieval.wholeEntryThresholdPercent,
    facets: scanSettings.retrieval.facets, retrievalSettings: scanSettings.retrieval };
}

export function scanWorldInfoForPrompt({
  card,
  settings,
  chatMetadata = {},
  personaLorebook = '',
  messages = [],
  recentMessagesText = '',
  wiFormat = '{0}',
  macroCtx = {},
  renderMessage,
  generationType = 'normal',
  maxContextTokens = 16384,
  ignoreProbability = false,
  includeContent = false,
  precomputedLoreRetrieval = null,
}) {
  const { books, scanSettings } = collectActiveWorldBooksForContext({
    card,
    settings,
    chatMetadata,
    personaLorebook,
  });

  if (books.length === 0) {
    return {
      beforeText: '',
      afterText: '',
      anTopText: '',
      anBottomText: '',
      emTopText: '',
      emBottomText: '',
      depthEntries: [],
      activatedCount: 0,
      totalTokens: 0,
      activatedEntries: [],
    };
  }

  const effectiveMessages =
    Array.isArray(messages) && messages.length > 0
      ? messages
      : recentMessagesText
        ? [String(recentMessagesText)]
        : [];

  const extraContext = {
    charName: macroCtx.charName || card?.name || '',
    cardAvatar: card?.avatar || '',
    cardTags: Array.isArray(card?.tags) ? card.tags : [],
    personaDescription: macroCtx.personaDescription || '',
    charDescription: macroCtx.charDescription || '',
    charPersonality: macroCtx.charPersonality || card?.personality || '',
    scenario: macroCtx.charScenario || '',
    creatorNotes: card?.creator_notes || '',
    depthPrompt: card?.extensions?.depth_prompt?.prompt || '',
  };
  let retrievalResult = null;
  if (scanSettings.retrieval.enabled !== false) {
    try {
      retrievalResult = precomputedLoreRetrieval || retrieveLoreEntries(prepareLoreRetrievalContext({
        card, settings, chatMetadata, personaLorebook, messages: effectiveMessages,
        macroCtx, generationType, renderMessage,
      }));
    } catch (err) {
      recordConsoleLog({
        category: 'error', level: 'warn', scope: 'LoreRetrieval',
        title: 'Lore retrieval fallback to classic scan', summary: err.message,
      });
    }
  }

  const scanResult = runWorldInfoEngine({
    books,
    scanSettings,
    messages: effectiveMessages,
    macroCtx,
    renderMessage,
    extraContext,
    retrieval: retrievalResult,
    generationType,
    maxContextTokens,
    ignoreProbability,
  });

  const beforeParts = [];
  const afterParts = [];
  const anTopParts = [];
  const anBottomParts = [];
  const emTopParts = [];
  const emBottomParts = [];
  const depthEntries = [];
  const activatedEntries = [];
  const outlets = {};
  let totalResolvedTokens = 0;

  for (const item of scanResult.activated) {
    const resolvedContent = (item.injectedText ?? item.entry.content).trim();
    if (!resolvedContent) continue;
    const formatted =
      wiFormat && wiFormat.includes('{0}')
        ? wiFormat.replaceAll('{0}', () => resolvedContent)
        : resolvedContent;

    const tok = estimateTokens(formatted);
    totalResolvedTokens += tok;

    const displayTitle = resolveLoreEntryDisplayTitle({
      title: item.entry.comment,
      keys: item.entry.key,
      fallbackIndex: item.entry.uid,
    }).text;

    activatedEntries.push({
      uid: item.entry.uid,
      book: item.bookName,
      source: item.bookSource,
      title: displayTitle,
      strategy: item.triggerReason,
      matchedKey: item.matchedKey || '',
      recursionStep: item.recursionStep || 0,
      position: item.entry.position,
      depth: item.entry.depth,
      tokens: tok,
      ...(retrievalResult ? {
        mechanism: item.mechanism || item.triggerReason,
        admittedBy: item.admittedBy || '',
        score: item.retrievalScore ?? 0,
        matchedTerms: item.matchedTerms || [],
        wholeEntry: item.wholeEntry ?? true,
        matchedPassages: item.retrievalPassages?.length || 0,
        passages: item.retrievalPassages || [],
        compressed: Boolean(item.compressed),
        facetConflict: item.facetConflict || '',
      } : {}),
      ...(includeContent ? { content: formatted } : {}),
    });

    if (item.entry.position === WI_POSITION.OUTLET) {
      const key = item.entry.outletName.trim();
      if (key) Object.defineProperty(outlets, key, {
        value: [Object.hasOwn(outlets, key) ? outlets[key] : '', formatted].filter(Boolean).join('\n\n'), enumerable: true, configurable: true,
      });
    } else if (item.entry.position === WI_POSITION.AT_DEPTH) {
      depthEntries.push({
        identifier: `wi_${item.bookName}_${item.entry.uid}`,
        name: `World Info: ${displayTitle}`,
        role: item.roleString,
        content: formatted,
        injection_depth: item.entry.depth,
        injection_order: item.entry.order,
        source: 'worldInfoDepth',
      });
    } else if (item.entry.position === WI_POSITION.BEFORE_CHAR) {
      beforeParts.push(formatted);
    } else if (item.entry.position === WI_POSITION.AN_TOP) {
      anTopParts.push(formatted);
    } else if (item.entry.position === WI_POSITION.AN_BOTTOM) {
      anBottomParts.push(formatted);
    } else if (item.entry.position === WI_POSITION.EM_TOP) {
      emTopParts.push(formatted);
    } else if (item.entry.position === WI_POSITION.EM_BOTTOM) {
      emBottomParts.push(formatted);
    } else {
      afterParts.push(formatted);
    }
  }

  return {
    beforeText: beforeParts.join('\n\n'),
    afterText: afterParts.join('\n\n'),
    anTopText: anTopParts.join('\n\n'),
    anBottomText: anBottomParts.join('\n\n'),
    emTopText: emTopParts.join('\n\n'),
    emBottomText: emBottomParts.join('\n\n'),
    depthEntries,
    activatedCount: activatedEntries.length,
    totalTokens: totalResolvedTokens,
    activatedEntries,
    outlets,
    budgetTokens: scanResult.budgetTokens,
    activatedRawTokens: scanResult.activatedRawTokens ?? null,
    retentionPercent: scanResult.retentionPercent ?? null,
    constantReserveTokens: scanResult.constantReserveTokens,
    constantTokens: scanResult.constantTokens,
    skippedEntries: scanResult.skippedByBudget.map((item) => ({
      uid: item.entry.uid, book: item.bookName, source: item.bookSource,
      title: resolveLoreEntryDisplayTitle({ title: item.entry.comment, keys: item.entry.key, fallbackIndex: item.entry.uid }).text,
      reason: item.reason, tokens: item.tokens, mechanism: item.mechanism || item.triggerReason,
      compressed: Boolean(item.compressed), facetConflict: item.facetConflict || '',
    })),
    ...(retrievalResult ? { retrievalStats: retrievalResult.stats } : {}),
  };
}
