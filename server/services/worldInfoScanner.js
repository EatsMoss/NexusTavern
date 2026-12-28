import fs from 'node:fs';
import path from 'node:path';
import { readStoredJson } from '../utils/storedJson.js';
import { WORLDS_DIR, resolveCharacterAuxWorlds } from './worldBindingsStore.js';
import { resolveMacros, estimateTokens } from './macroResolver.js';
import {
  WI_POSITION,
  normalizeWorldScanSettings,
} from '../../src/core/worlds/worldInfoModel.js';
import {
  parseWorldBookDocument,
  resolveLoreEntryDisplayTitle,
} from '../../src/core/worlds/worldInfoSerializer.js';
import { runWorldInfoEngine } from '../../src/core/worlds/worldInfoEngine.js';

function loadParsedWorldBook(worldName, sourceTag = 'world') {
  const clean = String(worldName || '').trim().replace(/\.json$/i, '');
  if (!clean) return null;
  const filePath = path.join(WORLDS_DIR, `${path.basename(clean)}.json`);
  if (!fs.existsSync(filePath)) return null;
  const raw = readStoredJson(filePath);
  const parsed = parseWorldBookDocument(raw);
  return { name: clean, source: sourceTag, entries: parsed.entries };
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


export function scanWorldInfoForPrompt({
  card,
  settings,
  chatMetadata = {},
  personaLorebook = '',
  messages = [],
  recentMessagesText = '',
  wiFormat = '{0}',
  macroCtx = {},
  generationType = 'normal',
  maxContextTokens = 16384,
  ignoreProbability = false,
  includeContent = false,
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

  const scanResult = runWorldInfoEngine({
    books,
    scanSettings,
    messages: effectiveMessages,
    extraContext: {
      charName: macroCtx.charName || card?.name || '',
      cardAvatar: card?.avatar || '',
      cardTags: Array.isArray(card?.tags) ? card.tags : [],
      personaDescription: macroCtx.personaDescription || '',
      charDescription: macroCtx.charDescription || '',
      scenario: macroCtx.charScenario || '',
      creatorNotes: card?.creator_notes || '',
      depthPrompt: card?.extensions?.depth_prompt?.prompt || '',
    },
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
    const entryMacroCtx = { ...macroCtx, sourceId: `world:${item.bookName}:${item.entry.uid}` };
    const resolvedContent = resolveMacros(item.entry.content, entryMacroCtx).trim();
    if (!resolvedContent) continue;
    const formatted =
      wiFormat && wiFormat.includes('{0}')
        ? resolveMacros(wiFormat.replace(/\{0\}/g, resolvedContent), macroCtx)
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
      ...(includeContent ? { content: formatted } : {}),
    });

    if (item.entry.position === WI_POSITION.OUTLET) {
      const rawExtra = item.entry.rawExtra || {};
      const key = String(rawExtra.outletName ?? rawExtra.extensions?.outletName ?? '').trim();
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
  };
}
