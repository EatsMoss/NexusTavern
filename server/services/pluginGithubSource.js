import https from 'node:https';
import { lookup as dnsLookup } from 'node:dns/promises';
import { isPluginPublicAddress } from './pluginIntegrationTransport.js';
import { PluginPackageError, PLUGIN_PACKAGE_MAX_BYTES } from '../../src/core/plugins/packageContracts.js';

const fail = (code) => { throw new PluginPackageError(code); };
const allowedHosts = new Set(['github.com', 'api.github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com']);
export function parsePluginGithubSource(raw) {
  if (typeof raw !== 'string' || raw.length > 2048 || /[\s\\%?#]/.test(raw)) fail('PLUGIN_GITHUB_URL');
  let url; try { url = new URL(raw); } catch { fail('PLUGIN_GITHUB_URL'); }
  if (url.protocol !== 'https:' || url.hostname !== 'github.com' || url.port || url.username || url.password
    || /(?:^|\/)\.{1,2}(?:\/|$)/.test(raw.replace('https://github.com', ''))) fail('PLUGIN_GITHUB_URL');
  const parts = url.pathname.replace(/\/$/, '').slice(1).split('/');
  if (parts.length < 2 || !/^[a-zA-Z0-9-]{1,100}$/.test(parts[0]) || !/^[a-zA-Z0-9_.-]{1,100}$/.test(parts[1])) fail('PLUGIN_GITHUB_URL');
  const repository = `${parts[0].toLowerCase()}/${parts[1].replace(/\.git$/, '').toLowerCase()}`;
  const source = { type: 'github', repository, tag: null, asset: null };
  if (parts.length === 2 || parts.length === 3 && parts[2] === 'releases'
    || parts.length === 4 && parts[2] === 'releases' && parts[3] === 'latest') return source;
  if (parts[2] === 'releases' && parts[3] === 'tag' && parts.length === 5 && /^[a-zA-Z0-9_.-]{1,128}$/.test(parts[4])) {
    source.tag = parts[4]; return source;
  }
  if (parts[2] === 'releases' && parts[3] === 'download' && parts.length === 6
    && /^[a-zA-Z0-9_.-]{1,128}$/.test(parts[4]) && /^[a-zA-Z0-9_.-]{1,160}\.zip$/i.test(parts[5])) {
    source.tag = parts[4]; source.asset = parts[5]; return source;
  }
  fail('PLUGIN_GITHUB_URL');
}

export function validatePluginGithubDestination(raw, addresses = []) {
  let url; try { url = new URL(raw); } catch { fail('PLUGIN_GITHUB_DESTINATION'); }
  if (url.protocol !== 'https:' || !allowedHosts.has(url.hostname) || url.port || url.username || url.password || url.hash
    || !Array.isArray(addresses) || !addresses.length || addresses.length > 32 || addresses.some((address) => !isPluginPublicAddress(address))) {
    fail('PLUGIN_GITHUB_DESTINATION');
  }
  return url;
}

/** Fresh DNS on each redirect; checked IP pinned to a nonpooled TLS socket. No proxy, cookies or auth. */
export function createPluginGithubTransport({ lookup = dnsLookup, request: requestHttps = https.request } = {}) {
  return Object.freeze({ async request(raw, { signal, maxBytes }) {
    let target = raw;
    for (let redirect = 0; redirect <= 4; redirect += 1) {
      signal?.throwIfAborted();
      let url; try { url = new URL(target); } catch { fail('PLUGIN_GITHUB_DESTINATION'); }
      if (!allowedHosts.has(url.hostname) || url.protocol !== 'https:') fail('PLUGIN_GITHUB_DESTINATION');
      let records;
      let abort;
      try { records = await Promise.race([lookup(url.hostname, { all: true, verbatim: true }),
        new Promise((_resolve, reject) => { abort = () => reject(new PluginPackageError('PLUGIN_PACKAGE_CANCELLED'));
          if (signal?.aborted) abort(); else signal?.addEventListener('abort', abort, { once: true }); })]);
      } catch (error) { if (signal?.aborted) fail('PLUGIN_PACKAGE_CANCELLED'); if (error instanceof PluginPackageError) throw error; fail('PLUGIN_GITHUB_UNAVAILABLE'); }
      finally { signal?.removeEventListener('abort', abort); }
      if (!Array.isArray(records) || records.some(({ family, address }) => family !== (address.includes(':') ? 6 : 4))) fail('PLUGIN_GITHUB_DESTINATION');
      validatePluginGithubDestination(target, records.map(({ address }) => address)); signal?.throwIfAborted();
      const result = await new Promise((resolve, reject) => {
        let response; let settled = false;
        const finish = (error, value) => { if (settled) return; settled = true;
          if (error) { response?.destroy(); request.destroy(); reject(error); } else resolve(value); };
        const request = requestHttps(url, { agent: false, signal,
          headers: { Accept: url.hostname === 'api.github.com' ? 'application/vnd.github+json' : 'application/octet-stream',
            'Accept-Encoding': 'identity', 'User-Agent': 'Bookbound-plugin-manager', 'X-GitHub-Api-Version': '2022-11-28' },
          lookup(_hostname, options, callback) { if (options.all) callback(null, [records[0]]);
            else callback(null, records[0].address, records[0].family); },
        }, (res) => {
          response = res;
          if (res.statusCode >= 300 && res.statusCode < 400) { res.resume(); finish(null, { redirect: res.headers.location }); return; }
          const bad = (code) => finish(new PluginPackageError(code));
          if (res.statusCode === 429 || res.statusCode === 403 && res.headers['x-ratelimit-remaining'] === '0') return bad('PLUGIN_GITHUB_RATE_LIMIT');
          if (res.statusCode === 404) return bad('PLUGIN_GITHUB_MISSING');
          if (res.statusCode !== 200 || res.headers['content-encoding'] && res.headers['content-encoding'] !== 'identity') return bad('PLUGIN_GITHUB_UNAVAILABLE');
          if (Number(res.headers['content-length']) > maxBytes) return bad('PLUGIN_PACKAGE_LIMIT');
          const chunks = []; let size = 0;
          res.on('data', (chunk) => { size += chunk.length; if (size > maxBytes) bad('PLUGIN_PACKAGE_LIMIT'); else chunks.push(chunk); });
          res.on('error', () => bad('PLUGIN_GITHUB_UNAVAILABLE')); res.on('aborted', () => bad('PLUGIN_GITHUB_UNAVAILABLE'));
          res.on('end', () => finish(null, { buffer: Buffer.concat(chunks) }));
        });
        request.on('error', () => finish(new PluginPackageError(signal?.aborted ? 'PLUGIN_PACKAGE_CANCELLED' : 'PLUGIN_GITHUB_UNAVAILABLE')));
        request.end();
      });
      if (result.buffer) return result.buffer;
      if (!result.redirect || redirect === 4) fail('PLUGIN_GITHUB_DESTINATION');
      target = new URL(result.redirect, url).href;
    }
    fail('PLUGIN_GITHUB_DESTINATION');
  } });
}

export function createPluginGithubSource({ transport = createPluginGithubTransport() } = {}) {
  const bounded = async (url, signal, maxBytes) => {
    const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), 20_000);
    try { const result = await transport.request(url, { signal: signal ? AbortSignal.any([signal, controller.signal]) : controller.signal, maxBytes });
      if (!Buffer.isBuffer(result) || result.length > maxBytes) fail('PLUGIN_PACKAGE_LIMIT'); return result; }
    catch (error) { if (controller.signal.aborted || signal?.aborted) fail('PLUGIN_PACKAGE_CANCELLED'); throw error; }
    finally { clearTimeout(timer); }
  };
  return Object.freeze({
    async resolve(raw, signal) {
      const source = parsePluginGithubSource(raw);
      const url = `https://api.github.com/repos/${source.repository}/releases/${source.tag ? `tags/${source.tag}` : 'latest'}`;
      let release; try { release = JSON.parse((await bounded(url, signal, 256 * 1024)).toString('utf8')); }
      catch (error) { if (error instanceof PluginPackageError) throw error; fail('PLUGIN_GITHUB_UNAVAILABLE'); }
      if (!release || !Number.isSafeInteger(release.id) || !/^[a-zA-Z0-9_.-]{1,128}$/.test(release.tag_name)
        || release.draft || release.prerelease || !Array.isArray(release.assets) || release.assets.length > 128) fail('PLUGIN_GITHUB_UNAVAILABLE');
      const assets = release.assets.filter((asset) => Number.isSafeInteger(asset.id) && /^[a-zA-Z0-9_.-]{1,160}\.zip$/i.test(asset.name)
        && asset.state === 'uploaded' && Number.isSafeInteger(asset.size) && asset.size > 0 && asset.size <= PLUGIN_PACKAGE_MAX_BYTES
        && (!source.asset || source.asset === asset.name)).map((asset) => {
        const expected = `https://github.com/${source.repository}/releases/download/${release.tag_name}/${asset.name}`;
        if (String(asset.browser_download_url).toLowerCase() !== expected.toLowerCase()) fail('PLUGIN_GITHUB_DESTINATION');
        return { id: asset.id, name: asset.name, size: asset.size, url: expected,
          digest: /^sha256:[a-f0-9]{64}$/.test(asset.digest) ? asset.digest.slice(7) : null };
      });
      if (!assets.length) fail('PLUGIN_GITHUB_MISSING');
      return { source: { ...source, tag: release.tag_name, releaseId: release.id }, assets };
    },
    download: (asset, signal) => bounded(asset.url, signal, PLUGIN_PACKAGE_MAX_BYTES),
  });
}
