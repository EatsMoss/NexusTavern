import { createPluginRpcBroker } from '../../core/plugins/rpcBroker.js';
import { createPluginRpcClient } from '../../core/plugins/rpcClient.js';
import { parsePluginRpcMessage } from '../../core/plugins/rpcProtocol.js';
import { PluginRpcError } from '../../core/plugins/rpcErrors.js';
import { PluginExtensionError } from '../../core/plugins/extensionErrors.js';
import { PLUGIN_SANDBOX_PERMISSIONS } from './sandbox.js';
import { validatePluginDocumentAssets } from '../../core/plugins/documentContracts.js';
export { validatePluginDocumentAssets } from '../../core/plugins/documentContracts.js';

function documentBootstrap(createClient, parseMessage, loadModule) {
  globalThis.addEventListener('message', async function initialize(event) {
    if (event.source !== parent || event.data?.type !== 'nexustavern-document-v1' || event.ports.length !== 2) return;
    globalThis.removeEventListener('message', initialize);
    const [rpc, control] = event.ports;
    const client = createClient({ port: rpc, channel: event.data.channel, parseMessage });
    const style = document.createElement('style'); style.textContent = event.data.css; document.head.append(style);
    const controller = new AbortController();
    const disposers = [];
    const timer = setInterval(() => control.postMessage('heartbeat'), 500);
    let resizeTimer; let observer;
    if (['chat.composer.bar', 'chat.header.hud', 'message.island'].includes(event.data.surface)) {
      observer = new ResizeObserver(() => {
        if (resizeTimer) return;
        resizeTimer = setTimeout(() => {
          resizeTimer = undefined;
          control.postMessage(`height:${Math.max(32, Math.min(240, document.getElementById('plugin-root').scrollHeight + 16))}`);
        }, 150);
      });
      observer.observe(document.getElementById('plugin-root'));
    }
    control.addEventListener('message', (message) => {
      if (message.data !== 'stop') return;
      controller.abort(); clearInterval(timer); clearTimeout(resizeTimer); observer?.disconnect(); client.close();
      for (const dispose of disposers.reverse()) { try { Promise.resolve(dispose()).catch(() => {}); } catch { /* Best effort only. */ } }
    });
    control.start();
    globalThis.addEventListener('error', (err) => { console.error('[Bookbound Plugin Document]', err?.error ?? err); control.postMessage('failed'); });
    const url = URL.createObjectURL(new Blob([event.data.source], { type: 'text/javascript' }));
    try {
      const module = await loadModule(url);
      if (typeof module.activate !== 'function') throw new Error('Plugin entry must export activate(api, element).');
      if (event.data.surface === 'chat.modal') disposers.push(await client.api.ui.subscribeModal(() => {}));
      const api = Object.freeze({ ...client.api, ui: Object.freeze({ ...client.api.ui, surface: event.data.surface,
        get modalId() { return client.api.ui.modalId; },
        ...(event.data.message ? { message: Object.freeze(event.data.message) } : {}) }), signal: controller.signal,
        onDispose(callback) {
          if (typeof callback !== 'function' || disposers.length >= 128 || controller.signal.aborted) throw new Error('PLUGIN_DISPOSER_INVALID');
          disposers.push(callback);
        } });
      await module.activate(api, document.getElementById('plugin-root'));
      control.postMessage('active');
    } catch (error) { console.error('[Bookbound Plugin Document]', error); control.postMessage('failed'); }
    finally { URL.revokeObjectURL(url); }
  });
}

/** Explicit document-risk opt-in. Not worker-grade network isolation: self-navigation and main-thread runaway remain risks. */
export async function createPluginDocumentSandbox({ context, source, css = '', container,
  acceptDocumentRisks = false, onFault = () => {}, startupTimeoutMs = 3000 } = {}) {
  if (acceptDocumentRisks !== true) throw new PluginExtensionError('PLUGIN_DOCUMENT_OPT_IN_REQUIRED');
  validatePluginDocumentAssets(source, css);
  if (!context?.signal || !container || typeof container.append !== 'function' || typeof onFault !== 'function'
    || !Number.isSafeInteger(startupTimeoutMs) || startupTimeoutMs < 500 || startupTimeoutMs > 10_000) throw new TypeError('Invalid document sandbox adapters.');
  if (!globalThis.crypto?.subtle || typeof MessageChannel !== 'function') throw new PluginRpcError('PLUGIN_SANDBOX_UNAVAILABLE');
  const script = `(${documentBootstrap.toString()})(${createPluginRpcClient.toString()},${parsePluginRpcMessage.toString()},url=>import(url));`
    .replace(/\r\n?/g, '\n').replace(/<\/script/gi, '<\\/script');
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(script)));
  const hash = btoa(String.fromCharCode(...digest));
  const channel = Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, '0')).join('');
  const policy = `default-src 'none'; script-src 'sha256-${hash}' blob:; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; worker-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'`;
  const frame = document.createElement('iframe');
  const compact = ['chat.composer.bar', 'chat.header.hud', 'message.island'].includes(context.surface);
  const overlay = context.surface === 'chat.overlay';
  frame.title = overlay ? 'Plugin chat overlay' : context.surface === 'message.island' ? 'Plugin message island' : 'Plugin panel'; frame.setAttribute('sandbox', 'allow-scripts');
  frame.setAttribute('allow', PLUGIN_SANDBOX_PERMISSIONS); frame.referrerPolicy = 'no-referrer';
  frame.style.cssText = overlay ? 'display:block;width:100%;height:100%;border:0;background:transparent;'
    : compact ? 'display:block;width:100%;height:64px;min-height:32px;max-height:240px;border:0;'
    : 'display:block;width:100%;height:100%;min-height:360px;border:0;';
  frame.srcdoc = `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="referrer" content="no-referrer"><meta name="viewport" content="width=device-width,initial-scale=1">${overlay ? '<style>html,body{margin:0;width:100%;height:100%;background:transparent}#plugin-root{width:100%;height:100%}</style>' : ''}</head><body><div id="plugin-root"></div><script>${script}</script></body></html>`;
  const rpc = new MessageChannel(); const control = new MessageChannel();
  let closed = false; let initialized = false; let active = false; let broker; let timer; let watchdog;
  let resolveReady; let rejectReady; let heartbeat = Date.now();
  let windowStart = Date.now(); let messages = 0;
  const ready = new Promise((resolve, reject) => { resolveReady = resolve; rejectReady = reject; }); ready.catch(() => {});
  const close = () => {
    if (closed) return;
    closed = true; clearTimeout(timer); clearInterval(watchdog);
    context.signal.removeEventListener('abort', close); frame.removeEventListener('load', loaded);
    try { control.port1.postMessage('stop'); } catch { /* Removal is authoritative. */ }
    broker?.close(); rpc.port1.close(); rpc.port2.close(); control.port1.close(); control.port2.close();
    frame.remove(); rejectReady(new PluginRpcError('PLUGIN_RPC_CLOSED'));
  };
  const fault = () => { if (closed) return; close(); try { onFault(new PluginRpcError('PLUGIN_SANDBOX_FAILED')); } catch { /* Fixed diagnostics. */ } };
  function loaded() {
    if (closed) return;
    if (initialized) { fault(); return; }
    initialized = true;
    try {
      broker = createPluginRpcBroker({ port: rpc.port1, channel, context, allowExtensions: true, onFault: fault });
      frame.contentWindow.postMessage({ type: 'nexustavern-document-v1', source, css, channel, surface: context.surface ?? 'settings',
        ...(context.surface === 'message.island' ? { message: context.message } : {}) }, '*', [rpc.port2, control.port2]);
    } catch { fault(); }
  }
  control.port1.addEventListener('message', (event) => {
    if (closed) return;
    if (event.ports.length) { event.ports.forEach((port) => port.close()); fault(); return; }
    if (Date.now() - windowStart >= 1000) { windowStart = Date.now(); messages = 0; }
    if (++messages > 16) { fault(); return; }
    if (compact && typeof event.data === 'string' && /^height:\d{2,3}$/.test(event.data)) {
      const height = Number(event.data.slice(7));
      if (height < 32 || height > 240) { fault(); return; }
      frame.style.height = `${height}px`; return;
    }
    if (event.data === 'active' && !active) { active = true; clearTimeout(timer); resolveReady(); }
    else if (event.data !== 'heartbeat') { fault(); return; }
    heartbeat = Date.now();
  });
  control.port1.addEventListener('messageerror', fault); control.port1.start(); frame.addEventListener('load', loaded);
  try { context.onDispose(close); } catch (error) { close(); throw error; }
  context.signal.addEventListener('abort', close, { once: true });
  if (context.signal.aborted) close();
  else {
    timer = setTimeout(fault, startupTimeoutMs);
    watchdog = setInterval(() => { if (active && Date.now() - heartbeat > 5000) fault(); }, 500);
    try { container.append(frame); } catch { fault(); }
  }
  return Object.freeze({ ready, close, get closed() { return closed; } });
}
