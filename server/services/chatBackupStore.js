import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { normalizeFileResource } from '../utils/fileMutation.js';

const BACKUP_THROTTLE_MS = 60 * 1000;
const MAX_BACKUPS_PER_PREFIX = 10;
const MAX_TRACKED_CHAT_FILES = 1024;
const MAX_PENDING_BACKUPS = 32;

/** Bounded backup queue: callers await the copy before changing the source chat. */
export function createChatBackupStore({ directory, io = fs, now = Date.now } = {}) {
  const timestamps = new Map();
  const pending = new Map();
  let queue = Promise.resolve();

  async function rotate(prefix, latestPath) {
    const entries = await io.readdir(directory, { withFileTypes: true });
    const backups = [];
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.startsWith(prefix) || !entry.name.endsWith('.jsonl')) continue;
      const fullPath = path.join(directory, entry.name);
      const stat = await io.stat(fullPath);
      backups.push({ fullPath, mtimeMs: stat.mtimeMs });
    }
    backups.sort((a, b) => Number(b.fullPath === latestPath) - Number(a.fullPath === latestPath) || b.mtimeMs - a.mtimeMs);
    for (const backup of backups.slice(MAX_BACKUPS_PER_PREFIX)) {
      await io.unlink(backup.fullPath);
    }
  }

  async function copy(filePath, chatFolder, force) {
    const timestamp = now();
    const lastBackup = timestamps.get(filePath);
    if (!force && lastBackup !== undefined && timestamp - lastBackup < BACKUP_THROTTLE_MS) return null;
    const safeFolder = String(chatFolder || 'chat').replace(/[^a-zA-Z0-9_-]/g, '_').toLowerCase();
    const prefix = `chat_${safeFolder}_${crypto.createHash('sha256').update(filePath).digest('hex')}_`;
    // Exclusive, unique destinations preserve forced snapshots taken in the same second.
    const stamp = new Date(timestamp).toISOString().replace(/[:.]/g, '-');
    const backupName = `${prefix}${stamp}_${crypto.randomUUID()}.jsonl`;
    const backupPath = path.join(directory, backupName);
    try {
      await io.mkdir(directory, { recursive: true });
      const source = await io.readFile(filePath);
      await io.copyFile(filePath, backupPath, constants.COPYFILE_EXCL);
      if (!(await io.readFile(backupPath)).equals(source)) throw new Error('Backup verification failed.');
      const handle = await io.open(backupPath, 'r+');
      try { await handle.sync(); } finally { await handle.close(); }
    } catch (cause) {
      // Remove only this operation's partial destination, never an existing backup.
      if (cause.code !== 'EEXIST') await io.unlink(backupPath).catch(() => {});
      throw new Error('Failed to create chat backup. Chat was not changed.', { cause });
    }
    timestamps.delete(filePath);
    timestamps.set(filePath, timestamp);
    while (timestamps.size > MAX_TRACKED_CHAT_FILES) timestamps.delete(timestamps.keys().next().value);
    // Rotation is best effort: its failure must not discard an already completed safety copy.
    await rotate(prefix, backupPath).catch(() => {});
    return backupName;
  }

  return {
    ensure(filePath, chatFolder, force = false) {
      const key = normalizeFileResource(filePath);
      const existing = pending.get(key);
      if (existing && (!force || existing.force)) return existing.operation;
      if (pending.size >= MAX_PENDING_BACKUPS) {
        return Promise.reject(new Error('Chat backup queue is full. Chat was not changed; please retry.'));
      }
      const operation = queue.then(() => copy(key, chatFolder, force)).finally(() => {
        if (pending.get(key)?.operation === operation) pending.delete(key);
      });
      const settled = operation.then(() => undefined, () => undefined);
      queue = settled;
      pending.set(key, { operation, force });
      return operation;
    },
    clearTimestamp(filePath) {
      if (filePath) timestamps.delete(normalizeFileResource(filePath));
    },
    clearTimestamps() {
      timestamps.clear();
    },
  };
}