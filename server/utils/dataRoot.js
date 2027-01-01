import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import './testNetworkGuard.js';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const testKey = Symbol.for('nexustavern.test-data-root');
export const isTestProcess = Boolean(process.env.NODE_TEST_CONTEXT);

/** A test child never inherits an owner's configured directory or another child's storage. */
export function resolveUserDataDirectory(root = projectRoot) {
  if (isTestProcess) {
    if (!globalThis[testKey]) {
      const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'nexustavern-test-'));
      const marker = path.join(directory, '.test-owner');
      fs.writeFileSync(marker, String(process.pid), { flag: 'wx' });
      globalThis[testKey] = directory;
      process.once('exit', () => {
        try {
          if (fs.readFileSync(marker, 'utf8') === String(process.pid)) fs.rmSync(directory, { recursive: true, force: true });
        } catch { /* Never delete an unowned directory or mask the test result. */ }
      });
    }
    return globalThis[testKey];
  }
  const configured = process.env.NEXUSTAVERN_DATA_DIR;
  if (configured !== undefined && !configured.trim()) throw new Error('NEXUSTAVERN_DATA_DIR must not be empty.');
  return configured ? path.resolve(root, configured) : path.join(root, 'data', 'default-user');
}