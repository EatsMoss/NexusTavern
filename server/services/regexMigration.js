import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_USER_DIR } from '../utils/paths.js';
import { withFileMutations } from '../utils/fileMutation.js';
import { backupFileSync } from '../utils/fileBackup.js';
import { listCharacterCards, getFullCharacterCard } from './cardStore.js';
import { listCategoryPresets, getPresetByName } from './presetStore.js';
import { readSession, saveSession } from './sessionStore.js';
import {
  readRegexMeta, writeRegexMeta, readGlobalRegexFromSettings, saveGlobalRegexScripts,
  saveCardRegexScripts, savePresetRegexScripts,
} from './regexStore.js';
import { normalizeRegexScript } from '../../src/core/regex/regexEngine.js';
import { normalizeRegexBinding } from '../../src/core/regex/regexBindings.js';

/** Stable source/content identities make recovery after interrupted cleanup idempotent. */
export function buildRegexMigrationPlan(scripts, meta, sources) {
  const nextScripts = [...scripts];
  const nextMeta = structuredClone(meta);
  nextMeta.version = 2;
  nextMeta.bindings ||= {};
  nextMeta.scopes ||= {};
  nextMeta.scopes.global ||= { folders: [], assignments: {} };
  const global = nextMeta.scopes.global;
  const ids = new Set(nextScripts.map((script) => script.id));
  for (const source of sources) {
    const oldFolders = nextMeta.scopes[source.key];
    for (const raw of source.scripts) {
      const normalized = { ...raw, ...normalizeRegexScript({ ...raw, id: raw.id || 'legacy' }) };
      const id = `migrated-${crypto.createHash('sha256')
        .update(JSON.stringify([source.key, normalized])).digest('hex')}`;
      if (!ids.has(id)) {
        nextScripts.push({ ...normalized, id });
        ids.add(id);
        nextMeta.bindings[id] = normalizeRegexBinding({ [source.type]: [source.target] });
      }
      const folderId = oldFolders?.assignments?.[raw.id];
      const folder = oldFolders?.folders?.find((entry) => entry.id === folderId);
      if (folder) {
        const migratedFolderId = `migrated-folder-${crypto.createHash('sha256')
          .update(JSON.stringify([source.key, folder.id])).digest('hex')}`;
        if (!global.folders.some((entry) => entry.id === migratedFolderId)) {
          global.folders.push({ id: migratedFolderId, name: folder.name });
        }
        global.assignments[id] = migratedFolderId;
      }
    }
  }
  return { scripts: nextScripts, meta: nextMeta };
}

export async function migrateLegacyRegexRules() {
  if (readRegexMeta()?.legacyMigrationCompleted === true) return;
  const resources = ['settings.json', '.nexustavern/regex-meta.json', '.nexustavern/session.json']
    .map((name) => path.join(DEFAULT_USER_DIR, name));
  for (const subdirectory of ['characters', 'OpenAI Settings']) {
    const directory = path.join(DEFAULT_USER_DIR, subdirectory);
    if (!fs.existsSync(directory)) continue;
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (entry.isFile() && /\.(png|json|settings)$/i.test(entry.name)) resources.push(path.join(directory, entry.name));
    }
  }
  return withFileMutations(resources, async () => {
  const currentMeta = readRegexMeta();
  if (currentMeta?.legacyMigrationCompleted === true) return;
  const sources = [];
  for (const summary of await listCharacterCards()) {
    const card = getFullCharacterCard(summary.avatar);
    const scripts = card?.extensions?.regex_scripts;
    if (Array.isArray(scripts) && scripts.length) {
      sources.push({ key: `card:${summary.avatar}`, type: 'characters', target: summary.avatar,
        resource: path.join(DEFAULT_USER_DIR, 'characters', summary.avatar),
        scripts, clean: () => saveCardRegexScripts(summary.avatar, []) });
    }
  }
  for (const summary of listCategoryPresets('openai').presets) {
    const scripts = getPresetByName('openai', summary.name)?.data?.extensions?.regex_scripts;
    if (Array.isArray(scripts) && scripts.length) {
      sources.push({ key: `preset:${summary.name}`, type: 'presets', target: summary.name,
        resource: path.join(DEFAULT_USER_DIR, 'OpenAI Settings', summary.fileName),
        scripts, clean: () => savePresetRegexScripts(summary.name, []) });
    }
  }
  const draft = readSession().presetDraft;
  const draftScripts = draft?.category === 'openai' ? draft.data?.extensions?.regex_scripts : null;
  if (Array.isArray(draftScripts) && draftScripts.length) {
    sources.push({ key: `preset:${draft.presetName}`, type: 'presets', target: draft.presetName,
      resource: path.join(DEFAULT_USER_DIR, '.nexustavern/session.json'),
      scripts: draftScripts,
      clean: () => saveSession({ presetDraft: { ...draft, data: { ...draft.data,
        extensions: { ...draft.data.extensions, regex_scripts: [] } } } }) });
  }
  if (!sources.length) {
    await writeRegexMeta({ ...currentMeta, legacyMigrationCompleted: true });
    return;
  }
  // Verify all mandatory backups before the first migration write.
  for (const resource of new Set([...resources.slice(0, 3), ...sources.map((source) => source.resource)])) {
    backupFileSync(resource, { force: true });
  }
  const plan = buildRegexMigrationPlan(readGlobalRegexFromSettings().globalScripts, currentMeta, sources);
  // Persist binding metadata first: a failed list write cannot accidentally make migrated rules global.
  await writeRegexMeta(plan.meta);
  await saveGlobalRegexScripts(plan.scripts);
  for (const source of sources) await source.clean();
  await writeRegexMeta({ ...plan.meta, legacyMigrationCompleted: true });
  });
}