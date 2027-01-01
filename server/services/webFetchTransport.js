import http from 'node:http';
import https from 'node:https';
import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { WEB_FETCH_LIMITS } from '../../src/core/tools/webFetch.js';
import { isPublicAddress } from '../utils/publicAddress.js';
import { validateWebFetchDestination, WebFetchError } from './webFetchPolicy.js';

const REDIRECTS = new Set([301, 302, 303, 307, 308]);

/** Fixed GET transport: no credentials, proxy, cookies, pooling or automatic redirects. */
export function createWebFetchTransport({ lookup = dnsLookup, request = (url, options, callback) =>
  (url.protocol === 'https:' ? https : http).request(url, options, callback),
  timeoutMs = WEB_FETCH_LIMITS.timeoutMs } = {}) {
  if (typeof lookup !== 'function' || typeof request !== 'function'
    || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > WEB_FETCH_LIMITS.timeoutMs) {
    throw new TypeError('Invalid web fetch transport options');
  }
  return Object.freeze({ async read(raw, { signal } = {}) {
    const deadline = AbortSignal.timeout(timeoutMs);
    const activeSignal = signal ? AbortSignal.any([signal, deadline]) : deadline;
    const interrupted = () => new WebFetchError(signal?.aborted ? 'cancelled' : 'timeout');
    const check = () => { if (activeSignal.aborted) throw interrupted(); };
    let url = validateWebFetchDestination(raw);
    const visited = new Set();
    for (let redirects = 0; ; redirects += 1) {
      check();
      if (visited.has(url.href)) throw new WebFetchError('redirect_denied');
      visited.add(url.href);
      const host = url.hostname.replace(/^\[|\]$/g, '');
      let records; let onAbort;
      try {
        records = isIP(host) ? [{ address: host, family: isIP(host) }] : await Promise.race([
          Promise.resolve().then(() => { check(); return lookup(host, { all: true, verbatim: true }); }),
          new Promise((_resolve, reject) => {
            onAbort = () => reject(interrupted());
            activeSignal.addEventListener('abort', onAbort, { once: true });
            if (activeSignal.aborted) onAbort();
          }),
        ]);
      } catch { check(); throw new WebFetchError('unavailable'); }
      finally { if (onAbort) activeSignal.removeEventListener('abort', onAbort); }
      check();
      if (!Array.isArray(records) || !records.length || records.length > 32
        || records.some((record) => !record || isIP(record.address) !== record.family || !isPublicAddress(record.address))) {
        throw new WebFetchError('dns_denied');
      }
      const pinned = { address: records[0].address, family: records[0].family };
      const result = await new Promise((resolve, reject) => {
        let upstream; let response; let settled = false;
        const finish = (error, value) => {
          if (settled) return;
          settled = true;
          activeSignal.removeEventListener('abort', cancel);
          if (error || value?.location) { response?.destroy(); upstream?.destroy(); }
          if (error) reject(error); else resolve(value);
        };
        const cancel = () => finish(interrupted());
        const fail = (code) => finish(new WebFetchError(code));
        activeSignal.addEventListener('abort', cancel, { once: true });
        try {
          check();
          upstream = request(url, {
            method: 'GET', agent: false, signal: activeSignal, maxHeaderSize: 16384,
            headers: { accept: 'text/html, text/plain;q=0.9', 'accept-encoding': 'identity',
              'user-agent': 'NexusTavern-WebFetch/1.0' },
            lookup(_host, options, callback) {
              if (options.all) callback(null, [{ ...pinned }]); else callback(null, pinned.address, pinned.family);
            },
          }, (res) => {
            response = res;
            if (settled) { res.destroy(); return; }
            if (REDIRECTS.has(res.statusCode)) {
              if (typeof res.headers.location !== 'string' || !res.headers.location) return fail('redirect_denied');
              return finish(null, { location: res.headers.location });
            }
            if (res.statusCode < 200 || res.statusCode >= 300) return fail('http_error');
            const contentType = String(res.headers['content-type'] || '');
            if (!/^text\/(?:html|plain)(?:\s*;|$)/i.test(contentType)
              || res.headers['content-encoding'] && String(res.headers['content-encoding']).toLowerCase() !== 'identity') {
              return fail('response_invalid');
            }
            if (Number(res.headers['content-length']) > WEB_FETCH_LIMITS.bodyBytes) return fail('body_too_large');
            const chunks = []; let bytes = 0;
            res.on('data', (chunk) => {
              if (settled) return;
              bytes += chunk.length;
              if (bytes > WEB_FETCH_LIMITS.bodyBytes) return fail('body_too_large');
              chunks.push(chunk);
            });
            const broken = () => finish(activeSignal.aborted ? interrupted() : new WebFetchError('unavailable'));
            res.on('error', broken);
            res.on('aborted', broken);
            res.on('end', () => {
              if (settled) return;
              if (activeSignal.aborted) return cancel();
              try {
                const charset = /charset\s*=\s*["']?([^\s;"']+)/i.exec(contentType)?.[1] || 'utf-8';
                const body = new TextDecoder(charset, { fatal: true }).decode(Buffer.concat(chunks));
                if (body.includes('\0')) return fail('response_invalid');
                finish(null, { url: url.href, contentType, body });
              } catch { fail('response_invalid'); }
            });
          });
          upstream.on('error', () => finish(activeSignal.aborted ? interrupted() : new WebFetchError('unavailable')));
          if (settled) upstream.destroy(); else upstream.end();
        } catch (error) { finish(activeSignal.aborted ? interrupted() : error instanceof WebFetchError ? error : new WebFetchError('unavailable')); }
      });
      check();
      if (!result.location) return result;
      if (redirects >= WEB_FETCH_LIMITS.redirects) throw new WebFetchError('redirect_denied');
      let next;
      try { next = validateWebFetchDestination(new URL(result.location, url).href); }
      catch { throw new WebFetchError('redirect_denied'); }
      if (url.protocol === 'https:' && next.protocol !== 'https:') throw new WebFetchError('redirect_denied');
      url = next;
    }
  } });
}