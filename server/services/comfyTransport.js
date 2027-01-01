import { normalizeComfyAddress } from '../../src/core/comfyui/workflow.js';

export async function readComfyBody(response, maxBytes) {
  if (!response.body) throw new Error('ComfyUI returned an empty response.');
  const reader = response.body.getReader();
  const parts = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > maxBytes) throw new Error('ComfyUI response exceeds the download limit.');
      parts.push(Buffer.from(value));
    }
  } finally { await reader.cancel(); }
  return Buffer.concat(parts);
}

export function createComfyTransport(address, { fetchImpl = fetch, requestTimeoutMs = 10000 } = {}) {
  const base = normalizeComfyAddress(address);
  if (!Number.isSafeInteger(requestTimeoutMs) || requestTimeoutMs < 1) throw new Error('Invalid ComfyUI request timeout.');
  async function request(route, { signal, body, maxBytes = 16 * 1024 * 1024, allowNotFound = false, raw = false } = {}) {
    const timeout = AbortSignal.timeout(requestTimeoutMs);
    const response = await fetchImpl(`${base}/${route}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      redirect: 'error',
    });
    if (allowNotFound && [404, 405].includes(response.status)) {
      await response.body?.cancel();
      return null;
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`ComfyUI request returned HTTP ${response.status}.`);
    }
    const buffer = await readComfyBody(response, maxBytes);
    if (raw) return buffer;
    try { return JSON.parse(buffer.toString('utf8')); }
    catch { throw new Error('ComfyUI did not return valid JSON.'); }
  }
  return { request };
}