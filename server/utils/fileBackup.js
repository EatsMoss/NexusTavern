import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DEFAULT_USER_DIR } from './paths.js';
import { normalizeFileResource } from './fileMutation.js';

const timestamps = new Map();
export const FILE_BACKUP_THROTTLE_MS = 60_000;
export const MAX_FILE_BACKUPS = 10;

function backupLocation(filename) {
  const relative = path.relative(DEFAULT_USER_DIR, path.resolve(filename));
  return relative && !relative.startsWith('..') && !path.isAbsolute(relative)
    ? path.join(DEFAULT_USER_DIR, 'backups') : path.join(path.dirname(filename), '.backups');
}

/** A required backup fails closed; only this attempt's exclusive partial copy may be removed. */
export function backupFileSync(filename, { force = false, directory = backupLocation(filename) } = {}) {
  let source;
  try { source = fs.readFileSync(filename); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  const key = normalizeFileResource(filename);
  const now = Date.now();
  if (!force && timestamps.has(key) && now - timestamps.get(key) < FILE_BACKUP_THROTTLE_MS) return null;
  const prefix = `safety_${crypto.createHash('sha256').update(key).digest('hex')}_`;
  const backup = path.join(directory, `${prefix}${now}_${crypto.randomUUID()}${path.extname(filename) || '.bin'}`);
  let created = false;
  try {
    fs.mkdirSync(directory, { recursive: true });
    fs.copyFileSync(filename, backup, fs.constants.COPYFILE_EXCL);
    created = true;
    if (!fs.readFileSync(backup).equals(source)) throw new Error('Backup verification failed.');
    const fd = fs.openSync(backup, 'r+');
    try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  } catch (error) {
    if (created || error.code !== 'EEXIST') { try { fs.unlinkSync(backup); } catch { /* Preserve unrelated backups. */ } }
    throw new Error('Required backup failed. Original file was not changed.', { cause: error });
  }
  timestamps.delete(key);
  timestamps.set(key, now);
  while (timestamps.size > 1024) timestamps.delete(timestamps.keys().next().value);
  try {
    const latest = path.basename(backup);
    const entries = fs.readdirSync(directory).filter((name) => name.startsWith(prefix))
      .sort((a, b) => Number(b === latest) - Number(a === latest) || b.localeCompare(a));
    for (const name of entries.slice(MAX_FILE_BACKUPS)) fs.unlinkSync(path.join(directory, name));
  } catch { /* A completed safety copy remains valid if rotation fails. */ }
  return backup;
}