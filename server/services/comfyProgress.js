import { normalizeComfyAddress } from '../../src/core/comfyui/workflow.js';

/** Optional node progress. HTTP polling remains authoritative for completion. */
export async function observeComfyProgress({ address, clientId, signal, getPromptId, onProgress,
  WebSocketImpl = globalThis.WebSocket, connectTimeoutMs = 1500 }) {
  if (!WebSocketImpl || signal?.aborted) return () => {};
  const url = new URL(`${normalizeComfyAddress(address)}/ws`);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.searchParams.set('clientId', clientId);
  let socket;
  try { socket = new WebSocketImpl(url); } catch { return () => {}; }
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    signal?.removeEventListener('abort', close);
    try { socket.close(); } catch { /* A failed connection has no GPU side effects. */ }
  };
  socket.addEventListener('message', (event) => {
    if (closed || typeof event.data !== 'string' || event.data.length > 65536) return;
    let message;
    try { message = JSON.parse(event.data); } catch { return; }
    const data = message?.data;
    if (!getPromptId() || data?.prompt_id !== getPromptId()) return;
    if (message.type === 'executing') { onProgress(null); return; }
    if (message.type !== 'progress' || typeof data.value !== 'number' || typeof data.max !== 'number'
      || !Number.isFinite(data.value) || !Number.isFinite(data.max) || data.max <= 0
      || data.value < 0 || data.value > data.max) return;
    onProgress(data.value / data.max * 100);
  });
  socket.addEventListener('close', () => { if (!closed) onProgress(null); });
  socket.addEventListener('error', () => { onProgress(null); close(); });
  signal?.addEventListener('abort', close, { once: true });
  await new Promise((resolve) => {
    const timer = setTimeout(() => { close(); resolve(); }, connectTimeoutMs);
    const finish = () => { clearTimeout(timer); signal?.removeEventListener('abort', finish); resolve(); };
    socket.addEventListener('open', finish, { once: true });
    socket.addEventListener('close', finish, { once: true });
    socket.addEventListener('error', finish, { once: true });
    signal?.addEventListener('abort', finish, { once: true });
  });
  return close;
}