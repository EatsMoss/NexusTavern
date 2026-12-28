import { PluginAccessError } from './errors.js';
import { assertPluginSelection, pluginDataProperty, projectPluginSelection } from './selection.js';

const operation = 'commands.chat.generation.stop';
const invalid = () => { throw new PluginAccessError('PLUGIN_COMMAND_REQUEST_INVALID', operation); };

function exactRecord(record, keys) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) invalid();
  const actual = Reflect.ownKeys(record);
  if (actual.length !== keys.length || actual.some((key) => !keys.includes(key))) invalid();
  return keys.map((key) => pluginDataProperty(record, key, operation, 'PLUGIN_COMMAND_REQUEST_INVALID'));
}

function requestSelection(raw) {
  try {
    const [target, revision] = exactRecord(raw, ['target', 'selectionRevision']);
    const [cardId, chatFile] = exactRecord(target, ['cardId', 'chatFile']);
    const selection = projectPluginSelection({ revision, cardId, chatFile }, operation);
    if (cardId === null) invalid();
    return selection;
  } catch { invalid(); }
}

/** Single named trusted command. Owner dispatch MUST be synchronous; no deferred unchecked mutation. */
export function createPluginCommandHost({ access, getSelection, stopGeneration } = {}) {
  if (!access || typeof access.bind !== 'function' || typeof getSelection !== 'function'
    || stopGeneration !== undefined && typeof stopGeneration !== 'function') {
    throw new TypeError('Invalid plugin command owner adapters.');
  }
  const selection = () => {
    try { return projectPluginSelection(getSelection(), operation); }
    catch { throw new PluginAccessError('PLUGIN_CONTEXT_INVALID', operation); }
  };
  return Object.freeze({ bind(context) {
    const binding = access.bind(context);
    const origin = Object.freeze({ type: 'plugin', pluginId: context.pluginId, instanceId: context.instanceId });
    return Object.freeze({
      /**
       * @param {import('./authorContracts.js').PluginStopGenerationRequest} request
       * @returns {Promise<import('./authorContracts.js').PluginStopGenerationResult>} Stop admission, not persistence.
       */
      async stopSelectedChatGeneration(...args) {
        if (args.length !== 1) invalid();
        const expected = requestSelection(args[0]);
        const lease = binding.createCommandLease();
        try {
          lease.assertCurrent();
          assertPluginSelection(expected, selection(), operation);
          await Promise.resolve();
          lease.assertCurrent();
          assertPluginSelection(expected, selection(), operation);
          lease.assertCurrent();
          if (!stopGeneration) throw new PluginAccessError('PLUGIN_COMMAND_UNAVAILABLE', operation);
          let stopRequested;
          try {
            stopRequested = stopGeneration({ selection: Object.freeze({ ...expected }), signal: lease.signal,
              assertCurrent: lease.assertCurrent, origin });
          } catch (error) {
            // Only host contract errors survive; arbitrary owner exceptions never cross the boundary.
            if (error instanceof PluginAccessError) throw new PluginAccessError(error.code, operation);
            throw new PluginAccessError('PLUGIN_COMMAND_FAILED', operation);
          }
          if (typeof stopRequested !== 'boolean') {
            // Observe a faulty trusted adapter's late rejection without accepting async dispatch.
            Promise.resolve(stopRequested).catch(() => {});
            throw new PluginAccessError('PLUGIN_COMMAND_FAILED', operation);
          }
          lease.assertCurrent();
          assertPluginSelection(expected, selection(), operation);
          lease.assertCurrent();
          return { command: 'chat.generation.stop', target: { cardId: expected.cardId, chatFile: expected.chatFile },
            selectionRevision: expected.revision, origin: { ...origin }, stopRequested };
        } finally { lease.close(); }
      },
    });
  } });
}
