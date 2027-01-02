import {
  WI_POSITION,
  WI_ROLE_OPTIONS,
  normalizeWorldScanSettings,
  estimateLoreTokens,
} from './worldInfoModel.js';
import { normalizeLoreEntry } from './worldInfoEntryCodec.js';
import { renderTemplate } from '../templates/engine.js';
import { compareActivatedWorldEntries } from './worldEntrySort.js';
import { packLoreBudget, resolveLoreBudget } from '../lore/packer.js';
import {
  matchWorldInfoKey,
  evaluateSecondaryLogic,
  passesCharacterAndTriggerFilters,
  evaluateTimedEffectStatus,
  resolveInclusionGroups,
} from './worldInfoMatchers.js';

export { matchWorldInfoKey };

function buildEntryPool(books, extraContext, generationType) {
  const pool = [];
  const seenIds = new Set();
  for (const book of books) {
    if (!book || !Array.isArray(book.entries)) continue;
    const bookName = String(book.name || 'World').trim() || 'World';
    const bookSource = String(book.source || 'world');
    book.entries.forEach((rawEntry, idx) => {
      const entry = normalizeLoreEntry(rawEntry, idx);
      if (entry.disable || !entry.content.trim()) return;
      const compositeId = `${bookName}::${entry.uid}`;
      if (seenIds.has(compositeId)) return;
      seenIds.add(compositeId);
      if (!passesCharacterAndTriggerFilters(entry, { ...extraContext, generationType })) return;
      pool.push({ compositeId, bookName, bookSource, entry });
    });
  }
  return pool;
}

function buildEntryBaseHaystack(entry, messageStrings, cfg, extraContext) {
  const depth =
    entry.scanDepth !== null && entry.scanDepth !== undefined ? entry.scanDepth : cfg.scanDepth;
  const chunks = depth > 0 ? [...messageStrings.slice(-depth)] : [];
  if (entry.matchPersonaDescription && extraContext.personaDescription) {
    chunks.push(extraContext.personaDescription);
  }
  if (entry.matchCharacterDescription && extraContext.charDescription) {
    chunks.push(extraContext.charDescription);
  }
  if (entry.matchCharacterPersonality && extraContext.charPersonality) chunks.push(extraContext.charPersonality);
  if (entry.matchScenario && extraContext.scenario) chunks.push(extraContext.scenario);
  if (entry.matchCreatorNotes && extraContext.creatorNotes) {
    chunks.push(extraContext.creatorNotes);
  }
  if (entry.matchCharacterDepthPrompt && extraContext.depthPrompt) {
    chunks.push(extraContext.depthPrompt);
  }
  return chunks.join('\n');
}

function checkEntryAgainstBuffer(entry, bufferText, cfg) {
  if (!entry.key || entry.key.length === 0) return { hit: false, matchedKey: '' };
  const opts = {
    caseSensitive: entry.caseSensitive !== null ? entry.caseSensitive : cfg.caseSensitive,
    matchWholeWords: entry.matchWholeWords !== null ? entry.matchWholeWords : cfg.matchWholeWords,
  };
  const matchedKey = entry.key.find((k) => matchWorldInfoKey(bufferText, k, opts)) || '';
  if (!matchedKey) return { hit: false, matchedKey: '' };

  if (entry.selective && entry.keysecondary.length > 0) {
    const secOk = evaluateSecondaryLogic(entry.keysecondary, entry.selectiveLogic, (sk) =>
      matchWorldInfoKey(bufferText, sk, opts),
    );
    if (!secOk) return { hit: false, matchedKey: '' };
  }
  const keywordScore = entry.key.filter((key) => matchWorldInfoKey(bufferText, key, opts)).length
    + (entry.selective ? entry.keysecondary.filter((key) => matchWorldInfoKey(bufferText, key, opts)).length : 0);
  return { hit: true, matchedKey, keywordScore };
}

/**
 * Isomorphic SillyTavern World Info Scanner & Live Debugger Engine.
 */
export function runWorldInfoEngine({
  books = [],
  scanSettings = {},
  messages = [],
  extraContext = {},
  macroCtx = extraContext,
  renderMessage = (m) => renderTemplate(
    typeof m === 'string' ? m : m.rawContent ?? m.text, macroCtx,
  ),
  generationType = 'normal',
  maxContextTokens = 16384,
  ignoreProbability = false,
  rng = Math.random,
  retrieval = null,
} = {}) {
  const cfg = normalizeWorldScanSettings({ world_info: scanSettings });
  const messageStrings = (Array.isArray(messages) ? messages : []).map((m) => {
    if (typeof m === 'string') return renderMessage(m);
    if (!m || typeof m !== 'object') return '';
    const txt = renderMessage(m);
    if (cfg.includeNames && m.speakerName && !txt.startsWith(`${m.speakerName}:`)) {
      return `${m.speakerName}: ${txt}`;
    }
    return txt;
  });

  const pool = buildEntryPool(books, extraContext, generationType);
  if (pool.length === 0) {
    return {
      activated: [],
      skippedByBudget: [],
      totalTokens: 0,
      budgetTokens: 0,
      recursionStepsRun: 0,
      positions: {
        beforeChar: [],
        afterChar: [],
        anTop: [],
        anBottom: [],
        atDepth: [],
        emTop: [],
        emBottom: [],
      },
    };
  }

  // Reuse a rendered entry for recursion and packing, not its template source.
  const rendered = new Map();
  const entryText = (item, source = item.injectedText ?? item.entry.content) => {
    const cached = rendered.get(item.compositeId);
    if (cached?.source === source) return cached.text;
    const text = renderTemplate(source, macroCtx);
    rendered.set(item.compositeId, { source, text });
    return text;
  };
  const activatedMap = new Map();
  let recursionBuffer = '';
  let step = 0;
  const maxSteps = cfg.recursive ? Math.max(0, cfg.maxRecursionSteps) : 0;

  while (step <= maxSteps) {
    const stepCandidates = [];

    for (const item of pool) {
      if (activatedMap.has(item.compositeId)) continue;
      const { entry } = item;

      if (step > 0 && entry.excludeRecursion) continue;
      if (step === 0 && entry.delayUntilRecursion) continue;
      if (
        typeof entry.delayUntilRecursion === 'number' &&
        entry.delayUntilRecursion > 0 &&
        step < entry.delayUntilRecursion
      ) {
        continue;
      }

      let matchedKey = '';
      let keywordScore = 0;
      let triggerReason;

      if (entry.constant) {
        if (step > 0) continue;
        triggerReason = 'constant';
      } else {
        const timed = evaluateTimedEffectStatus(
          entry,
          messageStrings,
          (msgText) => checkEntryAgainstBuffer(entry, msgText, cfg).hit,
        );
        if (timed.blocked) continue;

        if (timed.stickyHit && step === 0) {
          triggerReason = 'sticky';
          matchedKey = 'Sticky';
        } else {
          const targetText =
            step === 0
              ? buildEntryBaseHaystack(entry, messageStrings, cfg, extraContext)
              : recursionBuffer;
          const res = checkEntryAgainstBuffer(entry, targetText, cfg);
          if (!res.hit) continue;
          matchedKey = res.matchedKey;
          keywordScore = res.keywordScore;
          triggerReason = step > 0 ? 'recursion' : 'keyword';
        }
      }

      if (!ignoreProbability && entry.useProbability && entry.probability < 100) {
        if (rng() * 100 > entry.probability) continue;
      }

      stepCandidates.push({ ...item, matchedKey, keywordScore, triggerReason, recursionStep: step });
    }

    if (stepCandidates.length === 0) break;

    const groupWinners = resolveInclusionGroups(stepCandidates, rng, cfg);
    const nextRecursionTexts = [];
    for (const winner of groupWinners) {
      activatedMap.set(winner.compositeId, winner);
      if (step < maxSteps && !winner.entry.preventRecursion) {
        const text = entryText(winner);
        if (text) nextRecursionTexts.push(text);
      }
    }

    if (!cfg.recursive || nextRecursionTexts.length === 0) break;
    recursionBuffer = nextRecursionTexts.join('\n');
    step += 1;
  }

  const retrievalActive = cfg.retrieval.enabled !== false && retrieval !== null;
  if (retrievalActive && Array.isArray(retrieval.entries)) {
    const poolById = new Map(pool.map((item) => [item.compositeId, item]));
    const classicGroups = new Set(Array.from(activatedMap.values(), (item) => item.entry.group).filter(Boolean));
    const candidates = new Map();
    for (const hit of retrieval.entries) {
      const item = poolById.get(hit.key);
      if (!item) continue;
      if (item.entry.retrievalMode === 'keywords_only') continue;
      const timed = evaluateTimedEffectStatus(
        item.entry,
        messageStrings,
        (text) => checkEntryAgainstBuffer(item.entry, text, cfg).hit,
      );
      if (timed.blocked) continue;
      const existing = activatedMap.get(item.compositeId);
      const wholeEntry = item.entry.keepWhole || hit.wholeEntry;
      const metadata = {
        injectedText: wholeEntry ? item.entry.content : (hit.text || item.entry.content),
        retrievalScore: hit.score,
        retrievalPassages: hit.passages || [],
        matchedTerms: hit.matchedTerms || [],
        wholeEntry: Boolean(wholeEntry),
        compressed: !wholeEntry && Boolean(hit.compressed),
        facetConflict: !wholeEntry ? (hit.facetConflict || '') : '',
      };
      if (existing) {
        if (existing.entry.constant) {
          activatedMap.set(item.compositeId, {
            ...existing,
            injectedText: existing.entry.content,
            retrievalScore: hit.score,
            matchedTerms: metadata.matchedTerms,
            wholeEntry: true,
            compressed: false,
            facetConflict: '',
          });
        } else {
          activatedMap.set(item.compositeId, {
            ...existing,
            ...metadata,
            mechanism: existing.triggerReason === 'keyword' ? `keyword+${hit.mechanism || 'bm25'}` : existing.triggerReason,
          });
        }
        continue;
      }
      if (item.entry.group && classicGroups.has(item.entry.group)) continue;
      const candidate = {
        ...item,
        ...metadata,
        triggerReason: hit.mechanism || 'bm25',
        mechanism: hit.mechanism || 'bm25',
        matchedKey: metadata.matchedTerms[0] || '',
        recursionStep: 0,
      };
      const groupKey = item.entry.group ? `group:${item.entry.group}` : `entry:${item.compositeId}`;
      if (!candidates.has(groupKey)) candidates.set(groupKey, []);
      candidates.get(groupKey).push(candidate);
    }
    const retrievalCandidates = Array.from(candidates.values()).flatMap((members) => {
      if (members.some((member) => member.entry.groupOverride || (member.entry.useGroupScoring ?? cfg.useGroupScoring))) {
        return members;
      }
      const best = members.reduce((score, member) => Math.max(score, member.retrievalScore), -Infinity);
      return members.filter((member) => member.retrievalScore === best);
    });
    for (const winner of resolveInclusionGroups(retrievalCandidates, rng, cfg)) {
      activatedMap.set(winner.compositeId, winner);
    }
  }

  const ordered = Array.from(activatedMap.values())
    .sort(compareActivatedWorldEntries)
    .map((item) => {
      const text = entryText(item);
      if (retrievalActive) return { ...item, injectedText: text };
      return { ...item, entry: { ...item.entry, content: text } };
    })
    .filter((item) => (item.injectedText ?? item.entry.content).trim());
  const activatedRawTokens = ordered.reduce(
    (sum, item) => sum + estimateLoreTokens(item.injectedText ?? item.entry.content),
    0,
  );

  const pctBudget = Math.max(
    64,
    Math.floor((maxContextTokens * (cfg.contextBudgetPercent || 25)) / 100),
  );
  const classicBudgetTokens =
    cfg.budgetCapTokens > 0 ? Math.min(pctBudget, cfg.budgetCapTokens) : pctBudget;
  const caps = [cfg.budgetCapTokens, cfg.retrieval.loreBudgetCapTokens].filter((cap) => cap > 0);
  const resolvedBudget = retrievalActive
    ? resolveLoreBudget({
        maxContextTokens,
        activatedTokens: activatedRawTokens,
        loreBudgetPercent: cfg.retrieval.loreBudgetPercent,
        loreBudgetCapTokens: caps.length > 0 ? Math.min(...caps) : 0,
      })
    : null;
  const budgetTokens = resolvedBudget ? resolvedBudget.budgetTokens : classicBudgetTokens;

  // Hard budget: every entry is checked, `constant` included. Constant entries get a
  // guaranteed reserve slice instead of an unlimited pass, and the rest is ranked by
  // priority (author keyword/sticky/recursion > pure retrieval) then relevance score.
  // Scene-relevant constants carry their relevance score into Pass 3 (leftover) so they
  // win whole before irrelevant constants, and oversized constants that exceed the reserve
  // fall back to their scene-relevant excerpt instead of disappearing completely.
  const reservePercent = cfg.retrieval?.constantReservePercent ?? 35;
  const legacyUnlimited = Boolean(cfg.retrieval?.legacyConstantUnlimited);
  const constantReserveTokens = Math.floor((budgetTokens * reservePercent) / 100);
  const constantExcerptById = new Map(
    retrievalActive && Array.isArray(retrieval.constantExcerpts)
      ? retrieval.constantExcerpts.map((hit) => [hit.key, hit])
      : [],
  );

  const packItems = ordered.map((item) => {
    const baseText = item.injectedText ?? item.entry.content;
    const baseTokens = estimateLoreTokens(baseText);
    const isClassicMatch = ['keyword', 'sticky', 'recursion'].includes(item.triggerReason);
    if (retrievalActive && item.entry.constant && !legacyUnlimited && !item.entry.ignoreBudget) {
      const excerpt = constantExcerptById.get(item.compositeId);
      if (excerpt) {
        if (!item.entry.keepWhole && baseTokens > constantReserveTokens && excerpt.text && excerpt.tokens < baseTokens) {
          const injectedText = entryText(item, excerpt.text);
          return {
            ...item,
            injectedText,
            mechanism: `constant+${excerpt.mechanism || 'bm25'}`,
            retrievalScore: excerpt.score,
            retrievalPassages: excerpt.passages || [],
            matchedTerms: excerpt.matchedTerms || [],
            wholeEntry: false,
            compressed: Boolean(excerpt.compressed),
            facetConflict: excerpt.facetConflict || '',
            tokens: estimateLoreTokens(injectedText),
            order: item.entry.order,
            isConstant: false,
            priority: 0,
            score: excerpt.score * 1.15,
          };
        }
        return {
          ...item,
          injectedText: baseText,
          mechanism: item.mechanism || item.triggerReason,
          retrievalScore: excerpt.score,
          matchedTerms: excerpt.matchedTerms || item.matchedTerms || [],
          tokens: baseTokens,
          order: item.entry.order,
          isConstant: true,
          priority: 0,
          score: excerpt.score,
        };
      }
    }
    return {
      ...item,
      ...(retrievalActive ? {
        injectedText: baseText,
        mechanism: item.mechanism || item.triggerReason,
      } : {}),
      tokens: baseTokens,
      order: item.entry.order,
      isConstant: Boolean(item.entry.constant),
      priority: isClassicMatch ? 1 : 0,
      score: item.retrievalScore ?? 0,
    };
  });

  const packed = packLoreBudget({
    items: packItems,
    budgetTokens,
    constantReservePercent: reservePercent,
    legacyConstantUnlimited: legacyUnlimited,
  });

  const finalActivated = packed.included
    .slice()
    .sort(compareActivatedWorldEntries)
    .map((item) => ({
      ...item,
      roleString: WI_ROLE_OPTIONS.find((r) => r.value === item.entry.role)?.role || 'system',
    }));
  const skippedByBudget = packed.skipped;
  const usedTokens = packed.usedTokens;

  return {
    activated: finalActivated,
    skippedByBudget,
    totalTokens: usedTokens,
    activatedRawTokens,
    budgetTokens,
    retentionPercent: resolvedBudget ? resolvedBudget.budgetPercent : null,
    constantReserveTokens: packed.constantReserveTokens,
    constantTokens: packed.constantTokens,
    constantDropped: packed.constantDropped,
    overflowTokens: packed.overflowTokens,
    legacyConstantUnlimited: packed.legacyConstantUnlimited,
    recursionStepsRun: step,
    positions: {
      beforeChar: finalActivated.filter((x) => x.entry.position === WI_POSITION.BEFORE_CHAR),
      afterChar: finalActivated.filter((x) => x.entry.position === WI_POSITION.AFTER_CHAR),
      anTop: finalActivated.filter((x) => x.entry.position === WI_POSITION.AN_TOP),
      anBottom: finalActivated.filter((x) => x.entry.position === WI_POSITION.AN_BOTTOM),
      atDepth: finalActivated.filter((x) => x.entry.position === WI_POSITION.AT_DEPTH),
      emTop: finalActivated.filter((x) => x.entry.position === WI_POSITION.EM_TOP),
      emBottom: finalActivated.filter((x) => x.entry.position === WI_POSITION.EM_BOTTOM),
    },
  };
}
