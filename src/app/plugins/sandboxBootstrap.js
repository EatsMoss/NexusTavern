import { createPluginRpcClient } from '../../core/plugins/rpcClient.js';
import { parsePluginRpcMessage } from '../../core/plugins/rpcProtocol.js';

/** Trusted worker bootstrap only. The untrusted module is imported in the worker, never in the relay document. */
function workerBootstrap(createClient, parseMessage, loadModule) {
  const sendControl = globalThis.postMessage.bind(globalThis);
  const timer = globalThis.setInterval.bind(globalThis);
  globalThis.addEventListener('message', async function initialize(event) {
    globalThis.removeEventListener('message', initialize);
    const { source, channel } = event.data;
    const port = event.ports[0];
    const client = createClient({ port, channel, parseMessage });
    const controller = new AbortController();
    const disposers = [];
    const runDispose = () => {
      if (controller.signal.aborted) return;
      controller.abort();
      client.close();
      for (const dispose of disposers.reverse()) {
        try { Promise.resolve(dispose()).catch(() => {}); } catch { /* Best effort only. */ }
      }
    };
    globalThis.addEventListener('message', (msg) => { if (msg.data === 'stop') runDispose(); });
    timer(() => sendControl('heartbeat'), 250);
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    try {
      const module = await loadModule(url);
      if (typeof module.activate !== 'function') throw new Error('PLUGIN_ADAPTER_INVALID');
      const api = Object.freeze({
        ...client.api,
        signal: controller.signal,
        onDispose(callback) {
          if (typeof callback !== 'function' || disposers.length >= 128 || controller.signal.aborted) {
            throw new Error('PLUGIN_DISPOSER_INVALID');
          }
          disposers.push(callback);
        },
      });
      // Forced removal cannot guarantee untrusted cleanup; only the host owns session termination.
      await module.activate(api);
      sendControl('active');
    } catch (error) {
      console.error('[Bookbound Plugin Worker]', error);
      sendControl('failed');
    }
    finally { URL.revokeObjectURL(url); }
  }, { once: true });
}

/** Only this trusted code executes in the iframe. It cannot be supplied or modified by the plugin. */
function relayBootstrap(workerSource) {
  let initialized = false;
  globalThis.addEventListener('message', function initialize(event) {
    if (initialized || event.source !== parent || event.data !== 'nexustavern-plugin-init-v1' || event.ports.length !== 1) return;
    initialized = true;
    globalThis.removeEventListener('message', initialize);
    const control = event.ports[0];
    let sourceReceived = false;
    let messages = 0;
    let windowStart = Date.now();
    const url = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }));
    let worker;
    const fail = () => { worker?.terminate(); control.postMessage('failed'); URL.revokeObjectURL(url); };
    try {
      worker = new Worker(url);
      worker.addEventListener('error', (error) => { error.preventDefault(); fail(); });
      worker.addEventListener('messageerror', fail);
      worker.addEventListener('message', (message) => {
        if (message.ports.length) { message.ports.forEach((port) => port.close()); fail(); return; }
        if (Date.now() - windowStart >= 1000) { windowStart = Date.now(); messages = 0; }
        if (++messages > 16) { fail(); return; }
        if (['active', 'heartbeat', 'failed'].includes(message.data)) control.postMessage(message.data);
        else fail();
      });
      control.addEventListener('message', (message) => {
        if (message.data === 'stop') { worker.terminate(); URL.revokeObjectURL(url); control.close(); return; }
        if (sourceReceived || !message.data || typeof message.data.source !== 'string' || message.ports.length !== 1) { fail(); return; }
        sourceReceived = true;
        worker.postMessage(message.data, message.ports);
      });
      control.start();
      control.postMessage('ready');
    } catch { fail(); }
  });
}

export function getPluginRelaySource() {
  // Dynamic import exists only in this worker source string, never in the host's executable import graph.
  const worker = `(${workerBootstrap.toString()})(${createPluginRpcClient.toString()}, ${parsePluginRpcMessage.toString()}, (url) => import(url));`;
  return `(${relayBootstrap.toString()})(${JSON.stringify(worker)});`;
}
