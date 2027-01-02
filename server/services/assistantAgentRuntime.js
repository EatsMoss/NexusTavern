/**
 * Autonomous Assistant Agent Runtime.
 * Attaches structured agent tools (interactive questions, planning, web search,
 * web fetch, lorebook CRUD, and app settings management) when generating inside
 * NexusTavern Assistant Mode (`ASSISTANT_AVATAR_ID`).
 */
import crypto from 'node:crypto';
import { createToolRegistry } from '../../src/core/tools/registry.js';
import { FETCH_WEB_CONTENT_TOOL, WEB_FETCH_LIMITS } from '../../src/core/tools/webFetch.js';
import {
  ASSISTANT_AGENT_TOOL_DEFINITIONS,
  isAssistantAvatar,
  normalizeAgentActivity,
} from '../../src/core/assistant/assistantContracts.js';
import { BUILTIN_THEME_PRESETS } from '../../src/core/customization/customizationDefaults.js';
import { normalizeWorldScanSettings } from '../../src/core/worlds/worldInfoModel.js';
import { normalizeLoreEntry } from '../../src/core/worlds/worldInfoSerializer.js';
import { createWebFetchService } from './webFetchService.js';
import { createWebSearchService } from './webSearchService.js';
import {
  listWorldsDetailed,
  getWorldBookByName,
  createWorldBookFile,
  saveWorldBookFile,
} from './worldStore.js';
import { saveWorldScanSettingsPatch } from './worldMutations.js';
import { readUserSettings } from './cardStore.js';
import {
  readCustomizationConfig,
  writeCustomizationConfig,
  listCustomThemePresets,
} from './customizationStore.js';

const ASSISTANT_WEB_FETCH_MAX_CALLS = 12;
const ASSISTANT_WEB_FETCH_MAX_BYTES = WEB_FETCH_LIMITS.resultBytes * 2;

function toLoreEntryInput(raw = {}, uid = 0, displayIndex = 0) {
  const keys = Array.isArray(raw.keys)
    ? raw.keys.map((k) => String(k || '').trim()).filter(Boolean)
    : [];
  const secondaryKeys = Array.isArray(raw.secondaryKeys)
    ? raw.secondaryKeys.map((k) => String(k || '').trim()).filter(Boolean)
    : [];
  return normalizeLoreEntry(
    {
      uid,
      displayIndex,
      comment: String(raw.title || raw.comment || 'Untitled Entry').trim(),
      key: keys,
      keysecondary: secondaryKeys,
      content: String(raw.content || ''),
      constant: Boolean(raw.constant),
      selective: secondaryKeys.length > 0,
      order: Number.isFinite(Number(raw.order)) ? Number(raw.order) : 100,
      position: Number.isFinite(Number(raw.position)) ? Number(raw.position) : 0,
      depth: Number.isFinite(Number(raw.depth)) ? Number(raw.depth) : 4,
      disable: Boolean(raw.disable),
    },
    uid,
  );
}

export function attachAssistantAgentRuntime(
  runtime,
  {
    requestId = '',
    characterAvatar = '',
    onEvent = () => {},
    webSearchService = createWebSearchService(),
    webFetchService = createWebFetchService(),
  } = {},
) {
  if (!isAssistantAvatar(characterAvatar)) return null;

  const agentState = {
    plan: null,
    actions: [],
    questionPrompt: null,
    pausedForQuestions: false,
  };

  let fetchCalls = 0;
  let fetchBytes = 0;

  const emitAgentEvent = (payload) => {
    onEvent({
      type: 'agent_event',
      requestId,
      ...payload,
      activity: normalizeAgentActivity(agentState),
    });
  };

  const recordAction = (action) => {
    const entry = {
      id: action.id || `act_${crypto.randomUUID().slice(0, 8)}`,
      tool: String(action.tool || ''),
      status: action.status || 'success',
      title: String(action.title || action.tool || 'Action'),
      summary: String(action.summary || ''),
      targetType: action.targetType || '',
      targetId: action.targetId || '',
      undo: action.undo || null,
    };
    const existingIdx = agentState.actions.findIndex((item) => item.id === entry.id);
    if (existingIdx >= 0) {
      agentState.actions[existingIdx] = entry;
    } else {
      agentState.actions.push(entry);
    }
    emitAgentEvent({ kind: 'action', action: entry });
    return entry;
  };

  const handlers = new Map();

  // 1. Interactive User Questions (pauses execution cleanly)
  handlers.set('ask_user_questions', async (args, { callId }) => {
    const rawQuestions = Array.isArray(args?.questions) ? args.questions : [];
    const normalizedQuestions = rawQuestions
      .filter((q) => q && typeof q.question === 'string' && Array.isArray(q.options) && q.options.length > 0)
      .slice(0, 4)
      .map((q, idx) => ({
        id: String(q.id || `q_${idx + 1}`),
        question: q.question.trim(),
        multiSelect: Boolean(q.multiSelect),
        options: q.options.map((o) => String(o || '').trim()).filter(Boolean).slice(0, 6),
      }));

    if (normalizedQuestions.length === 0) {
      return { status: 'failed', message: 'At least one valid question with options is required.' };
    }

    agentState.questionPrompt = {
      callId: String(callId || `q_${Date.now()}`),
      intro: String(args?.intro || '').trim(),
      answered: false,
      answers: null,
      questions: normalizedQuestions,
    };
    agentState.pausedForQuestions = true;
    emitAgentEvent({ kind: 'questions', questionPrompt: agentState.questionPrompt });

    return {
      status: 'awaiting_user_input',
      stopExecution: true,
      message: 'Questions presented to the user. Wait for their reply.',
    };
  });

  // 2. Task Planning Checklist
  handlers.set('update_agent_plan', async (args) => {
    const rawSteps = Array.isArray(args?.steps) ? args.steps : [];
    const steps = rawSteps
      .filter((s) => s && typeof s.title === 'string' && s.title.trim())
      .slice(0, 12)
      .map((s) => ({
        title: s.title.trim(),
        status: ['pending', 'in_progress', 'done', 'skipped'].includes(s.status)
          ? s.status
          : 'pending',
      }));
    if (steps.length === 0) {
      return { status: 'failed', message: 'Plan must include at least one step.' };
    }
    agentState.plan = {
      title: String(args?.title || 'Task Plan').trim(),
      steps,
    };
    emitAgentEvent({ kind: 'plan', plan: agentState.plan });
    return { status: 'success', stepsCount: steps.length };
  });

  // 3. Server-side Web Search
  handlers.set('search_web', async (args, { signal, callId }) => {
    const actionId = `search_${callId || Date.now()}`;
    const query = String(args?.query || '').trim();
    recordAction({
      id: actionId,
      tool: 'search_web',
      status: 'running',
      title: `Searching web: "${query}"`,
      summary: args?.source && args.source !== 'auto' ? `Source: ${args.source}` : 'Web & Wiki search',
      targetType: 'web',
    });

    const result = await webSearchService.search(args, { signal });
    recordAction({
      id: actionId,
      tool: 'search_web',
      status: result.status === 'success' ? 'success' : 'failed',
      title: `Web search: "${query}"`,
      summary:
        result.status === 'success'
          ? `Found ${result.results?.length || 0} result(s)`
          : result.message || 'Search failed',
      targetType: 'web',
    });
    return result;
  });

  // 4. Web Fetch (automatically available in Assistant Mode with generous research budget)
  handlers.set('fetch_web_content', async (args, { signal, callId }) => {
    signal?.throwIfAborted();
    if (fetchCalls >= ASSISTANT_WEB_FETCH_MAX_CALLS || fetchBytes >= ASSISTANT_WEB_FETCH_MAX_BYTES) {
      return {
        status: 'failed',
        code: 'web_budget',
        message: 'Web reading budget reached for this turn. Synthesize using the sources already read.',
      };
    }
    fetchCalls += 1;
    const emitFetch = (event) => {
      if (!signal?.aborted) onEvent({ type: 'web_fetch', requestId, callId, ...event });
    };
    emitFetch({ status: 'reading', url: args.url });
    let result;
    try {
      result = await webFetchService.fetchContent(args, { signal });
    } catch (err) {
      if (signal?.aborted || err?.name === 'AbortError') throw err;
      result = { status: 'failed', code: 'unavailable', message: 'Unable to read this page.' };
    }
    signal?.throwIfAborted();
    const remaining = ASSISTANT_WEB_FETCH_MAX_BYTES - fetchBytes;
    if (result.status === 'success') {
      while (Buffer.byteLength(JSON.stringify(result)) > remaining && (result.links?.length || result.text?.length)) {
        result.truncated = true;
        if (result.links?.length) result.links.pop();
        else result.text = result.text.slice(0, Math.floor(result.text.length * 0.8));
      }
      fetchBytes += Buffer.byteLength(JSON.stringify(result));
    }
    emitFetch({
      status: result.status,
      url: result.url || args.url,
      title: result.title || '',
      truncated: result.truncated === true,
      code: result.code,
      message: result.message,
    });
    return result;
  });

  // 5. Lorebook Tools
  handlers.set('list_lorebooks', async () => {
    const worlds = listWorldsDetailed();
    return {
      status: 'success',
      count: worlds.length,
      lorebooks: worlds.map((w) => ({
        name: w.name,
        entriesCount: w.entriesCount,
        activeCount: w.activeCount,
        constantCount: w.constantCount,
        totalTokens: w.totalTokens,
        isGlobal: w.isGlobal,
        boundCharacters: w.boundCharacterAvatars,
      })),
    };
  });

  handlers.set('get_lorebook', async (args) => {
    try {
      const book = getWorldBookByName(args?.name);
      const includeContent = args?.includeContent !== false;
      return {
        status: 'success',
        name: book.name,
        entriesCount: book.entries.length,
        entries: book.entries.slice(0, 60).map((e) => ({
          uid: e.uid,
          title: e.comment || '',
          keys: e.key || [],
          secondaryKeys: e.keysecondary || [],
          constant: Boolean(e.constant),
          disable: Boolean(e.disable),
          order: e.order,
          position: e.position,
          ...(includeContent ? { content: String(e.content || '').slice(0, 1200) } : {}),
        })),
      };
    } catch (err) {
      return { status: 'failed', message: err?.message || 'Lorebook not found.' };
    }
  });

  handlers.set('create_lorebook', async (args, { callId }) => {
    const rawName = String(args?.name || '').trim();
    if (!rawName) return { status: 'failed', message: 'Lorebook name is required.' };
    const rawEntries = Array.isArray(args?.entries) ? args.entries : [];
    const normalizedEntries = rawEntries.map((e, idx) => toLoreEntryInput(e, idx, idx));
    const created = await createWorldBookFile({
      name: rawName,
      entries: normalizedEntries,
    });
    if (args?.activateGlobally) {
      const cur = normalizeWorldScanSettings(readUserSettings());
      const nextGlobal = Array.from(new Set([...cur.globalSelect, created.name]));
      await saveWorldScanSettingsPatch({ globalSelect: nextGlobal });
    }
    runtime.sideEffectsStarted = true;
    recordAction({
      id: `world_create_${callId || Date.now()}`,
      tool: 'create_lorebook',
      status: 'success',
      title: `Created lorebook "${created.name}"`,
      summary: `${created.entries.length} ${created.entries.length === 1 ? 'entry' : 'entries'}${args?.activateGlobally ? ' • Enabled globally' : ''}`,
      targetType: 'lorebook',
      targetId: created.name,
      undo: { kind: 'delete_lorebook', worldName: created.name },
    });
    return {
      status: 'success',
      name: created.name,
      entriesCount: created.entries.length,
      activatedGlobally: Boolean(args?.activateGlobally),
    };
  });

  handlers.set('upsert_lorebook_entries', async (args, { callId }) => {
    const rawName = String(args?.name || '').trim();
    const incoming = Array.isArray(args?.entries) ? args.entries : [];
    if (!rawName || incoming.length === 0) {
      return { status: 'failed', message: 'Lorebook name and at least one entry are required.' };
    }

    let existing = null;
    try {
      existing = getWorldBookByName(rawName);
    } catch {
      if (!args?.createIfMissing) {
        return { status: 'failed', message: `Lorebook "${rawName}" does not exist. Set createIfMissing: true or call create_lorebook first.` };
      }
    }

    const previousEntries = existing ? structuredClone(existing.entries) : null;
    const previousRawBookExtra = existing ? structuredClone(existing.rawBookExtra || {}) : null;

    if (!existing) {
      const normalizedEntries = incoming.map((e, idx) => toLoreEntryInput(e, idx, idx));
      const created = await createWorldBookFile({ name: rawName, entries: normalizedEntries });
      runtime.sideEffectsStarted = true;
      recordAction({
        id: `world_upsert_${callId || Date.now()}`,
        tool: 'upsert_lorebook_entries',
        status: 'success',
        title: `Created "${created.name}" with ${created.entries.length} entries`,
        summary: incoming.map((e) => e.title).filter(Boolean).slice(0, 4).join(', '),
        targetType: 'lorebook',
        targetId: created.name,
        undo: { kind: 'delete_lorebook', worldName: created.name },
      });
      return { status: 'success', name: created.name, added: created.entries.length, updated: 0, totalEntries: created.entries.length };
    }

    const nextEntries = existing.entries.map((e) => ({ ...e }));
    let nextUid = nextEntries.reduce((max, e) => Math.max(max, Number(e.uid) || 0), -1) + 1;
    let added = 0;
    let updated = 0;

    for (const item of incoming) {
      const targetTitleLower = String(item.title || '').trim().toLowerCase();
      let matchIdx = -1;
      if (Number.isInteger(item.uid)) {
        matchIdx = nextEntries.findIndex((e) => Number(e.uid) === Number(item.uid));
      }
      if (matchIdx < 0 && targetTitleLower) {
        matchIdx = nextEntries.findIndex(
          (e) => String(e.comment || '').trim().toLowerCase() === targetTitleLower,
        );
      }

      if (matchIdx >= 0) {
        const prev = nextEntries[matchIdx];
        nextEntries[matchIdx] = toLoreEntryInput(
          {
            ...item,
            keys: item.keys ?? prev.key,
            secondaryKeys: item.secondaryKeys ?? prev.keysecondary,
            constant: item.constant ?? prev.constant,
            order: item.order ?? prev.order,
            position: item.position ?? prev.position,
            depth: item.depth ?? prev.depth,
            disable: item.disable ?? prev.disable,
          },
          prev.uid,
          prev.displayIndex ?? matchIdx,
        );
        updated += 1;
      } else {
        const uid = nextUid;
        nextUid += 1;
        nextEntries.push(toLoreEntryInput(item, uid, nextEntries.length));
        added += 1;
      }
    }

    const saved = await saveWorldBookFile(existing.name, {
      entries: nextEntries,
      rawBookExtra: existing.rawBookExtra,
    });
    runtime.sideEffectsStarted = true;
    recordAction({
      id: `world_upsert_${callId || Date.now()}`,
      tool: 'upsert_lorebook_entries',
      status: 'success',
      title: `Updated lorebook "${saved.name}"`,
      summary: `+${added} added${updated ? `, ${updated} updated` : ''} (${saved.entries.length} total)`,
      targetType: 'lorebook',
      targetId: saved.name,
      undo: {
        kind: 'restore_lorebook',
        worldName: saved.name,
        previousEntries,
        previousRawBookExtra,
      },
    });
    return {
      status: 'success',
      name: saved.name,
      added,
      updated,
      totalEntries: saved.entries.length,
    };
  });

  handlers.set('delete_lorebook_entries', async (args, { callId }) => {
    const rawName = String(args?.name || '').trim();
    if (!rawName) return { status: 'failed', message: 'Lorebook name is required.' };
    let existing;
    try {
      existing = getWorldBookByName(rawName);
    } catch (err) {
      return { status: 'failed', message: err?.message || 'Lorebook not found.' };
    }
    const uidSet = new Set((Array.isArray(args?.uids) ? args.uids : []).map(Number));
    const titleSet = new Set(
      (Array.isArray(args?.titles) ? args.titles : []).map((t) => String(t || '').trim().toLowerCase()),
    );
    const remaining = existing.entries.filter(
      (e) => !uidSet.has(Number(e.uid)) && !titleSet.has(String(e.comment || '').trim().toLowerCase()),
    );
    const removedCount = existing.entries.length - remaining.length;
    if (removedCount === 0) {
      return { status: 'failed', message: 'No matching entries found to delete.' };
    }
    const previousEntries = structuredClone(existing.entries);
    const previousRawBookExtra = structuredClone(existing.rawBookExtra || {});
    const saved = await saveWorldBookFile(existing.name, {
      entries: remaining,
      rawBookExtra: existing.rawBookExtra,
    });
    runtime.sideEffectsStarted = true;
    recordAction({
      id: `world_del_${callId || Date.now()}`,
      tool: 'delete_lorebook_entries',
      status: 'success',
      title: `Removed ${removedCount} ${removedCount === 1 ? 'entry' : 'entries'} from "${saved.name}"`,
      summary: `${saved.entries.length} entries remaining`,
      targetType: 'lorebook',
      targetId: saved.name,
      undo: {
        kind: 'restore_lorebook',
        worldName: saved.name,
        previousEntries,
        previousRawBookExtra,
      },
    });
    return { status: 'success', name: saved.name, removedCount, totalEntries: saved.entries.length };
  });

  handlers.set('update_lorebook_settings', async (args, { callId }) => {
    const cur = normalizeWorldScanSettings(readUserSettings());
    const patch = {};
    const changes = [];

    if (typeof args?.name === 'string' && args.name.trim() && typeof args?.activateGlobally === 'boolean') {
      const targetName = args.name.trim();
      const set = new Set(cur.globalSelect);
      if (args.activateGlobally) {
        set.add(targetName);
        changes.push(`Enabled "${targetName}" globally`);
      } else {
        set.delete(targetName);
        changes.push(`Disabled "${targetName}" globally`);
      }
      patch.globalSelect = Array.from(set);
    }
    if (Number.isInteger(args?.depth)) {
      patch.scanDepth = Math.max(0, Math.min(100, args.depth));
      changes.push(`Scan depth → ${patch.scanDepth}`);
    }
    if (Number.isInteger(args?.budgetPercent)) {
      patch.contextBudgetPercent = Math.max(1, Math.min(100, args.budgetPercent));
      changes.push(`Context budget → ${patch.contextBudgetPercent}%`);
    }
    if (typeof args?.recursive === 'boolean') {
      patch.recursive = args.recursive;
      changes.push(`Recursive scan → ${args.recursive ? 'On' : 'Off'}`);
    }

    if (changes.length === 0) {
      return { status: 'failed', message: 'No valid lorebook settings fields provided.' };
    }

    const saved = await saveWorldScanSettingsPatch(patch);
    runtime.sideEffectsStarted = true;
    recordAction({
      id: `world_cfg_${callId || Date.now()}`,
      tool: 'update_lorebook_settings',
      status: 'success',
      title: 'Updated World Info settings',
      summary: changes.join(' • '),
      targetType: 'lorebook',
      targetId: args?.name ? String(args.name).trim() : '',
      undo: {
        kind: 'restore_world_settings',
        previousScanSettings: {
          globalSelect: cur.globalSelect,
          scanDepth: cur.scanDepth,
          contextBudgetPercent: cur.contextBudgetPercent,
          recursive: cur.recursive,
        },
      },
    });
    return { status: 'success', settings: saved };
  });

  // 6. App Settings Tools
  handlers.set('get_app_settings', async () => {
    const cfg = readCustomizationConfig();
    const customPresets = listCustomThemePresets();
    return {
      status: 'success',
      currentSettings: {
        themePresetId: cfg.activePresetId || '',
        chatMessageStyle: cfg.chatMessageStyle || 'classic',
        chatColumnMaxWidth: cfg.chatColumnMaxWidth,
        fontSize: cfg.fontSize,
        lineHeight: cfg.lineHeight,
        gpuMode: cfg.gpuMode || 'auto',
        chatAndAi: {
          enterToSend: cfg.chatAndAi?.enterToSend || 'enter',
          showMessageTokens: cfg.chatAndAi?.showMessageTokens !== false,
          showMessageTimer: cfg.chatAndAi?.showMessageTimer !== false,
          autoFixMarkdown: Boolean(cfg.chatAndAi?.autoFixMarkdown),
          autoScrollOnStream: cfg.chatAndAi?.autoScrollOnStream !== false,
          completionSoundEnabled: Boolean(cfg.chatAndAi?.completionSoundEnabled),
        },
      },
      availableThemes: [
        ...BUILTIN_THEME_PRESETS.map((p) => ({ id: p.id, name: p.name, mode: p.mode || 'dark', builtin: true })),
        ...customPresets.map((p) => ({ id: p.id, name: p.name, mode: p.mode || 'dark', builtin: false })),
      ],
    };
  });

  handlers.set('update_app_settings', async (args, { callId }) => {
    const current = readCustomizationConfig();
    const previousConfig = {};
    const next = {
      ...current,
      chatAndAi: { ...(current.chatAndAi || {}) },
    };
    const changes = [];

    if (typeof args?.themePresetId === 'string' && args.themePresetId.trim()) {
      const targetId = args.themePresetId.trim();
      const allThemes = [...BUILTIN_THEME_PRESETS, ...listCustomThemePresets()];
      const matched = allThemes.find(
        (p) => p.id.toLowerCase() === targetId.toLowerCase() || p.name.toLowerCase() === targetId.toLowerCase(),
      );
      if (!matched) {
        return {
          status: 'failed',
          message: `Theme "${targetId}" not found. Call get_app_settings first to list available themePresetId values.`,
        };
      }
      previousConfig.activePresetId = current.activePresetId;
      previousConfig.theme = structuredClone(current.theme);
      next.activePresetId = matched.id;
      if (matched.theme) next.theme = structuredClone(matched.theme);
      changes.push(`Theme → ${matched.name}`);
    }

    if (typeof args?.chatMessageStyle === 'string' && ['classic', 'boxed', 'bubbles', 'minimal'].includes(args.chatMessageStyle)) {
      previousConfig.chatMessageStyle = current.chatMessageStyle;
      next.chatMessageStyle = args.chatMessageStyle;
      changes.push(`Message style → ${args.chatMessageStyle}`);
    }

    if (Number.isFinite(Number(args?.chatColumnMaxWidth))) {
      const clamped = Math.max(560, Math.min(1400, Math.round(Number(args.chatColumnMaxWidth))));
      previousConfig.chatColumnMaxWidth = current.chatColumnMaxWidth;
      next.chatColumnMaxWidth = clamped;
      changes.push(`Chat width → ${clamped}px`);
    }

    if (Number.isFinite(Number(args?.fontSize))) {
      const clamped = Math.max(12, Math.min(24, Number(args.fontSize)));
      previousConfig.fontSize = current.fontSize;
      next.fontSize = clamped;
      changes.push(`Font size → ${clamped}px`);
    }

    if (Number.isFinite(Number(args?.lineHeight))) {
      const clamped = Math.max(1.2, Math.min(2.2, Number(args.lineHeight)));
      previousConfig.lineHeight = current.lineHeight;
      next.lineHeight = clamped;
      changes.push(`Line height → ${clamped}`);
    }

    if (typeof args?.gpuMode === 'string' && ['auto', 'high', 'low'].includes(args.gpuMode)) {
      previousConfig.gpuMode = current.gpuMode;
      next.gpuMode = args.gpuMode;
      changes.push(`GPU mode → ${args.gpuMode}`);
    }

    const aiPrev = {};
    const applyAi = (key, value, label) => {
      aiPrev[key] = current.chatAndAi?.[key];
      next.chatAndAi[key] = value;
      changes.push(label);
    };
    if (args?.enterToSend === 'enter' || args?.enterToSend === 'ctrl_enter') {
      applyAi('enterToSend', args.enterToSend, `Send key → ${args.enterToSend === 'enter' ? 'Enter' : 'Ctrl+Enter'}`);
    }
    if (typeof args?.showMessageTokens === 'boolean') {
      applyAi('showMessageTokens', args.showMessageTokens, `Token badges → ${args.showMessageTokens ? 'On' : 'Off'}`);
    }
    if (typeof args?.showMessageTimer === 'boolean') {
      applyAi('showMessageTimer', args.showMessageTimer, `Timer badges → ${args.showMessageTimer ? 'On' : 'Off'}`);
    }
    if (typeof args?.autoFixMarkdown === 'boolean') {
      applyAi('autoFixMarkdown', args.autoFixMarkdown, `Auto-fix Markdown → ${args.autoFixMarkdown ? 'On' : 'Off'}`);
    }
    if (typeof args?.autoScrollOnStream === 'boolean') {
      applyAi('autoScrollOnStream', args.autoScrollOnStream, `Auto-scroll → ${args.autoScrollOnStream ? 'On' : 'Off'}`);
    }
    if (typeof args?.completionSoundEnabled === 'boolean') {
      applyAi('completionSoundEnabled', args.completionSoundEnabled, `Completion sound → ${args.completionSoundEnabled ? 'On' : 'Off'}`);
    }
    if (Object.keys(aiPrev).length > 0) {
      previousConfig.chatAndAi = aiPrev;
    }

    if (changes.length === 0) {
      return { status: 'failed', message: 'No valid settings fields were provided to update.' };
    }

    await writeCustomizationConfig(next);
    runtime.sideEffectsStarted = true;
    recordAction({
      id: `settings_${callId || Date.now()}`,
      tool: 'update_app_settings',
      status: 'success',
      title: 'Updated app settings',
      summary: changes.join(' • '),
      targetType: 'settings',
      targetId: 'customization',
      undo: { kind: 'restore_settings', previousConfig },
    });

    return { status: 'success', updated: changes };
  });

  // Merge all Assistant Agent tools + Web Fetch into the toolRuntime
  const agentToolDefs = [
    ...ASSISTANT_AGENT_TOOL_DEFINITIONS.map((def) => ({
      ...def,
      validateArguments: (args) => (args && typeof args === 'object' && !Array.isArray(args) ? args : {}),
    })),
    FETCH_WEB_CONTENT_TOOL,
  ];
  const agentRegistry = createToolRegistry(agentToolDefs);
  const existingRegistry = runtime.registry;
  const existingDefs = existingRegistry
    .list()
    .filter((def) => !handlers.has(def.name));
  const mergedDefs = [...existingDefs, ...agentRegistry.list()];

  runtime.registry = createToolRegistry(
    mergedDefs.map((definition) => ({
      ...definition,
      validateArguments: (args) =>
        (handlers.has(definition.name) ? agentRegistry : existingRegistry).validateCall({
          id: 'validation',
          name: definition.name,
          arguments: args,
        }).arguments,
    })),
  );

  for (const [name, fn] of handlers.entries()) {
    runtime.handlers.set(name, fn);
  }

  const prevAuthorize = runtime.authorize;
  runtime.authorize = async (name) => {
    if (handlers.has(name)) return; // Assistant agent tools are always authorized in Assistant Mode
    return prevAuthorize?.(name);
  };

  runtime.getDefinitions = () => runtime.registry.list();
  runtime.isAssistantAgent = true;
  runtime.agentState = agentState;
  runtime.stopAfterTools = (results = []) =>
    results.some((r) => r?.output?.stopExecution === true) || agentState.pausedForQuestions;

  return {
    agentState,
    getActivity: () => normalizeAgentActivity(agentState),
  };
}
