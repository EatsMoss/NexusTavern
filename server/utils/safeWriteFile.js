import writeFileAtomic from 'write-file-atomic';
import { withFileMutation } from './fileMutation.js';
import { assertStoredFileReadable, validateJsonlText, StoredDataError } from './storedJson.js';
import { backupFileSync } from './fileBackup.js';

const isContention = (error) => ['EPERM', 'EACCES', 'EBUSY'].includes(error?.code);
const isDisposableCache = (filename) => /[\\/](?:thumbnails|lore-index)[\\/]|[\\/]index-cache\.json$/i.test(filename);

/** Injectable atomic primitive supports deterministic filesystem-failure regressions. */
export function createSafeFileWriter({ atomicWrite = writeFileAtomic, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) } = {}) {
  return function write(filename, data, options = 'utf8') {
    return withFileMutation(filename, async () => {
      if (!isDisposableCache(filename)) {
        assertStoredFileReadable(filename);
        backupFileSync(filename);
      }
      const delays = [25, 60, 130, 240];
      for (let attempt = 0; ; attempt += 1) {
        try {
          await atomicWrite(filename, data, typeof options === 'object' ? { ...options } : options);
          return;
        } catch (error) {
          if (!isContention(error) || attempt === delays.length) throw error;
          await sleep(delays[attempt]);
        }
      }
    });
  };
}

/** No direct-write fallback: persistent rename contention must leave the original intact. */
export const safeWriteFileAtomic = createSafeFileWriter();

/** Explicit recovery preserves even an invalid original before atomically replacing it. */
export function restoreStoredFileAtomic(filename, data) {
  return withFileMutation(filename, async () => {
    const text = Buffer.isBuffer(data) ? data.toString('utf8') : String(data);
    if (/\.jsonl$/i.test(filename)) validateJsonlText(text);
    else if (/\.json$/i.test(filename)) {
      try { JSON.parse(text); } catch { throw new StoredDataError('recovery JSON'); }
    }
    const backup = backupFileSync(filename, { force: true });
    await writeFileAtomic(filename, data, 'utf8');
    return { backup };
  });
}

/** Startup-only synchronous writes retain the same corruption and backup guarantees. */
export function safeWriteFileAtomicSync(filename, data, options = 'utf8') {
  assertStoredFileReadable(filename);
  backupFileSync(filename);
  writeFileAtomic.sync(filename, data, options);
}
