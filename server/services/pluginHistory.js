import path from 'node:path';
import { createHash } from 'node:crypto';
import { PluginHistoryError, validatePluginHistoryPage, validatePluginContextSelection } from '../../src/core/plugins/historyContracts.js';
import { resolveChatFilePath, readParsedJsonlChat, writeParsedJsonlChat, resolveChatPersonaState } from './chatJsonlCodec.js';
import { readUserSettings } from './cardStore.js';
import { withChatMutation } from './chatMutationQueue.js';
import { pluginChatEvents } from './pluginChatEvents.js';
import { scanWorldInfoForPrompt } from './worldInfoScanner.js';
import { PLUGIN_DATA_PAGE_MAX_BYTES } from '../../src/core/plugins/resourceLimits.js';

export const pluginHistoryRevision = (messages) => createHash('sha256').update(JSON.stringify(messages)).digest('hex');
const fail = (code) => { throw new PluginHistoryError(code); };
export function createPluginHistoryService({ authorizeRuntime, resolve = resolveChatFilePath,
  read = readParsedJsonlChat, write = writeParsedJsonlChat, lock = withChatMutation, events = pluginChatEvents,
  settings = readUserSettings, scanLore = scanWorldInfoForPrompt, claimOperation } = {}) {
  const authorize = (id, token, capability) => {
    if (!authorizeRuntime(id, token).includes(capability)) fail('PLUGIN_HISTORY_DENIED');
  };
  return Object.freeze({ async execute(id, token, operation, target, request = {}) {
    if (operation === 'context') {
      const options = validatePluginContextSelection(request); const messages = []; let revision;
      const append = async (name, req, project) => {
        const result = await this.execute(id, token, name, target, req);
        if (revision && result.revision !== revision || options.revision && result.revision !== options.revision) fail('PLUGIN_HISTORY_STALE');
        revision = result.revision; messages.push(...project(result));
      };
      if (options.last) await append('page', { limit: options.last, ...(options.revision ? { revision: options.revision } : {}) }, (result) => result.messages.map(({ role, text }) => ({ role, content: text })));
      if (options.card) await append('card', {}, (result) => result.card ? [{ role: 'system', content: JSON.stringify(result.card) }] : []);
      if (options.persona) await append('persona', {}, (result) => result.persona ? [{ role: 'system', content: JSON.stringify(result.persona) }] : []);
      if (options.lore) await append('lore', {}, (result) => result.entries.map(({ content }) => ({ role: 'system', content })));
      if (!revision) fail('PLUGIN_HISTORY_INVALID');
      for (const [key, capability] of [['last', 'history.read'], ['card', 'context.card.read'], ['persona', 'context.persona.read'], ['lore', 'context.lore.read']]) {
        if (options[key] && !authorizeRuntime(id, token).includes(capability)) fail('PLUGIN_HISTORY_DENIED');
      }
      const result = { revision, contextRevision: createHash('sha256').update(JSON.stringify(messages)).digest('hex'), messages };
      if (Buffer.byteLength(JSON.stringify(result)) > PLUGIN_DATA_PAGE_MAX_BYTES) fail('PLUGIN_HISTORY_LIMIT');
      return result;
    }
    const capability = { page: 'history.read', messageEvents: 'events.chat.read', card: 'context.card.read', persona: 'context.persona.read', lore: 'context.lore.read', events: 'events.chat.read', claimEvent: 'events.chat.read' }[operation];
    if (!capability) fail('PLUGIN_HISTORY_INVALID');
    authorize(id, token, capability);
    if (operation === 'messageEvents') authorize(id, token, 'history.read');
    if (!request || Object.getPrototypeOf(request) !== Object.prototype) fail('PLUGIN_HISTORY_INVALID');
    if (operation === 'page') validatePluginHistoryPage(request);
    if (!target || Object.getPrototypeOf(target) !== Object.prototype || Object.keys(target).sort().join(',') !== 'cardId,chatFile'
      || typeof target.cardId !== 'string' || !target.cardId || typeof target.chatFile !== 'string' || !target.chatFile
      || target.chatFile !== path.basename(target.chatFile) || /[\\/]/.test(target.cardId + target.chatFile)) fail('PLUGIN_HISTORY_INVALID');
    const resolved = resolve(target.cardId, target.chatFile, false);
    return lock(resolved.filePath, async () => {
      authorize(id, token, capability);
      let parsed = read(resolved.filePath); if (!parsed) fail('PLUGIN_HISTORY_UNAVAILABLE');
      if (['page', 'messageEvents'].includes(operation) && parsed.messages.some((m) => !m.extra?.nexustavern?.messageId || !m.extra?.nexustavern?.pluginVariantIds)) {
        if (request.revision && request.revision !== pluginHistoryRevision(parsed.messages)) fail('PLUGIN_HISTORY_STALE');
        authorize(id, token, capability);
        parsed = await write(resolved.filePath, parsed.header, parsed.messages, { pluginIdentity: true });
        authorize(id, token, capability);
      }
      const revision = pluginHistoryRevision(parsed.messages);
      let result;
      if (operation === 'messageEvents') {
        authorize(id, token, 'history.read');
        if (Object.keys(request).some((key) => !['after', 'epoch'].includes(key))
          || request.after !== undefined && (!Number.isSafeInteger(request.after) || request.after < 0)
          || request.epoch !== undefined && (typeof request.epoch !== 'string' || !/^[a-f0-9-]{36}$/.test(request.epoch))) fail('PLUGIN_HISTORY_INVALID');
        const key = process.platform === 'win32' ? path.resolve(resolved.filePath).toLowerCase() : path.resolve(resolved.filePath);
        let cursor = request.after ?? 0; let page = events.read(key, cursor, request.epoch);
        if (request.after === undefined || page.gap) {
          cursor = 0; page = events.read(key, cursor);
          for (let index = 0; index < 16 && page.events.length; index += 1) {
            cursor = page.events.at(-1).sequence; page = events.read(key, cursor);
          }
          return { cursor, epoch: page.epoch, messages: [] };
        }
        const messages = new Map();
        for (const event of page.events) {
          for (const messageId of event.messageIds ?? []) {
            const message = parsed.messages.find((item) => item.extra?.nexustavern?.messageId === messageId);
            if (!message || message.is_system) continue;
            const meta = message.extra.nexustavern;
            messages.set(messageId, { id: messageId, role: message.is_user ? 'user' : 'assistant', text: String(message.mes ?? ''),
              variantId: meta.pluginVariantIds?.[message.swipe_id || 0] ?? null,
              revision: pluginHistoryRevision([message]), ...target, sourcePluginId: event.source?.pluginId ?? null });
          }
        }
        const output = { cursor: page.events.at(-1)?.sequence ?? cursor, epoch: page.epoch, messages: [...messages.values()] };
        if (Buffer.byteLength(JSON.stringify(output)) > PLUGIN_DATA_PAGE_MAX_BYTES) fail('PLUGIN_HISTORY_LIMIT');
        authorize(id, token, capability); authorize(id, token, 'history.read'); return output;
      }
      if (operation === 'claimEvent') {
        if (!claimOperation || Object.keys(request).sort().join(',') !== 'epoch,id' || typeof request.id !== 'string'
          || !/^[a-f0-9-]{36}$/.test(request.id)) fail('PLUGIN_HISTORY_INVALID');
        const key = process.platform === 'win32' ? path.resolve(resolved.filePath).toLowerCase() : path.resolve(resolved.filePath);
        let cursor = 0; let event;
        for (let page = 0; page < 16; page += 1) {
          const found = events.read(key, cursor, request.epoch);
          if (found.epoch !== request.epoch) fail('PLUGIN_HISTORY_STALE');
          event = found.events.find((item) => item.id === request.id);
          if (event || !found.events.length) break;
          cursor = found.events.at(-1).sequence;
        }
        if (!event || event.revision !== revision) fail('PLUGIN_HISTORY_STALE');
        if (event.source?.pluginId === id) return { claimed: false, status: 'own-result' };
        return claimOperation(id, token, `event:${event.id}`);
      }
      if (operation === 'page') {
        const options = validatePluginHistoryPage(request);
        if (options.revision && options.revision !== revision) fail('PLUGIN_HISTORY_STALE');
        const end = Math.min(options.before ?? parsed.messages.length, parsed.messages.length);
        const start = Math.max(0, end - options.limit);
        const messages = parsed.messages.slice(start, end).map((m, offset) => {
          const meta = m.extra.nexustavern;
          const index = Math.max(0, Math.min(Number(m.swipe_id) || 0, meta.pluginVariantIds.length - 1));
          return { id: meta.messageId, role: m.is_system ? 'system' : m.is_user ? 'user' : 'assistant', text: String(m.mes ?? ''),
            variantId: meta.pluginVariantIds[index], variantIds: [...meta.pluginVariantIds], revision: pluginHistoryRevision([m]), index: start + offset };
        });
        result = { revision, messages, before: start > 0 ? start : null, total: parsed.messages.length };
      } else if (operation === 'card') {
        if (Object.keys(request).length) fail('PLUGIN_HISTORY_INVALID');
        const card = resolved.card?.data ?? resolved.card;
        result = { revision, card: card ? Object.fromEntries(['name', 'description', 'personality', 'scenario', 'first_mes', 'mes_example']
          .map((key) => [key, String(card[key] ?? '')])) : null };
      } else if (operation === 'persona') {
        if (Object.keys(request).length) fail('PLUGIN_HISTORY_INVALID');
        const cfg = settings(); const state = resolveChatPersonaState(parsed, cfg);
        result = { revision, persona: state.chatPersonaAvatar ? { name: state.chatPersonaName,
          description: String(cfg?.power_user?.persona_descriptions?.[state.chatPersonaAvatar]?.description ?? '') } : null };
      } else if (operation === 'lore') {
        if (Object.keys(request).length) fail('PLUGIN_HISTORY_INVALID');
        const cfg = settings(); const state = resolveChatPersonaState(parsed, cfg);
        const persona = cfg?.power_user?.persona_descriptions?.[state.chatPersonaAvatar] ?? {};
        const card = resolved.card?.data ?? resolved.card;
        const scanned = scanLore({ card: { ...card, avatar: target.cardId }, settings: cfg,
          chatMetadata: parsed.header?.chat_metadata ?? {}, personaLorebook: persona.lorebook ?? '',
          messages: parsed.messages.map((message) => ({ isUser: Boolean(message.is_user), speakerName: String(message.name ?? ''), rawContent: String(message.mes ?? '') })),
          macroCtx: { charName: card?.name ?? '', userName: state.chatPersonaName ?? '',
            charDescription: card?.description ?? '', charScenario: card?.scenario ?? '', personaDescription: persona.description ?? '' },
          includeContent: true });
        result = { revision, entries: scanned.activatedEntries, tokens: scanned.totalTokens };
      } else {
        if (Object.keys(request).some((key) => !['after', 'epoch'].includes(key)) || !Number.isSafeInteger(request.after) || request.after < 0
          || request.epoch !== undefined && (typeof request.epoch !== 'string' || !/^[a-f0-9-]{36}$/.test(request.epoch))) fail('PLUGIN_HISTORY_INVALID');
        const key = process.platform === 'win32' ? path.resolve(resolved.filePath).toLowerCase() : path.resolve(resolved.filePath);
        result = { revision, ...events.read(key, request.after, request.epoch) };
      }
      if (Buffer.byteLength(JSON.stringify(result)) > PLUGIN_DATA_PAGE_MAX_BYTES) fail('PLUGIN_HISTORY_LIMIT');
      authorize(id, token, capability); return result;
    });
  } });
}