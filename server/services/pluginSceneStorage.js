import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import writeFileAtomic from 'write-file-atomic';
import { NEXUSTAVERN_DIR } from '../utils/paths.js';
import { withFileMutation } from '../utils/fileMutation.js';
import { createSafeFileWriter } from '../utils/safeWriteFile.js';
import { assertPluginPackageId } from '../../src/core/plugins/packageContracts.js';
import { copyPluginStorageValue, validatePluginStorageKey } from '../../src/core/plugins/storageContracts.js';
import { PluginExtensionError } from '../../src/core/plugins/extensionErrors.js';
import { backupFileSync } from '../utils/fileBackup.js';
import { PLUGIN_SCENE_MAX_BYTES, PLUGIN_SCENES_MAX_BYTES, PLUGIN_DATA_PAGE_MAX_BYTES } from '../../src/core/plugins/resourceLimits.js';

export const PLUGIN_SCENE_STORAGE_MAX_BYTES = PLUGIN_SCENES_MAX_BYTES;
export const PLUGIN_SCENE_STORAGE_MAX_SCENES = 100;
const fail = (code) => { throw new PluginExtensionError(code); };
export function validatePluginSceneRecord(value) {
  if (!value || Object.keys(value).sort().join(',') !== 'revision,scenes,version' || value.version !== 1
    || !Number.isSafeInteger(value.revision) || value.revision < 0 || !value.scenes
    || Object.getPrototypeOf(value.scenes) !== Object.prototype || Object.keys(value.scenes).length > PLUGIN_SCENE_STORAGE_MAX_SCENES) fail('PLUGIN_STORAGE_INVALID');
  for (const [scene, data] of Object.entries(value.scenes)) {
    if (!/^[a-f0-9]{64}$/.test(scene) || !data || Object.getPrototypeOf(data) !== Object.prototype) fail('PLUGIN_STORAGE_INVALID');
    for (const [key, item] of Object.entries(data)) { validatePluginStorageKey(key); copyPluginStorageValue(item); }
    if (Buffer.byteLength(JSON.stringify(data)) > PLUGIN_SCENE_MAX_BYTES) fail('PLUGIN_STORAGE_QUOTA');
  }
  if (Buffer.byteLength(JSON.stringify(value)) > PLUGIN_SCENE_STORAGE_MAX_BYTES) fail('PLUGIN_STORAGE_QUOTA');
  return value;
}
/** Separate opt-in per-chat storage with CAS and technical memory safeguards. */
export function createPluginSceneStorage({ directory = path.join(NEXUSTAVERN_DIR, 'plugins', 'scenes'), authorizeRuntime,
  atomicWrite = writeFileAtomic, packages } = {}) {
  const authorize = (id, token, operation) => {
    if (!authorizeRuntime(id, token).includes(['read', 'export', 'export-page'].includes(operation) ? 'storage.read' : 'storage.write')) fail('PLUGIN_EXTENSION_UNAVAILABLE');
  };
  const validate = validatePluginSceneRecord;
  const assertPath = (file) => {
    let current = path.parse(file).root;
    for (const part of file.slice(current.length).split(path.sep)) {
      current = path.join(current, part);
      try { if (fs.lstatSync(current).isSymbolicLink()) fail('PLUGIN_STORAGE_INVALID'); }
      catch (error) { if (error.code === 'ENOENT') break; throw error; }
    }
  };
  return Object.freeze({
    async removePackage(id, authorize) {
      const file = path.join(directory, `${assertPluginPackageId(id)}.json`);
      return withFileMutation(file, async () => {
        if (authorize() !== true) fail('PLUGIN_EXTENSION_UNAVAILABLE'); assertPath(file);
        if (!fs.existsSync(file)) return;
        assertPath(path.join(directory, '.backups'));
        backupFileSync(file, { force: true, directory: path.join(directory, '.backups') });
        if (authorize() !== true) fail('PLUGIN_EXTENSION_UNAVAILABLE');
        fs.unlinkSync(file);
      });
    },
    exportPackage(id) {
      if (packages?.exportScenes) return packages.exportScenes(id);
      const file = path.join(directory, `${assertPluginPackageId(id)}.json`); assertPath(file);
      if (!fs.existsSync(file)) return { version: 1, revision: 0, scenes: {} };
      if (fs.statSync(file).size > PLUGIN_SCENE_STORAGE_MAX_BYTES) fail('PLUGIN_STORAGE_INVALID');
      return structuredClone(validate(JSON.parse(fs.readFileSync(file, 'utf8'))));
    },
    async execute(id, token, target, raw) {
    if (!raw || Object.getPrototypeOf(raw) !== Object.prototype || !['read', 'write', 'export', 'restore', 'export-page', 'restore-scene', 'delete', 'delete-scene', 'migrate-scene'].includes(raw.operation)
      || Object.keys(raw).some((key) => !['operation', 'key', 'value', 'revision', 'before'].includes(key))
      || !target || Object.getPrototypeOf(target) !== Object.prototype || Object.keys(target).sort().join(',') !== 'cardId,chatFile'
      || typeof target.cardId !== 'string' || !target.cardId || typeof target.chatFile !== 'string' || !target.chatFile
      || /[\\/]/.test(target.cardId + target.chatFile)) fail('PLUGIN_STORAGE_REQUEST_INVALID');
    authorize(id, token, raw.operation);
    const file = path.join(directory, `${assertPluginPackageId(id)}.json`);
    const scene = createHash('sha256').update(JSON.stringify([target.cardId, target.chatFile])).digest('hex');
    const mutate = async (stored) => {
      authorize(id, token, raw.operation);
      let record = stored;
      if (!record) try {
        assertPath(file);
        if (fs.existsSync(file)) {
          if (fs.statSync(file).size > PLUGIN_SCENE_STORAGE_MAX_BYTES) fail('PLUGIN_STORAGE_INVALID');
          record = validate(JSON.parse(fs.readFileSync(file, 'utf8')));
        } else record = { version: 1, revision: 0, scenes: {} };
      } catch (error) { if (error instanceof PluginExtensionError) throw error; fail('PLUGIN_STORAGE_INVALID'); }
      if (raw.operation === 'export') return { revision: record.revision, value: structuredClone(record) };
      if (raw.operation === 'export-page') {
        if (!Number.isSafeInteger(raw.before) || raw.before < 0) fail('PLUGIN_STORAGE_REQUEST_INVALID');
        const entries = Object.entries(record.scenes[scene] ?? {}).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
        if (raw.before > entries.length) fail('PLUGIN_STORAGE_REQUEST_INVALID');
        const values = {}; let index = raw.before;
        while (index < entries.length) {
          const [key, value] = entries[index];
          const next = { ...values, [key]: value };
          if (Buffer.byteLength(JSON.stringify(next)) > PLUGIN_DATA_PAGE_MAX_BYTES) {
            if (index === raw.before) fail('PLUGIN_STORAGE_QUOTA');
            break;
          }
          Object.defineProperty(values, key, { value, enumerable: true }); index += 1;
        }
        return { revision: record.revision, values: structuredClone(values), before: index < entries.length ? index : null };
      }
      validatePluginStorageKey(raw.key ?? (['restore', 'restore-scene', 'delete-scene', 'migrate-scene'].includes(raw.operation) ? 'restore' : null));
      if (raw.operation === 'read') return { revision: record.revision, value: structuredClone(record.scenes[scene]?.[raw.key] ?? null) };
      if (!Number.isSafeInteger(raw.revision) || raw.revision < 0) fail('PLUGIN_STORAGE_REQUEST_INVALID');
      if (raw.revision !== record.revision) fail('PLUGIN_STORAGE_CONFLICT');
      if (record.revision >= Number.MAX_SAFE_INTEGER) fail('PLUGIN_STORAGE_QUOTA');
      let next;
      if (raw.operation === 'delete-scene') { next = structuredClone(record); delete next.scenes[scene]; next.revision += 1; }
      else if (raw.operation === 'delete') { next = structuredClone(record); delete next.scenes[scene]?.[raw.key]; next.revision += 1; }
      else if (raw.operation === 'migrate-scene') {
        if (!Array.isArray(raw.value) || raw.value.length > 32) fail('PLUGIN_STORAGE_REQUEST_INVALID');
        next = structuredClone(record); next.scenes[scene] ??= {};
        for (const operation of raw.value) {
          if (!operation || Object.keys(operation).sort().join(',') !== 'from,to') fail('PLUGIN_STORAGE_REQUEST_INVALID');
          validatePluginStorageKey(operation.from); validatePluginStorageKey(operation.to);
          if (!Object.hasOwn(next.scenes[scene], operation.from) || Object.hasOwn(next.scenes[scene], operation.to)) fail('PLUGIN_STORAGE_CONFLICT');
          Object.defineProperty(next.scenes[scene], operation.to, { value: next.scenes[scene][operation.from], enumerable: true, configurable: true, writable: true });
          delete next.scenes[scene][operation.from];
        }
        next.revision += 1;
      }
      else if (raw.operation === 'restore') next = { ...validate(structuredClone(raw.value)), revision: record.revision + 1 };
      else if (raw.operation === 'restore-scene') {
        if (!raw.value || Object.getPrototypeOf(raw.value) !== Object.prototype) fail('PLUGIN_STORAGE_REQUEST_INVALID');
        next = { ...record, revision: record.revision + 1, scenes: { ...record.scenes, [scene]: structuredClone(raw.value) } };
      }
      else next = { ...record, revision: record.revision + 1, scenes: { ...record.scenes,
        [scene]: { ...record.scenes[scene], [raw.key]: copyPluginStorageValue(raw.value) } } };
      if (Object.keys(next.scenes).length > PLUGIN_SCENE_STORAGE_MAX_SCENES) fail('PLUGIN_STORAGE_QUOTA');
      validate(next); authorize(id, token, raw.operation);
      const result = { revision: next.revision, value: raw.operation === 'write' ? structuredClone(next.scenes[scene][raw.key]) : null };
      if (packages?.runtimeScenes) return { next, result };
      assertPath(directory); fs.mkdirSync(directory, { recursive: true });
      const writer = createSafeFileWriter({ atomicWrite(targetFile, data, options) {
        authorize(id, token, raw.operation); assertPath(targetFile); return atomicWrite(targetFile, data, options);
      } });
      await writer(file, JSON.stringify(next) + '\n', { encoding: 'utf8', mode: 0o600 });
      return result;
    };
    if (packages?.runtimeScenes) return packages.runtimeScenes(id, token, raw.operation, mutate, () => authorize(id, token, raw.operation));
    return withFileMutation(file, () => mutate());
  } });
}