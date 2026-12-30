import http from 'node:http';
import https from 'node:https';
import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { PluginIntegrationError } from '../../src/core/plugins/integrationContracts.js';
import { PLUGIN_INTEGRATION_RESPONSE_MAX_BYTES } from '../../src/core/plugins/resourceLimits.js';

const fail = (code) => { throw new PluginIntegrationError(code); };
const hostname = (url) => url.hostname.replace(/^\[|\]$/g, '');
const ipv4 = (address) => address.split('.').map(Number);
const inV4 = (address, prefix, bits) => {
  const number = ipv4(address).reduce((value, part) => (value * 256 + part) >>> 0, 0);
  const base = ipv4(prefix).reduce((value, part) => (value * 256 + part) >>> 0, 0);
  return (number >>> (32 - bits)) === (base >>> (32 - bits));
};

/** Conservative routability policy, not a claim to recognize every network configuration. */
export function isPluginPublicAddress(address) {
  if (isIP(address) === 4) return ![
    ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
    ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
    ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
    ['203.0.113.0', 24], ['224.0.0.0', 3],
  ].some(([prefix, bits]) => inV4(address, prefix, bits));
  if (isIP(address) !== 6 || address.includes('.')) return false;
  const canonical = new URL(`http://[${address}]/`).hostname.slice(1, -1);
  const parts = canonical.split(':');
  const first = parseInt(parts[0], 16);
  const second = parseInt(parts[1] || '0', 16);
  return first >= 0x2000 && first < 0x3fff && first !== 0x2002
    && !(first === 0x2001 && (second <= 0x1ff || second === 0xdb8));
}

export function isPluginLocalAddress(address) {
  if (isIP(address) === 4) return [['10.0.0.0', 8], ['127.0.0.0', 8], ['172.16.0.0', 12],
    ['192.168.0.0', 16]].some(([prefix, bits]) => inV4(address, prefix, bits));
  if (isIP(address) !== 6 || address.includes('.')) return false;
  const canonical = new URL(`http://[${address}]/`).hostname.slice(1, -1);
  return canonical === '::1' || /^(?:fc|fd)[0-9a-f]{2}:/.test(canonical);
}

export function validatePluginIntegrationDestination(raw, { local = false, addresses = [] } = {}) {
  if (typeof raw !== 'string' || raw.length > 2048 || /[\s\\\x00-\x1f\x7f%?#]/.test(raw)) {
    fail('PLUGIN_INTEGRATION_URL_DENIED');
  }
  let url;
  try { url = new URL(raw); } catch { fail('PLUGIN_INTEGRATION_URL_DENIED'); }
  if (url.username || url.password || url.search || url.hash || !url.hostname
    || !['https:', ...(local ? ['http:'] : [])].includes(url.protocol)
    || url.hostname.endsWith('.') || url.pathname.split('/').some((part) => part === '..' || part === '.')
    || /(?:^|\/)\.{1,2}(?:\/|$)/.test(raw.replace(/^https?:\/\/[^/]+/, ''))) fail('PLUGIN_INTEGRATION_URL_DENIED');
  if (local) {
    if (!Array.isArray(addresses) || !addresses.length || addresses.length > 8
      || addresses.some((address) => !isPluginLocalAddress(address))) fail('PLUGIN_INTEGRATION_DNS_DENIED');
  } else if (isIP(hostname(url)) && !isPluginPublicAddress(hostname(url))) fail('PLUGIN_INTEGRATION_DNS_DENIED');
  return url;
}

/** Fresh DNS validation for every request, then pin the checked IP into the actual socket lookup.
 * No proxy environment, pooled socket, automatic redirect, cookie jar or credential-bearing URL. */
export function createPluginIntegrationTransport({ lookup = dnsLookup } = {}) {
  if (typeof lookup !== 'function') throw new TypeError('Invalid integration DNS adapter.');
  return Object.freeze({
    async request({ destination, local = false, addresses = [], headers = {}, body, signal,
      maxBytes = PLUGIN_INTEGRATION_RESPONSE_MAX_BYTES }) {
      if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > PLUGIN_INTEGRATION_RESPONSE_MAX_BYTES) fail('PLUGIN_INTEGRATION_RESPONSE_INVALID');
      const url = validatePluginIntegrationDestination(destination, { local, addresses });
      signal?.throwIfAborted();
      let records;
      const host = hostname(url);
      try { records = isIP(host) ? [{ address: host, family: isIP(host) }]
        : await lookup(host, { all: true, verbatim: true }); }
      catch { if (signal?.aborted) signal.throwIfAborted(); fail('PLUGIN_INTEGRATION_UNAVAILABLE'); }
      signal?.throwIfAborted();
      if (!Array.isArray(records) || !records.length || records.length > 32 || records.some(({ address, family }) =>
        isIP(address) !== family || !(local ? addresses.includes(address) && isPluginLocalAddress(address)
          : isPluginPublicAddress(address)))) fail('PLUGIN_INTEGRATION_DNS_DENIED');
      const pinned = records[0];
      return new Promise((resolve, reject) => {
        let response;
        let settled = false;
        const finish = (error, value) => {
          if (settled) return;
          settled = true;
          if (error) { response?.destroy(); request.destroy(); reject(error); } else resolve(value);
        };
        const request = (url.protocol === 'https:' ? https : http).request(url, {
          method: body === undefined ? 'GET' : 'POST', agent: false, signal,
          headers: { Accept: 'application/json', 'Accept-Encoding': 'identity', ...headers,
            ...(body === undefined ? {} : { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }) },
          lookup(_host, options, callback) {
            if (options.all) callback(null, [pinned]); else callback(null, pinned.address, pinned.family);
          },
        }, (res) => {
          response = res;
          const bad = (code) => finish(new PluginIntegrationError(code));
          if (res.statusCode >= 300 && res.statusCode < 400) return bad('PLUGIN_INTEGRATION_REDIRECT_DENIED');
          if (res.statusCode < 200 || res.statusCode >= 300) return bad('PLUGIN_INTEGRATION_UNAVAILABLE');
          if (!/^application\/json(?:\s*;|$)/i.test(String(res.headers['content-type']))
            || res.headers['content-encoding'] && res.headers['content-encoding'] !== 'identity'
            || Number(res.headers['content-length']) > maxBytes) return bad('PLUGIN_INTEGRATION_RESPONSE_INVALID');
          const chunks = []; let size = 0;
          res.on('data', (chunk) => {
            if (settled) return;
            size += chunk.length;
            if (size > maxBytes) return bad('PLUGIN_INTEGRATION_RESPONSE_INVALID');
            chunks.push(chunk);
          });
          res.on('error', () => bad('PLUGIN_INTEGRATION_UNAVAILABLE'));
          res.on('aborted', () => bad('PLUGIN_INTEGRATION_UNAVAILABLE'));
          res.on('end', () => {
            if (settled) return;
            try { finish(null, JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
            catch { bad('PLUGIN_INTEGRATION_RESPONSE_INVALID'); }
          });
        });
        request.on('error', () => finish(new PluginIntegrationError(signal?.aborted
          ? 'PLUGIN_INTEGRATION_CANCELLED' : 'PLUGIN_INTEGRATION_UNAVAILABLE')));
        request.end(body);
      });
    },
  });
}
