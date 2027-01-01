import { contributionError } from '@core/plugins/contributionContracts.js';

/** Narrow presentation adapter; never supplies registration/grant authority to the chat. */
export function createPluginDisplayTransform(contributions, chatContext, assertOwner) {
  const revision = contributions.revision;
  return async (stage, text, context, request = {}) => {
    if (stage !== 'display') throw contributionError('PLUGIN_CONTRIBUTION_INVALID');
    const selection = chatContext.getSelection();
    const assertCurrent = () => {
      request.signal?.throwIfAborted(); request.assertCurrent?.(); assertOwner();
      const current = chatContext.getSelection();
      if (revision !== contributions.revision || selection.revision !== current.revision
        || selection.cardId !== current.cardId || selection.chatFile !== current.chatFile) {
        throw contributionError('PLUGIN_CONTRIBUTION_STALE');
      }
    };
    assertCurrent();
    if (!selection.cardId || !selection.chatFile) return { text, trace: [] };
    return contributions.transformText('display', text, { ...context,
      target: { cardId: selection.cardId, chatFile: selection.chatFile } }, { ...request, assertCurrent });
  };
}
