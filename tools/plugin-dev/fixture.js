import { createSelectedChatAdapter } from '../../src/core/plugins/chatAdapter.js';
import { createSelectedChatNotifications } from '../../src/core/plugins/chatNotifications.js';
import { createPluginHost } from '../../src/core/plugins/host.js';

function selectionInput(raw) {
  const invalid = () => { throw new TypeError('Supply a complete synthetic selected chat identity and status.'); };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.getPrototypeOf(raw) !== Object.prototype) invalid();
  const keys = ['cardId', 'chatFile', 'loading', 'isGenerating'];
  if (Reflect.ownKeys(raw).length !== keys.length) invalid();
  const result = {};
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(raw, key);
    if (!descriptor?.enumerable || !Object.hasOwn(descriptor, 'value')) invalid();
    result[key] = descriptor.value;
  }
  const identity = (value) => typeof value === 'string' && value.length > 0 && value.length <= 512
    && value === value.trim() && !/[\x00-\x1f\x7f]/.test(value);
  if (!(result.cardId === null && result.chatFile === null) && !(identity(result.cardId) && identity(result.chatFile))) invalid();
  if (typeof result.loading !== 'boolean' || typeof result.isGenerating !== 'boolean') invalid();
  return result;
}

/**
 * @typedef {Object} SyntheticSelectedChat
 * @property {string|null} cardId Both identity fields are strings or both null.
 * @property {string|null} chatFile Synthetic committed identity, never a machine path.
 * @property {boolean} loading Synthetic owner status, not a real workspace load.
 * @property {boolean} isGenerating Synthetic owner status, not a provider operation.
 */

/**
 * Synthetic owner for trusted development only. No loader, app workspace, network, persistence or automatic consent.
 * Host/options follow existing core validation. The returned host/commit authority must never reach a plugin.
 * @param {Pick<NonNullable<Parameters<typeof createPluginHost>[0]>, 'timeoutMs'|'registryOptions'|'accessOptions'>} [options] Existing host limits only; chatContext is synthetic.
 */
export function createPluginDevFixture({ timeoutMs, registryOptions, accessOptions } = {}) {
  const state = { selectedCardId: 'Fixture.json', session: { cardId: 'Fixture.json', chatFile: 'first.jsonl' },
    windowRevision: 0, cardRevision: 0, loading: false, isGenerating: false };
  const adapter = createSelectedChatAdapter({ getState: () => state });
  const notifications = createSelectedChatNotifications();
  const subscriptions = new Set();
  let selectionReads = 0;
  let statusReads = 0;
  let closed = false;
  let shutdownPromise;
  const requireOpen = () => {
    if (closed || host.closed) throw new TypeError('The synthetic plugin fixture is closed.');
  };
  const host = createPluginHost({ timeoutMs, registryOptions, accessOptions, chatContext: Object.freeze({
    getSelection() { requireOpen(); selectionReads += 1; return adapter.getSelection(); },
    readStatus(value) { requireOpen(); statusReads += 1; return adapter.readStatus(value); },
    subscribe(listener, onClose) {
      requireOpen();
      const record = {};
      const unsubscribe = notifications.subscribe(listener, () => { subscriptions.delete(record); onClose(); });
      subscriptions.add(record);
      return () => { subscriptions.delete(record); unsubscribe(); };
    },
  }) });
  // Seed the owner's epoch, not a plugin read or an initial subscription notification.
  notifications.publish({ revision: adapter.getSelection().revision, loading: state.loading, isGenerating: state.isGenerating });
  return Object.freeze({
    host,
    /** @param {SyntheticSelectedChat} raw Complete detached fixture data; never an application mutation target. */
    commit(raw) {
      requireOpen();
      const next = selectionInput(raw);
      if (state.session.cardId !== next.cardId || state.session.chatFile !== next.chatFile) {
        state.session = { cardId: next.cardId, chatFile: next.chatFile };
        state.selectedCardId = next.cardId ?? '';
      }
      state.loading = next.loading; state.isGenerating = next.isGenerating;
      notifications.publish({ revision: adapter.getSelection().revision, loading: state.loading, isGenerating: state.isGenerating });
    },
    /** Detached host-only synthetic inspection; counters are not lifecycle credentials or total in-flight work. */
    snapshot() {
      return { selection: adapter.getSelection(), status: { loading: state.loading, isGenerating: state.isGenerating },
        resources: { selectionReads, statusReads, subscriptions: subscriptions.size }, closed: closed || host.closed };
    },
    shutdown() {
      if (shutdownPromise) return shutdownPromise;
      closed = true;
      // Publish before synchronous abort/disposer code can re-enter shutdown.
      shutdownPromise = Promise.resolve().then(() => host.shutdown());
      host.shutdown();
      notifications.close();
      return shutdownPromise;
    },
  });
}
