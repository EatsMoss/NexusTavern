import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { NEXUSTAVERN_DIR } from '../utils/paths.js';
import { readStoredJson, StoredDataError } from '../utils/storedJson.js';
import { withFileMutation } from '../utils/fileMutation.js';
import { safeWriteFileAtomic } from '../utils/safeWriteFile.js';
import { readRawSecretsServerOnly, setSecretValue } from './secretsStore.js';
import { PluginIntegrationError } from '../../src/core/plugins/integrationContracts.js';
import { validatePluginIntegrationDestination } from './pluginIntegrationTransport.js';
import { lookup } from 'node:dns/promises';

const fail = (code) => { throw new PluginIntegrationError(code); };
const hash = (value) => createHash('sha256').update(value).digest('hex');

/** Owner settings only. Records are digest-bound; the vault owns keys, not plugin storage/export. */
export function createPluginConnectorStore({ filename = path.join(NEXUSTAVERN_DIR, 'plugins', 'connectors.json'),
  write = safeWriteFileAtomic, readSecrets = readRawSecretsServerOnly, setSecret = setSecretValue, resolve = lookup } = {}) {
  const read = () => {
    try {
      if (fs.existsSync(filename) && fs.statSync(filename).size > 1024 * 1024) throw new Error('size');
      const raw = readStoredJson(filename, { version: 1, records: {} });
      if (!raw || Object.keys(raw).sort().join(',') !== 'records,version' || raw.version !== 1
        || !raw.records || Object.getPrototypeOf(raw.records) !== Object.prototype || Object.keys(raw.records).length > 512
        || Object.entries(raw.records).some(([key, item]) => !/^[a-f0-9]{64}$/.test(key) || !item
          || Object.keys(item).sort().join(',') !== 'addresses,baseUrl,digest,local,revision,secretKey'
          || typeof item.baseUrl !== 'string' || item.baseUrl.length > 2048 || typeof item.digest !== 'string'
          || typeof item.local !== 'boolean' || !Number.isSafeInteger(item.revision) || item.revision < 1
          || !Array.isArray(item.addresses) || item.addresses.length > 8 || item.addresses.some((address) => typeof address !== 'string')
          || item.secretKey !== `plugin_connector_${key}_${item.revision}`)) throw new Error('record');
      return raw;
    } catch { throw new StoredDataError('plugin connectors JSON'); }
  };
  const keyFor = (id, connectorId) => hash(`${id}\n${connectorId}`);
  const get = (pack, connectorId) => {
    const declaration = pack?.manifest?.connections?.find((item) => item.id === connectorId);
    if (!declaration) fail('PLUGIN_INTEGRATION_DENIED');
    const item = read().records[keyFor(pack.id, connectorId)];
    return item?.digest === pack.digest ? item : null;
  };
  return Object.freeze({ get,
    list(pack) {
      return (pack.manifest.connections ?? []).map((declaration) => {
        const item = get(pack, declaration.id);
        return { ...declaration, configured: !!item, baseUrl: item?.baseUrl ?? declaration.defaultUrl,
          local: item?.local ?? false, revision: item?.revision ?? 0,
          hasSecret: !!(item && readSecrets()[item.secretKey]) };
      });
    },
    async configure(pack, raw, authorize) {
      if (!raw || Object.getPrototypeOf(raw) !== Object.prototype
        || Object.keys(raw).some((key) => !['connectorId', 'baseUrl', 'local', 'secret', 'revision'].includes(key))
        || typeof raw.connectorId !== 'string' || typeof raw.baseUrl !== 'string' || typeof raw.local !== 'boolean'
        || !Number.isSafeInteger(raw.revision) || raw.revision < 0
        || raw.secret !== undefined && (typeof raw.secret !== 'string' || raw.secret.length > 4096 || /[^\x20-\x7e]/.test(raw.secret))) fail('PLUGIN_INTEGRATION_INVALID');
      const declaration = pack.manifest.connections?.find((item) => item.id === raw.connectorId);
      if (!declaration || raw.local && !declaration.localAllowed) fail('PLUGIN_INTEGRATION_DENIED');
      authorize();
      let addresses = []; let timer;
      if (raw.local) {
        let url; try { url = new URL(raw.baseUrl); } catch { fail('PLUGIN_INTEGRATION_URL_DENIED'); }
        try { addresses = [...new Set((await Promise.race([
          Promise.resolve().then(() => resolve(url.hostname.replace(/^\[|\]$/g, ''), { all: true })),
          new Promise((_resolve, reject) => { timer = setTimeout(() => reject(new PluginIntegrationError('PLUGIN_INTEGRATION_TIMEOUT')), 30_000); timer.unref?.(); }),
        ])).map((item) => item.address))]; }
        catch { fail('PLUGIN_INTEGRATION_DNS_DENIED'); }
        finally { clearTimeout(timer); }
      }
      validatePluginIntegrationDestination(raw.baseUrl, { local: raw.local, addresses }); authorize();
      return withFileMutation(filename, async () => {
        authorize(); const data = read(); const key = keyFor(pack.id, raw.connectorId); const previous = get(pack, raw.connectorId);
        if ((previous?.revision ?? 0) !== raw.revision) fail('PLUGIN_INTEGRATION_CONFLICT');
        if (!data.records[key] && Object.keys(data.records).length >= 512) fail('PLUGIN_INTEGRATION_LIMIT');
        const secret = raw.secret === undefined ? previous && readSecrets()[previous.secretKey] || '' : raw.secret.trim();
        if (declaration.requiresSecret && !secret) fail('PLUGIN_INTEGRATION_INVALID');
        const revision = (data.records[key]?.revision ?? 0) + 1;
        const secretKey = `plugin_connector_${key}_${revision}`;
        // Unique vault generation: a failed settings write cannot change an existing approved key.
        await setSecret(secretKey, secret); authorize();
        data.records[key] = { baseUrl: raw.baseUrl, local: raw.local, addresses, digest: pack.digest, revision, secretKey };
        fs.mkdirSync(path.dirname(filename), { recursive: true });
        await write(filename, JSON.stringify(data, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
        authorize(); return this.list(pack);
      });
    },
  });
}