import { validatePluginStorageRecord, copyPluginStorageValue, validatePluginStorageKey } from '../../src/core/plugins/storageContracts.js';
import { PluginPackageError } from '../../src/core/plugins/packageContracts.js';
import { validatePluginSceneRecord } from './pluginSceneStorage.js';

/** Deliberately non-executable migrations of one plugin's bounded global key/value namespace. */
export function migratePluginPackageData(record, from, descriptor, validateRecord = validatePluginStorageRecord) {
  let current = validateRecord(record);
  if (descriptor.dataVersion < from) throw new PluginPackageError('PLUGIN_PACKAGE_MIGRATION');
  const seen = new Set();
  for (const migration of descriptor.migrations) {
    if (!migration || !['from,operations,to', 'from,operations,sceneOperations,to'].includes(Object.keys(migration).sort().join(','))
      || !Number.isSafeInteger(migration.from) || migration.to !== migration.from + 1 || seen.has(migration.from)
      || !Array.isArray(migration.operations) || migration.operations.length > 32
      || migration.sceneOperations !== undefined && (!Array.isArray(migration.sceneOperations) || migration.sceneOperations.length > 32)) throw new PluginPackageError('PLUGIN_PACKAGE_MIGRATION');
    seen.add(migration.from);
    for (const operation of [...migration.operations, ...(migration.sceneOperations ?? [])]) {
      if (!operation || !['rename', 'default', 'remove'].includes(operation.op)) throw new PluginPackageError('PLUGIN_PACKAGE_MIGRATION');
      validatePluginStorageKey(operation.key);
      if (operation.op === 'rename') validatePluginStorageKey(operation.to);
      if (operation.op === 'default') copyPluginStorageValue(operation.value);
      const keys = operation.op === 'rename' ? 'key,op,to' : operation.op === 'default' ? 'key,op,value' : 'key,op';
      if (Object.keys(operation).sort().join(',') !== keys) throw new PluginPackageError('PLUGIN_PACKAGE_MIGRATION');
    }
  }
  while (from < descriptor.dataVersion) {
    const migration = descriptor.migrations.find((item) => item.from === from);
    if (!migration) throw new PluginPackageError('PLUGIN_PACKAGE_MIGRATION');
    const values = structuredClone(current.values);
    for (const operation of migration.operations) {
      if (operation.op === 'remove') delete values[operation.key];
      if (operation.op === 'default' && !Object.hasOwn(values, operation.key)) values[operation.key] = copyPluginStorageValue(operation.value);
      if (operation.op === 'rename' && Object.hasOwn(values, operation.key)) {
        if (Object.hasOwn(values, operation.to)) throw new PluginPackageError('PLUGIN_PACKAGE_MIGRATION');
        values[operation.to] = values[operation.key]; delete values[operation.key];
      }
    }
    current = validateRecord({ ...current, revision: current.revision + 1, values }); from += 1;
  }
  return current;
}

/** Apply the same bounded, non-executable vocabulary independently to every scene. */
export function migratePluginPackageScenes(record, from, descriptor) {
  validatePluginSceneRecord(record);
  const migrations = descriptor.migrations.map((step) => ({ from: step.from, to: step.to, operations: step.sceneOperations ?? [] }));
  const sceneDescriptor = { ...descriptor, migrations };
  // Validate the chain even when the package has no saved scenes.
  migratePluginPackageData({ schemaVersion: 1, revision: 0, values: {} }, from, sceneDescriptor);
  const scenes = {};
  const validateScene = (value) => {
    validatePluginSceneRecord({ version: 1, revision: value.revision, scenes: { ['0'.repeat(64)]: value.values } });
    return structuredClone(value);
  };
  for (const [id, values] of Object.entries(record.scenes)) {
    scenes[id] = migratePluginPackageData({ schemaVersion: 1, revision: 0, values }, from, sceneDescriptor, validateScene).values;
  }
  return validatePluginSceneRecord({ version: 1, revision: record.revision + descriptor.dataVersion - from, scenes });
}
