import { PluginAccessError } from './errors.js';

const operation = 'context.chat.read';
const invalid = () => { throw new PluginAccessError('PLUGIN_CONTEXT_INVALID', operation); };

/**
 * Host-only projection, not a chat store. getState reads the existing owner's current
 * selectedCardId, session identity object, windowRevision, cardRevision and two status booleans.
 * The retained signature is only an admission guard; no messages, controllers or status are cached.
 */
export function createSelectedChatAdapter({ getState, stopGeneration } = {}) {
  if (typeof getState !== 'function' || stopGeneration !== undefined && typeof stopGeneration !== 'function') {
    throw new TypeError('Invalid selected chat owner adapter.');
  }
  let previous;
  let revision = 0;

  const current = () => {
    let state;
    try { state = getState(); } catch { invalid(); }
    if (!state || typeof state.selectedCardId !== 'string' || !state.session
      || typeof state.session !== 'object' || Array.isArray(state.session)
      || ![state.windowRevision, state.cardRevision].every((value) => Number.isSafeInteger(value) && value >= 0)
      || typeof state.loading !== 'boolean' || typeof state.isGenerating !== 'boolean') invalid();
    const { cardId, chatFile } = state.session;
    if (![cardId, chatFile].every((value) => value === null || typeof value === 'string')) invalid();
    const signature = [state.selectedCardId, state.session, cardId, chatFile, state.windowRevision, state.cardRevision];
    if (previous && signature.some((value, index) => value !== previous[index])) {
      if (revision === Number.MAX_SAFE_INTEGER) invalid();
      revision += 1;
    }
    previous = signature;
    const selected = Boolean(cardId && chatFile && state.selectedCardId === cardId);
    return { selection: { revision, cardId: selected ? cardId : null, chatFile: selected ? chatFile : null },
      loading: state.loading, isGenerating: state.isGenerating };
  };

  return Object.freeze({
    getSelection() { return current().selection; },
    readStatus({ selection, signal } = {}) {
      if (!selection || !signal || typeof signal.aborted !== 'boolean') invalid();
      if (signal.aborted) throw new PluginAccessError('PLUGIN_CONTEXT_CANCELLED', operation);
      const state = current();
      if (state.selection.cardId === null || selection.revision !== state.selection.revision
        || selection.cardId !== state.selection.cardId || selection.chatFile !== state.selection.chatFile) {
        throw new PluginAccessError('PLUGIN_CONTEXT_STALE', operation);
      }
      return { loading: state.loading, isGenerating: state.isGenerating };
    },
    ...(stopGeneration ? { stopGeneration({ selection, signal, assertCurrent, origin } = {}) {
      const command = 'commands.chat.generation.stop';
      if (!selection || !signal || typeof assertCurrent !== 'function') {
        throw new PluginAccessError('PLUGIN_COMMAND_FAILED', command);
      }
      assertCurrent();
      if (signal.aborted) throw new PluginAccessError('PLUGIN_COMMAND_CANCELLED', command);
      const state = current();
      if (selection.revision !== state.selection.revision || selection.cardId !== state.selection.cardId
        || selection.chatFile !== state.selection.chatFile) throw new PluginAccessError('PLUGIN_CONTEXT_STALE', command);
      if (state.selection.cardId === null || state.loading) {
        throw new PluginAccessError('PLUGIN_COMMAND_TARGET_UNAVAILABLE', command);
      }
      assertCurrent();
      return stopGeneration({ selection, signal, assertCurrent, origin });
    } } : {}),
  });
}
