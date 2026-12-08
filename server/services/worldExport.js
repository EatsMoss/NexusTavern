import fs from 'node:fs';
import path from 'node:path';
import { WORLDS_DIR } from './worldBindingsStore.js';
import { buildZipBuffer } from '../utils/zipBuilder.js';

/** Packs original lorebook files without altering their data or extension fields. */
export function exportAllWorldBooksZip(directory = WORLDS_DIR) {
  const files = fs.existsSync(directory)
    ? fs.readdirSync(directory, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.json'))
      .sort((a, b) => a.name.localeCompare(b.name))
    : [];
  const entries = files.map((entry) => ({
    fileName: entry.name,
    buffer: fs.readFileSync(path.join(directory, entry.name)),
    compress: true,
  }));
  return { fileName: 'lorebooks.zip', count: entries.length, buffer: buildZipBuffer(entries) };
}