import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { NEXUSTAVERN_DIR } from '../utils/paths.js';
import { withFileMutation } from '../utils/fileMutation.js';
import { createSafeFileWriter } from '../utils/safeWriteFile.js';
import writeFileAtomic from 'write-file-atomic';
import { backupFileSync } from '../utils/fileBackup.js';
import { validatePluginPackage } from './pluginPackageArchive.js';
import { createPluginGithubSource } from './pluginGithubSource.js';
import { migratePluginPackageData, migratePluginPackageScenes } from './pluginPackageMigration.js';
import { createPluginSceneStorage, validatePluginSceneRecord } from './pluginSceneStorage.js';
import { PluginExtensionError } from '../../src/core/plugins/extensionErrors.js';
import { validatePluginConsents, filterPluginConsents } from './pluginConsents.js';
import { validatePluginStorageRecord, updatePluginStorageRecord, validatePluginStorageKey } from '../../src/core/plugins/storageContracts.js';
import { validatePluginManifest } from '../../src/core/plugins/manifest.js';
import { validatePluginDocumentAssets } from '../../src/core/plugins/documentContracts.js';
import { PLUGIN_BUNDLE_MAX_BYTES, PLUGIN_PACKAGE_RECORD_MAX_BYTES } from '../../src/core/plugins/resourceLimits.js';
import { PluginManagerError } from '../../src/core/plugins/managerContracts.js';
import { PluginPackageError, assertPluginPackageId, comparePluginVersions, PLUGIN_PACKAGE_RUNTIME_CAPABILITIES,
  PLUGIN_PACKAGE_MAX_BYTES } from '../../src/core/plugins/packageContracts.js';

const fail = (code) => { throw new PluginPackageError(code); };
const hash = (buffer) => createHash('sha256').update(buffer).digest('hex');
const emptyData = () => ({ schemaVersion: 1, revision: 0, values: {} });
const newToken = () => randomBytes(24).toString('hex');

/** One atomic envelope switches code, grants and data together. Backups retain the entire previous envelope. */
export function createPluginPackageStore({ directory = path.join(NEXUSTAVERN_DIR, 'plugins', 'packages'),
  write, atomicWrite = writeFileAtomic, github = createPluginGithubSource(), now = Date.now, quiescenceMs = 8000,
  sceneDirectory = path.join(path.dirname(directory), 'scenes') } = {}) {
  const legacyScenes = createPluginSceneStorage({ directory: sceneDirectory });
  const sceneData = (record) => record.scenes ?? (record.package || record.retained ? legacyScenes.exportPackage(record.id) : { version: 1, revision: 0, scenes: {} });
  const reviews = new Map(); const resolutions = new Map(); const leases = new Map(); const blocked = new Set();
  const filename = (id) => path.join(directory, `${assertPluginPackageId(id)}.json`);
  const checkPath = (file) => {
    let current = path.parse(file).root;
    for (const part of file.slice(current.length).split(path.sep)) {
      current = path.join(current, part);
      try { if (fs.lstatSync(current).isSymbolicLink()) fail('PLUGIN_PACKAGE_UNSAFE'); }
      catch (error) { if (error.code === 'ENOENT') break; throw error; }
    }
  };
  const read = (id) => {
    const file = filename(id); checkPath(file);
    try {
      const stat = fs.lstatSync(file);
      if (!stat.isFile() || stat.size > PLUGIN_PACKAGE_RECORD_MAX_BYTES) fail('PLUGIN_PACKAGE_STORAGE');
      const record = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (record.recordVersion !== 1 || record.id !== id || !Number.isSafeInteger(record.revision) || record.revision < 1
        || typeof record.retained !== 'boolean' || !Number.isSafeInteger(record.dataVersion) || record.dataVersion < 1
        || record.package && (validatePluginManifest(record.package.manifest).id !== id || !/^[a-f0-9]{64}$/.test(record.package.digest)
          || !Object.hasOwn(PLUGIN_PACKAGE_RUNTIME_CAPABILITIES, record.package.descriptor.runtime)
          || typeof record.package.source !== 'string' || typeof record.package.css !== 'string' || !Array.isArray(record.package.grants))) fail('PLUGIN_PACKAGE_STORAGE');
      if (record.package) {
        const pack = record.package; const requested = [...pack.manifest.permissions.required, ...pack.manifest.permissions.optional];
        validatePluginConsents(pack.consents);
        validatePluginDocumentAssets(pack.source, pack.css);
        if (pack.descriptor.handler && (typeof pack.handlerSource !== 'string' || Buffer.byteLength(pack.handlerSource) > PLUGIN_BUNDLE_MAX_BYTES)) fail('PLUGIN_PACKAGE_STORAGE');
        if (pack.contentDigest !== hash(JSON.stringify([pack.manifest, pack.descriptor, pack.source, pack.css,
          ...(pack.descriptor.handler ? [pack.handlerSource] : []), ...(pack.assets ? [pack.assets] : [])]))
          || pack.descriptor.dataVersion !== record.dataVersion || typeof pack.acceptDocumentRisks !== 'boolean'
          || pack.descriptor.runtime === 'document' && !pack.acceptDocumentRisks
          || pack.grants.some((capability) => !requested.includes(capability)
            || !PLUGIN_PACKAGE_RUNTIME_CAPABILITIES[pack.descriptor.runtime].includes(capability))
          || new Set(pack.grants).size !== pack.grants.length || !['local', 'github'].includes(pack.origin?.type)) fail('PLUGIN_PACKAGE_STORAGE');
      }
      validatePluginStorageRecord(record.data);
      if (record.scenes !== undefined) validatePluginSceneRecord(record.scenes);
      return record;
    } catch (error) { if (error.code === 'ENOENT') return null;
      if (error instanceof PluginPackageError) throw error; fail('PLUGIN_PACKAGE_STORAGE'); }
  };
  const projection = (record) => ({ id: record.id, revision: record.revision, retained: record.retained,
    dataVersion: record.dataVersion, blocked: blocked.has(record.id), ...(record.package ? {
      manifest: record.package.manifest, runtime: record.package.descriptor.runtime, digest: record.package.digest,
      ...(record.package.descriptor.handler ? { handler: record.package.descriptor.handler } : {}),
      grants: record.package.grants, acceptDocumentRisks: record.package.acceptDocumentRisks, origin: record.package.origin,
    } : {}) });
  const authorizeOwner = (authorize) => { if (authorize() !== true) throw new PluginManagerError('PLUGIN_MANAGER_OWNER_ONLY'); };
  const save = async (record, authorize, forceBackup = true) => {
    authorizeOwner(authorize); const file = filename(record.id); checkPath(file);
    fs.mkdirSync(directory, { recursive: true }); authorizeOwner(authorize);
    if (forceBackup) { checkPath(path.join(directory, '.backups')); backupFileSync(file, { force: true, directory: path.join(directory, '.backups') }); }
    authorizeOwner(authorize);
    const writer = write ?? createSafeFileWriter({ atomicWrite(target, data, options) {
      authorizeOwner(authorize); checkPath(target); return atomicWrite(target, data, options);
    } });
    await writer(file, JSON.stringify(record) + '\n', { encoding: 'utf8', mode: 0o600 });
  };
  const sweep = (map) => { for (const [key, value] of map) if (value.expires <= now()) map.delete(key); };
  const quiesce = async (id, authorize) => {
    blocked.add(id);
    const deadline = now() + quiescenceMs;
    while ([...leases.values()].some((lease) => lease.id === id)) {
      authorizeOwner(authorize);
      if (now() >= deadline) fail('PLUGIN_PACKAGE_BUSY');
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    authorizeOwner(authorize);
  };
  const review = async (buffer, origin, expectedId, signal) => {
    sweep(reviews); if (reviews.size >= 8) fail('PLUGIN_PACKAGE_BUSY');
    const pack = await validatePluginPackage(buffer, signal); const id = pack.manifest.id;
    if (expectedId && id !== expectedId) fail('PLUGIN_PACKAGE_IDENTITY');
    const previous = read(id);
    const versionDelta = previous?.package ? comparePluginVersions(pack.manifest.version, previous.package.manifest.version) : 1;
    if (previous?.package && ((origin.type === 'local' ? versionDelta < 0 : versionDelta <= 0)
      || previous.package.origin.type !== origin.type
      || origin.type === 'github' && previous.package.origin.repository !== origin.repository)) fail('PLUGIN_PACKAGE_IDENTITY');
    const data = migratePluginPackageData(previous?.data ?? emptyData(), previous?.dataVersion ?? 1, pack.descriptor);
    migratePluginPackageScenes(previous ? sceneData(previous) : { version: 1, revision: 0, scenes: {} }, previous?.dataVersion ?? 1, pack.descriptor);
    const token = newToken(); const digest = hash(buffer);
    reviews.set(token, { pack, digest, origin, id, revision: previous?.revision ?? 0, data, expires: now() + 300_000 });
    return { token, manifest: pack.manifest, runtime: pack.descriptor.runtime, digest, origin,
      installedVersion: previous?.package?.manifest.version ?? null, dataVersion: pack.descriptor.dataVersion,
      previousDataVersion: previous?.dataVersion ?? 1,
      grants: previous?.package?.grants ?? [], newPermissions: [...pack.manifest.permissions.required, ...pack.manifest.permissions.optional]
        .filter((capability) => !previous?.package?.grants.includes(capability)), revision: previous?.revision ?? 0 };
  };
  const runtimeLease = (id, token) => {
    const lease = leases.get(token);
    if (!lease || lease.id !== id || blocked.has(id)) fail('PLUGIN_PACKAGE_CONFLICT');
    const record = read(id);
    if (!record?.package || record.package.digest !== lease.digest) fail('PLUGIN_PACKAGE_CONFLICT');
    return { lease, record };
  };
  return Object.freeze({
    authorizeRuntime(id, token) { return [...runtimeLease(id, token).record.package.grants]; },
    list() {
      checkPath(directory);
      if (!fs.existsSync(directory)) return [];
      const names = fs.readdirSync(directory).filter((name) => name.endsWith('.json'));
      if (names.length > 128) fail('PLUGIN_PACKAGE_LIMIT');
      return names.map((name) => projection(read(name.slice(0, -5))));
    },
    reviewLocal(raw, signal) {
      if (typeof raw !== 'string' || raw.length > Math.ceil(PLUGIN_PACKAGE_MAX_BYTES / 3) * 4
        || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(raw)) fail('PLUGIN_PACKAGE_INVALID');
      return review(Buffer.from(raw, 'base64'), { type: 'local' }, null, signal);
    },
    async resolveGithub(raw, expectedId, signal) {
      sweep(resolutions); if (resolutions.size >= 8) fail('PLUGIN_PACKAGE_BUSY');
      let source = raw;
      if (expectedId) {
        const previous = read(expectedId);
        if (previous?.package?.origin.type !== 'github') fail('PLUGIN_PACKAGE_IDENTITY');
        source = `https://github.com/${previous.package.origin.repository}`;
      }
      const result = await github.resolve(source, signal); const token = newToken();
      resolutions.set(token, { ...result, expectedId, expires: now() + 300_000 });
      return { token, source: result.source, assets: result.assets.map(({ id, name, size }) => ({ id, name, size })) };
    },
    async reviewGithub(token, assetId, signal) {
      sweep(resolutions); const resolution = resolutions.get(token);
      if (!resolution) fail('PLUGIN_PACKAGE_NOT_FOUND');
      const asset = resolution.assets.find((item) => item.id === assetId);
      if (!asset) fail('PLUGIN_GITHUB_AMBIGUOUS');
      const buffer = await github.download(asset, signal);
      if (buffer.length !== asset.size || asset.digest && hash(buffer) !== asset.digest) fail('PLUGIN_PACKAGE_INVALID');
      return review(buffer, { ...resolution.source, asset: asset.name, assetId: asset.id }, resolution.expectedId, signal);
    },
    async commit(raw, authorize = () => true) {
      authorizeOwner(authorize); sweep(reviews); const candidate = reviews.get(raw?.token);
      if (!candidate) fail('PLUGIN_PACKAGE_NOT_FOUND');
      if (blocked.has(candidate.id)) fail('PLUGIN_PACKAGE_BUSY');
      blocked.add(candidate.id);
      try { await quiesce(candidate.id, authorize); return await withFileMutation(filename(candidate.id), async () => {
        const previous = read(candidate.id);
        if ((previous?.revision ?? 0) !== candidate.revision) fail('PLUGIN_PACKAGE_CONFLICT');
        const requested = [...candidate.pack.manifest.permissions.required, ...candidate.pack.manifest.permissions.optional];
        if (!Array.isArray(raw.grants) || new Set(raw.grants).size !== raw.grants.length
          || raw.grants.some((capability) => !requested.includes(capability)
            || !PLUGIN_PACKAGE_RUNTIME_CAPABILITIES[candidate.pack.descriptor.runtime].includes(capability))
          || candidate.pack.manifest.permissions.required.some((capability) => !raw.grants.includes(capability))
          || candidate.pack.descriptor.runtime === 'document' && raw.acceptDocumentRisks !== true) fail('PLUGIN_PACKAGE_GRANTS');
        const latest = read(candidate.id);
        if ((latest?.revision ?? 0) !== candidate.revision) fail('PLUGIN_PACKAGE_CONFLICT');
        const record = { recordVersion: 1, id: candidate.id, revision: candidate.revision + 1, retained: false,
          dataVersion: candidate.pack.descriptor.dataVersion,
          ...(latest?.operations ? { operations: latest.operations } : {}),
          data: migratePluginPackageData(latest?.data ?? emptyData(), latest?.dataVersion ?? 1, candidate.pack.descriptor),
          scenes: migratePluginPackageScenes(latest ? sceneData(latest) : { version: 1, revision: 0, scenes: {} }, latest?.dataVersion ?? 1, candidate.pack.descriptor),
          package: { ...candidate.pack, digest: candidate.digest,
            contentDigest: hash(JSON.stringify([candidate.pack.manifest, candidate.pack.descriptor, candidate.pack.source, candidate.pack.css,
              ...(candidate.pack.descriptor.handler ? [candidate.pack.handlerSource] : []), ...(candidate.pack.assets ? [candidate.pack.assets] : [])])), origin: candidate.origin,
            grants: [...raw.grants], consents: filterPluginConsents(latest?.package?.consents, raw.grants, candidate.pack.manifest),
            acceptDocumentRisks: raw.acceptDocumentRisks === true } };
        await save(record, authorize); reviews.delete(raw.token); return { ...projection(record), blocked: false };
      }); } finally { blocked.delete(candidate.id); }
    },
    async permissions(id, raw, authorize = () => true) {
      authorizeOwner(authorize); if (blocked.has(id)) fail('PLUGIN_PACKAGE_BUSY'); blocked.add(id);
      try { await quiesce(id, authorize); return await withFileMutation(filename(id), async () => {
        const record = read(id); if (!record?.package) fail('PLUGIN_PACKAGE_NOT_FOUND');
        if (record.revision !== raw.revision) fail('PLUGIN_PACKAGE_CONFLICT');
        const requested = [...record.package.manifest.permissions.required, ...record.package.manifest.permissions.optional];
        if (!Array.isArray(raw.grants) || new Set(raw.grants).size !== raw.grants.length
          || raw.grants.some((capability) => !requested.includes(capability)
            || !PLUGIN_PACKAGE_RUNTIME_CAPABILITIES[record.package.descriptor.runtime].includes(capability))) fail('PLUGIN_PACKAGE_GRANTS');
        record.package.grants = [...raw.grants];
        record.package.consents = filterPluginConsents(record.package.consents, raw.grants, record.package.manifest);
        record.revision += 1;
        await save(record, authorize); return { ...projection(record), blocked: false };
      }); } finally { blocked.delete(id); }
    },
    async remove(id, raw, authorize = () => true) {
      authorizeOwner(authorize); if (blocked.has(id)) fail('PLUGIN_PACKAGE_BUSY'); blocked.add(id);
      try { await quiesce(id, authorize); return await withFileMutation(filename(id), async () => {
        const record = read(id); if (!record) fail('PLUGIN_PACKAGE_NOT_FOUND');
        if (record.revision !== raw.revision || !['retain', 'delete'].includes(raw.data)) fail('PLUGIN_PACKAGE_CONFLICT');
        // Atomic tombstone first. Backups are intentionally retained even for delete-data, for recovery.
        await save({ ...record, revision: record.revision + 1, package: null, retained: raw.data === 'retain',
          scenes: raw.data === 'retain' ? sceneData(record) : { version: 1, revision: 0, scenes: {} },
          operations: raw.data === 'retain' ? record.operations : undefined,
          data: raw.data === 'retain' ? record.data : emptyData(), dataVersion: raw.data === 'retain' ? record.dataVersion : 1 }, authorize);
        return { id, retained: raw.data === 'retain' };
      }); } finally { blocked.delete(id); }
    },
    getConsents(id) {
      const record = read(id); if (!record?.package) fail('PLUGIN_PACKAGE_NOT_FOUND');
      return filterPluginConsents(record.package.consents, record.package.grants, record.package.manifest);
    },
    async updateConsents(id, patch, authorize = () => true) {
      authorizeOwner(authorize); validatePluginConsents(patch);
      return withFileMutation(filename(id), async () => {
        authorizeOwner(authorize);
        if (blocked.has(id)) fail('PLUGIN_PACKAGE_BUSY');
        const record = read(id); if (!record?.package) fail('PLUGIN_PACKAGE_NOT_FOUND');
        record.package.consents = filterPluginConsents({ ...validatePluginConsents(record.package.consents), ...patch },
          record.package.grants, record.package.manifest);
        await save(record, authorize, false);
        return structuredClone(record.package.consents);
      });
    },
    exportData(id) { const record = read(id); if (!record) fail('PLUGIN_PACKAGE_NOT_FOUND');
      return { format: 'bookbound-plugin-data', version: 1, id, dataVersion: record.dataVersion, data: record.data }; },
    exportScenes(id) { const record = read(id); if (!record) fail('PLUGIN_PACKAGE_NOT_FOUND'); return structuredClone(sceneData(record)); },
    async runtimeScenes(id, token, operation, mutate, assertCurrent = () => {}) {
      return withFileMutation(filename(id), async () => {
        const record = runtimeLease(id, token).record;
        const capability = ['read', 'export', 'export-page'].includes(operation) ? 'storage.read' : 'storage.write';
        const authorize = () => {
          assertCurrent();
          if (!runtimeLease(id, token).record.package.grants.includes(capability)) throw new PluginExtensionError('PLUGIN_EXTENSION_UNAVAILABLE');
          return true;
        };
        authorize(); const outcome = await mutate(structuredClone(sceneData(record)));
        if (!outcome?.next) return outcome;
        validatePluginSceneRecord(outcome.next);
        await save({ ...record, scenes: outcome.next }, authorize, false);
        return outcome.result;
      });
    },
    openRuntime(id, digest, safeMode) {
      if (safeMode || blocked.has(id)) fail('PLUGIN_PACKAGE_BUSY');
      const record = read(id); if (!record?.package || record.package.digest !== digest) fail('PLUGIN_PACKAGE_CONFLICT');
      if (leases.size >= 128) fail('PLUGIN_PACKAGE_BUSY');
      const token = newToken(); leases.set(token, { id, digest });
      return { token, manifest: record.package.manifest, source: record.package.source, css: record.package.css,
        ...(record.package.assets ? { assets: record.package.assets } : {}),
        ...(record.package.descriptor.handler ? { handlerSource: record.package.handlerSource } : {}),
        grants: record.package.grants, runtime: record.package.descriptor.runtime, acceptDocumentRisks: record.package.acceptDocumentRisks };
    },
    closeRuntime(id, token) { if (leases.get(token)?.id === id) leases.delete(token); return { closed: true }; },
    async claimOperation(id, token, key) {
      runtimeLease(id, token);
      if (typeof key !== 'string' || !/^[a-zA-Z0-9:_-]{1,200}$/.test(key)) fail('PLUGIN_PACKAGE_INVALID');
      return withFileMutation(filename(id), async () => {
        const record = runtimeLease(id, token).record;
        if (record.operations !== undefined && (!record.operations || Object.getPrototypeOf(record.operations) !== Object.prototype
          || Object.keys(record.operations).length > 4096 || Object.entries(record.operations).some(([operation, value]) =>
            !/^[a-zA-Z0-9:_-]{1,200}$/.test(operation) || value?.status !== 'claimed' || !Number.isFinite(value.at)))) fail('PLUGIN_PACKAGE_STORAGE');
        const operations = record.operations ?? {};
        if (Object.hasOwn(operations, key)) return { claimed: false, status: operations[key].status };
        if (Object.keys(operations).length >= 4096) fail('PLUGIN_PACKAGE_LIMIT');
        record.operations = { ...operations, [key]: { status: 'claimed', at: now() } };
        await save(record, () => { runtimeLease(id, token); return true; }, false);
        return { claimed: true, status: 'claimed' };
      });
    },
    async runtimeStorage(id, raw, authorize = () => true) {
      authorizeOwner(authorize);
      const { record } = runtimeLease(id, raw.token); validatePluginStorageKey(raw.key);
      if (!record.package.grants.includes(raw.operation === 'write' ? 'storage.write' : 'storage.read')) fail('PLUGIN_PACKAGE_GRANTS');
      if (!['read', 'write'].includes(raw.operation)) fail('PLUGIN_PACKAGE_INVALID');
      return withFileMutation(filename(id), async () => {
        authorizeOwner(authorize);
        const latest = runtimeLease(id, raw.token).record;
        if (raw.operation === 'read') return { revision: latest.data.revision, value: latest.data.values[raw.key] ?? null };
        const data = updatePluginStorageRecord(latest.data, raw.key, raw.value, raw.revision);
        await save({ ...latest, data }, () => { runtimeLease(id, raw.token); return authorize(); }, false);
        return { revision: data.revision, value: data.values[raw.key] };
      });
    },
  });
}
