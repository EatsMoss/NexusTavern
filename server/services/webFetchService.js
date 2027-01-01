import { FETCH_WEB_CONTENT_TOOL } from '../../src/core/tools/webFetch.js';
import { createWebFetchTransport } from './webFetchTransport.js';
import { extractWebFetchContent } from './webFetchExtractor.js';
import { WebFetchError } from './webFetchPolicy.js';

/** Server service only; tool authorization and generation budgets belong to the caller. */
export function createWebFetchService({ transport = createWebFetchTransport() } = {}) {
  if (typeof transport?.read !== 'function') throw new TypeError('Invalid web fetch transport');
  return Object.freeze({ async fetchContent(args, { signal } = {}) {
    try {
      if (signal?.aborted) throw new WebFetchError('cancelled');
      let validated;
      try { validated = FETCH_WEB_CONTENT_TOOL.validateArguments(args); }
      catch { throw new WebFetchError('url_denied'); }
      const page = await transport.read(validated.url, { signal });
      if (signal?.aborted) throw new WebFetchError('cancelled');
      return extractWebFetchContent(page);
    } catch (error) {
      const safe = signal?.aborted ? new WebFetchError('cancelled')
        : error instanceof WebFetchError ? error : new WebFetchError('unavailable');
      return { status: 'failed', code: safe.code, message: safe.message };
    }
  } });
}