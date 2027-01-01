import http from 'node:http';
import https from 'node:https';
import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { validatePluginEndpointRequest } from '../../src/core/plugins/connectionContracts.js';
import { PluginIntegrationError } from '../../src/core/plugins/integrationContracts.js';
import { PLUGIN_INTEGRATION_RESPONSE_MAX_BYTES } from '../../src/core/plugins/resourceLimits.js';
import { validatePluginIntegrationDestination, isPluginPublicAddress, isPluginLocalAddress } from './pluginIntegrationTransport.js';

const fail = (code) => { throw new PluginIntegrationError(code); };

/** Server-only transport. The caller must own consent, credentials, lifecycle and concurrency. */
export function createPluginEndpointTransport({ lookup = dnsLookup } = {}) {
  if (typeof lookup !== 'function') throw new TypeError('Invalid endpoint DNS adapter.');
  return Object.freeze({ async requestEndpoint({ baseUrl, request: raw, local = false, addresses = [],
    credentials = {}, signal, onChunk, maxBytes = PLUGIN_INTEGRATION_RESPONSE_MAX_BYTES, timeoutMs = 30_000 }) {
    const request = validatePluginEndpointRequest(raw);
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > PLUGIN_INTEGRATION_RESPONSE_MAX_BYTES
      || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120_000
      || onChunk !== undefined && typeof onChunk !== 'function') fail('PLUGIN_INTEGRATION_INVALID');
    const base = validatePluginIntegrationDestination(baseUrl, { local, addresses });
    const url = new URL(base.href.replace(/\/+$/, '') + request.path);
    if (url.origin !== base.origin) fail('PLUGIN_INTEGRATION_URL_DENIED');
    for (const [key, value] of Object.entries(request.query)) url.searchParams.append(key, String(value));
    if (url.href.length > 16 * 1024) fail('PLUGIN_INTEGRATION_URL_DENIED');
    const deadline = AbortSignal.timeout(timeoutMs);
    const activeSignal = signal ? AbortSignal.any([signal, deadline]) : deadline;
    const cancelled = () => new PluginIntegrationError(deadline.aborted && !signal?.aborted
      ? 'PLUGIN_INTEGRATION_TIMEOUT' : 'PLUGIN_INTEGRATION_CANCELLED');
    if (activeSignal.aborted) throw cancelled();
    const host = url.hostname.replace(/^\[|\]$/g, '');
    let records;
    let abortLookup;
    try {
      records = isIP(host) ? [{ address: host, family: isIP(host) }] : await Promise.race([
        Promise.resolve().then(() => lookup(host, { all: true, verbatim: true })),
        new Promise((_resolve, reject) => {
          abortLookup = () => reject(cancelled());
          activeSignal.addEventListener('abort', abortLookup, { once: true });
          if (activeSignal.aborted) abortLookup();
        }),
      ]);
    }
    catch { if (activeSignal.aborted) throw cancelled(); fail('PLUGIN_INTEGRATION_UNAVAILABLE'); }
    finally { if (abortLookup) activeSignal.removeEventListener('abort', abortLookup); }
    if (activeSignal.aborted) throw cancelled();
    if (!Array.isArray(records) || !records.length || records.length > 32 || records.some(({ address, family }) =>
      isIP(address) !== family || !(local ? addresses.includes(address) && isPluginLocalAddress(address) : isPluginPublicAddress(address)))) {
      fail('PLUGIN_INTEGRATION_DNS_DENIED');
    }
    const body = request.body === undefined ? undefined : request.bodyType === 'base64' ? Buffer.from(request.body, 'base64') : request.body;
    const accept = { json: 'application/json', text: 'text/plain', bytes: 'application/octet-stream', sse: 'text/event-stream' }[request.responseType];
    const headers = { accept, ...request.headers, ...credentials, 'accept-encoding': 'identity',
      ...(body === undefined ? {} : { 'content-length': Buffer.byteLength(body),
        'content-type': request.headers['content-type'] || (request.bodyType === 'json' ? 'application/json' : request.bodyType === 'text' ? 'text/plain; charset=utf-8' : 'application/octet-stream') }) };
    return new Promise((resolve, reject) => {
      let response; let settled = false;
      const finish = (error, value) => {
        if (settled) return; settled = true;
        if (error) { response?.destroy(); upstream.destroy(); reject(error); } else resolve(value);
      };
      const bad = (code) => finish(new PluginIntegrationError(code));
      const upstream = (url.protocol === 'https:' ? https : http).request(url, {
        method: request.method, agent: false, signal: activeSignal, headers,
        lookup(_host, options, callback) {
          if (options.all) callback(null, [records[0]]); else callback(null, records[0].address, records[0].family);
        },
      }, (res) => {
        response = res;
        if (res.statusCode >= 300 && res.statusCode < 400) return bad('PLUGIN_INTEGRATION_REDIRECT_DENIED');
        if (res.statusCode < 200 || res.statusCode >= 300) return bad('PLUGIN_INTEGRATION_UNAVAILABLE');
        const contentType = String(res.headers['content-type'] || '');
        if (res.headers['content-encoding'] && res.headers['content-encoding'] !== 'identity'
          || Number(res.headers['content-length']) > maxBytes
          || request.responseType === 'json' && !/^application\/(?:json|[a-z0-9.+-]+\+json)(?:\s*;|$)/i.test(contentType)
          || request.responseType === 'sse' && !/^text\/event-stream(?:\s*;|$)/i.test(contentType)) return bad('PLUGIN_INTEGRATION_RESPONSE_INVALID');
        const chunks = []; let size = 0; const decoder = new TextDecoder('utf-8', { fatal: true });
        res.on('data', (chunk) => {
          if (settled) return;
          size += chunk.length; if (size > maxBytes) return bad('PLUGIN_INTEGRATION_RESPONSE_INVALID');
          chunks.push(chunk);
          if (request.responseType === 'sse' && onChunk) {
            try { const text = decoder.decode(chunk, { stream: true }); if (text) onChunk(text); }
            catch { bad('PLUGIN_INTEGRATION_RESPONSE_INVALID'); }
          }
        });
        const interrupted = () => finish(activeSignal.aborted ? cancelled() : new PluginIntegrationError('PLUGIN_INTEGRATION_UNAVAILABLE'));
        res.on('error', interrupted);
        res.on('aborted', interrupted);
        res.on('end', () => {
          if (settled) return;
          if (activeSignal.aborted) return finish(cancelled());
          try {
            if (request.responseType === 'sse' && onChunk) { const tail = decoder.decode(); if (tail) onChunk(tail); }
            const buffer = Buffer.concat(chunks);
            const text = request.responseType === 'bytes' ? null : new TextDecoder('utf-8', { fatal: true }).decode(buffer);
            const data = request.responseType === 'bytes' ? buffer.toString('base64') : request.responseType === 'json' ? JSON.parse(text) : text;
            finish(null, { status: res.statusCode, contentType, responseType: request.responseType, data });
          } catch { bad('PLUGIN_INTEGRATION_RESPONSE_INVALID'); }
        });
      });
      upstream.on('error', () => finish(activeSignal.aborted ? cancelled() : new PluginIntegrationError('PLUGIN_INTEGRATION_UNAVAILABLE')));
      upstream.end(body);
    });
  } });
}