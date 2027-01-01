import { createToolCallCollector } from '../../src/core/tools/stream.js';
import { openUpstreamStreamWithFailover, readUpstreamSseBody } from './llmProviderAdapters.js';

export function createToolTurnTransport({ target, customHeaders,
  openStream = openUpstreamStreamWithFailover, emitReasoning = () => {},
  pushText = () => {}, onModelDetected = null, wait = null } = {}) {
  return async function requestTurn({ protocol, payload, signal }) {
    if (protocol !== target.protocol) throw new Error('Tool transport protocol mismatch');
    signal?.throwIfAborted();
    const collector = createToolCallCollector(protocol);
    wait?.resume();
    let opened;
    try {
      opened = await openStream(target, payload, signal, customHeaders, { serverManagedTimeout: Boolean(wait) });
      const metadata = await readUpstreamSseBody({ res: opened.res, protocol, signal,
        emitReasoning, inlineSplitter: { push: pushText }, onModelDetected,
        onProgress: (kind) => wait?.progress(kind),
        breakpointsInjected: payload._cacheBreakpointsCount || 0,
        onPayload: (event) => collector.push(event) });
      signal?.throwIfAborted();
      return { ...collector.finish(), ...metadata };
    } finally {
      wait?.pause();
      if (signal && opened?.onExternalAbort) signal.removeEventListener('abort', opened.onExternalAbort);
    }
  };
}