import { createToolRegistry } from '../../src/core/tools/registry.js';
import { FETCH_WEB_CONTENT_TOOL, WEB_FETCH_LIMITS } from '../../src/core/tools/webFetch.js';
import { resolveWebSearchMode } from '../../src/core/tools/webMode.js';
import { createWebFetchService } from './webFetchService.js';
import { toolsStore } from './toolsStore.js';

/** One runtime per generation, including fallback attempts; no storage or unrelated grants. */
export function createWebFetchRuntime({ requestId, getMode, onEvent = () => {}, service = createWebFetchService() } = {}) {
  let calls = 0; let bytes = 0;
  const enabled = () => getMode() === 'custom';
  const available = () => enabled() && calls < 4 && bytes < WEB_FETCH_LIMITS.resultBytes;
  const authorize = () => { if (!enabled()) throw new Error('Web Fetch is disabled'); };
  const handlers = new Map([['fetch_web_content', async (args, { signal, callId }) => {
    authorize(); signal?.throwIfAborted();
    if (!available()) return { status: 'failed', code: 'web_budget', message: 'Web reading budget exhausted. Answer using the sources already read.' };
    calls += 1;
    const emit = (event) => { if (!signal?.aborted) onEvent({ type: 'web_fetch', requestId, callId, ...event }); };
    emit({ status: 'reading', url: args.url });
    let result;
    try { result = await service.fetchContent(args, { signal }); }
    catch (error) {
      if (signal?.aborted || error?.name === 'AbortError') throw error;
      result = { status: 'failed', code: 'unavailable', message: 'Unable to read this page.' };
    }
    signal?.throwIfAborted();
    const remaining = WEB_FETCH_LIMITS.resultBytes - bytes;
    if (result.status === 'success') {
      while (Buffer.byteLength(JSON.stringify(result)) > remaining && (result.links.length || result.text.length)) {
        result.truncated = true;
        if (result.links.length) result.links.pop(); else result.text = result.text.slice(0, Math.floor(result.text.length * 0.8));
      }
    }
    if (Buffer.byteLength(JSON.stringify(result)) > remaining || result.status === 'success' && !result.text) {
      bytes = WEB_FETCH_LIMITS.resultBytes;
      result = { status: 'failed', code: 'web_budget', message: 'Web context budget exhausted. Answer using the sources already read.' };
    } else bytes += Buffer.byteLength(JSON.stringify(result));
    if (result.status === 'success' && bytes >= WEB_FETCH_LIMITS.resultBytes - 512) bytes = WEB_FETCH_LIMITS.resultBytes;
    emit({ status: result.status, url: result.url || args.url, title: result.title || '',
      truncated: result.truncated === true, code: result.code, message: result.message });
    return result;
  }]]);
  return { registry: createToolRegistry([FETCH_WEB_CONTENT_TOOL]), handlers, authorize, available };
}

export async function attachWebFetchRuntime(runtime, { requestId, compiled, onEvent, service, tools = toolsStore } = {}) {
  const toolsEnabled = (await tools.read()).enabled === true;
  const web = createWebFetchRuntime({ requestId,
    getMode: () => toolsEnabled ? resolveWebSearchMode(compiled.samplers) : 'off', onEvent, service });
  const existing = runtime.registry;
  const definitions = [...existing.list(), ...(web.available() ? web.registry.list() : [])];
  runtime.registry = createToolRegistry(definitions.map((definition) => ({ ...definition,
    validateArguments: (args) => (definition.name === 'fetch_web_content' ? web.registry : existing)
      .validateCall({ id: 'validation', name: definition.name, arguments: args }).arguments })));
  const authorize = runtime.authorize;
  runtime.authorize = async (name) => {
    if (name !== 'fetch_web_content') return authorize?.(name);
    if ((await tools.read()).enabled !== true) throw new Error('Web Fetch is disabled while Tools are off');
    web.authorize();
  };
  if (web.available()) runtime.handlers.set('fetch_web_content', async (args, context) => {
    await runtime.authorize('fetch_web_content');
    return web.handlers.get('fetch_web_content')(args, context);
  });
  runtime.getDefinitions = () => runtime.registry.list().filter((definition) => definition.name !== 'fetch_web_content' || web.available());
  return web;
}