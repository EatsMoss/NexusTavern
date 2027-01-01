import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { exportAllWorldBooksZip } from '../server/services/worldExport.js';
import { extractZipEntries } from '../server/utils/zipBuilder.js';

test('lorebook ZIP preserves original JSON bytes, Unicode names and all extension data', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-world-export-'));
  try {
    const books = {
      'Мир.json': JSON.stringify({ entries: { 0: { content: 'Lore', custom: true } },
        extensions: { nexustavern: { coverImage: 'data:image/webp;base64,abc', libraryFolder: 'Fantasy' }, other: { untouched: true } } }, null, 2),
      'Another.JSON': '{"entries":{}}\n',
    };
    for (const [name, data] of Object.entries(books)) fs.writeFileSync(path.join(directory, name), data);
    fs.writeFileSync(path.join(directory, 'ignored.txt'), 'Not a lorebook');
    fs.mkdirSync(path.join(directory, 'nested.json'));
    const archive = exportAllWorldBooksZip(directory);
    assert.equal(archive.count, 2);
    assert.equal(archive.fileName, 'lorebooks.zip');
    const entries = extractZipEntries(archive.buffer);
    assert.equal(entries.length, 2);
    for (const entry of entries) assert.equal(entry.buffer.toString('utf8'), books[entry.fileName]);
    assert.equal(fs.readFileSync(path.join(directory, 'Мир.json'), 'utf8'), books['Мир.json']);
    assert.equal(exportAllWorldBooksZip(path.join(directory, 'missing')).count, 0);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});