import { PluginRpcError } from '../../core/plugins/rpcErrors.js';
import { createPluginRpcBroker } from '../../core/plugins/rpcBroker.js';
import { getPluginRelaySource } from './sandboxBootstrap.js';
import { PLUGIN_BUNDLE_MAX_BYTES } from '../../core/plugins/resourceLimits.js';

export const PLUGIN_SANDBOX_MAX_SOURCE_BYTES = PLUGIN_BUNDLE_MAX_BYTES;
export const PLUGIN_SANDBOX_PERMISSIONS = "camera 'none'; microphone 'none'; geolocation 'none'; payment 'none'; usb 'none'; serial 'none'; bluetooth 'none'; clipboard-read 'none'; clipboard-write 'none'; display-capture 'none'; fullscreen 'none'; publickey-credentials-get 'none'; screen-wake-lock 'none'; web-share 'none'";

export function validatePluginSandboxSource(source) {
  if (typeof source !== 'string' || !source.trim() || source.length > PLUGIN_SANDBOX_MAX_SOURCE_BYTES
    || new TextEncoder().encode(source).length > PLUGIN_SANDBOX_MAX_SOURCE_BYTES) {
    throw new PluginRpcError('PLUGIN_SANDBOX_SOURCE_INVALID');
  }
  return source;
}

/** Opaque relay + dedicated worker. Host creates all transport authority; no window-message data RPC or origin-null API. */
export async function createPluginSandbox({ context, source, onFault = () => {}, startupTimeoutMs = 2000,
  heartbeatTimeoutMs = 2000, brokerOptions } = {}) {
  validatePluginSandboxSource(source);
  if (!context?.signal || typeof onFault !== 'function') throw new TypeError('Invalid plugin sandbox adapters.');
  for (const limit of [startupTimeoutMs, heartbeatTimeoutMs]) {
    if (!Number.isSafeInteger(limit) || limit < 500 || limit > 10_000) throw new TypeError('Invalid plugin sandbox limits.');
  }
  if (!globalThis.crypto?.subtle || typeof MessageChannel !== 'function' || typeof Worker !== 'function') {
    throw new PluginRpcError('PLUGIN_SANDBOX_UNAVAILABLE');
  }
  // HTML parsing normalizes CRLF before checking script hashes; hash the exact parsed bytes.
  const script = getPluginRelaySource().replace(/\r\n?/g, '\n').replace(/<\/script/gi, '<\\/script');
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(script)));
  const hash = btoa(String.fromCharCode(...digest));
  const channel = Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, '0')).join('');
  const policy = `default-src 'none'; script-src 'sha256-${hash}' blob:; worker-src blob:; connect-src 'none'; img-src 'none'; style-src 'none'; font-src 'none'; media-src 'none'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'`;
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.setAttribute('allow', PLUGIN_SANDBOX_PERMISSIONS);
  frame.referrerPolicy = 'no-referrer'; frame.hidden = true; frame.title = 'Isolated plugin worker';
  // No untrusted markup in srcdoc. The hash authorizes only this fixed trusted relay.
  frame.srcdoc = `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${policy}"></head><body><script>${script}</script></body></html>`;
  const control = new MessageChannel();
  const rpc = new MessageChannel();
  let broker;
  let closed = false;
  let initialized = false;
  let active = false;
  let lastHeartbeat = Date.now();
  let watchdog;
  let startup;
  let resolveReady;
  let rejectReady;
  const ready = new Promise((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });
  ready.catch(() => {});
  const close = () => {
    if (closed) return;
    closed = true; clearInterval(watchdog); clearTimeout(startup);
    context.signal.removeEventListener('abort', close);
    frame.removeEventListener('load', loaded);
    broker?.close();
    try { control.port1.postMessage('stop'); } catch { /* Removal remains authoritative. */ }
    control.port1.close(); control.port2.close(); rpc.port1.close(); rpc.port2.close();
    frame.remove();
    rejectReady(new PluginRpcError('PLUGIN_RPC_CLOSED'));
  };
  const fault = (error) => {
    if (closed) return;
    rejectReady(error); close();
    try { onFault(error); } catch { /* No untrusted diagnostic payload. */ }
  };
  function loaded() {
    if (closed) return;
    if (initialized) { fault(new PluginRpcError('PLUGIN_SANDBOX_FAILED')); return; }
    initialized = true;
    try { frame.contentWindow.postMessage('nexustavern-plugin-init-v1', '*', [control.port2]); }
    catch { fault(new PluginRpcError('PLUGIN_SANDBOX_UNAVAILABLE')); }
  }
  control.port1.addEventListener('message', (event) => {
    if (closed) return;
    if (event.data === 'ready' && !broker) {
      try {
        broker = createPluginRpcBroker({ ...brokerOptions, port: rpc.port1, channel, context, onFault: fault });
        control.port1.postMessage({ source, channel }, [rpc.port2]);
      } catch { fault(new PluginRpcError('PLUGIN_SANDBOX_UNAVAILABLE')); }
    } else if (event.data === 'active' && broker && !active) {
      active = true; clearTimeout(startup); lastHeartbeat = Date.now(); resolveReady();
    } else if (event.data === 'heartbeat' && broker) lastHeartbeat = Date.now();
    else fault(new PluginRpcError('PLUGIN_SANDBOX_FAILED'));
  });
  control.port1.addEventListener('messageerror', () => fault(new PluginRpcError('PLUGIN_SANDBOX_FAILED')));
  control.port1.start();
  frame.addEventListener('load', loaded);
  // Register before attaching the document: construction/append failure must not strand host resources.
  try { context.onDispose(close); } catch (error) { close(); throw error; }
  context.signal.addEventListener('abort', close, { once: true });
  if (context.signal.aborted) close();
  if (!closed) {
    startup = setTimeout(() => fault(new PluginRpcError('PLUGIN_SANDBOX_TIMEOUT')), startupTimeoutMs);
    watchdog = setInterval(() => {
      if (active && Date.now() - lastHeartbeat > heartbeatTimeoutMs) fault(new PluginRpcError('PLUGIN_SANDBOX_TIMEOUT'));
    }, 250);
    try { document.body.append(frame); } catch { fault(new PluginRpcError('PLUGIN_SANDBOX_UNAVAILABLE')); }
  }
  return Object.freeze({ ready, close, get closed() { return closed; } });
}
