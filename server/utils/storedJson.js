import fs from 'node:fs';

export class StoredDataError extends Error {
  constructor(kind, line) {
    super(line ? `Stored JSONL is invalid at line ${line}. Original file was not changed.` : `Stored ${kind} is unreadable or invalid. Original file was not changed.`);
    this.code = 'STORED_DATA_INVALID';
    this.status = 409;
    if (line) this.line = line;
  }
}

/** Route-local catches retain storage diagnostics instead of flattening them into 400/500. */
export function respondStoredDataError(error, response) {
  if (error?.code !== 'STORED_DATA_INVALID') return false;
  response.status(409).json({ ok: false, code: error.code, error: error.message,
    ...(error.line ? { line: error.line } : {}) });
  return true;
}

/** Only ENOENT permits defaults. Never include source text or a parser's raw message. */
export function readStoredJson(filename, fallback = {}, { object = true } = {}) {
  let text;
  try { text = fs.readFileSync(filename, 'utf8'); }
  catch (error) {
    if (error.code === 'ENOENT') return typeof fallback === 'function' ? fallback() : structuredClone(fallback);
    throw new StoredDataError('JSON');
  }
  try {
    const parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
    if (object && (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))) throw new Error();
    return parsed;
  } catch { throw new StoredDataError('JSON'); }
}

/** Parse once while retaining physical line indexes and sanitized storage diagnostics. */
export function* parseJsonlRecords(text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    if (!lines[index].trim()) continue;
    try {
      const value = JSON.parse(lines[index]);
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
      yield { index, value };
    } catch { throw new StoredDataError('JSONL', index + 1); }
  }
}

export function validateJsonlText(text) {
  for (const _record of parseJsonlRecords(text)) { /* Validation need not retain parsed messages. */ }
}

/** Defense in depth for callers that attempt to overwrite a damaged snapshot. */
export function assertStoredFileReadable(filename) {
  if (/\.json$/i.test(filename)) readStoredJson(filename, {}, { object: false });
  else if (/\.jsonl$/i.test(filename)) {
    let text;
    try { text = fs.readFileSync(filename, 'utf8'); }
    catch (error) { if (error.code === 'ENOENT') return; throw new StoredDataError('JSONL'); }
    validateJsonlText(text);
  }
}