import { errorPayload } from '../../src/core/api/apiErrors.js';

function invalid(message) {
  return Object.assign(new Error(message), { status: 400, code: 'INVALID_REQUEST' });
}

export function assertFilename(value, field = 'filename') {
  if (typeof value !== 'string' || !value.trim() || value.length > 240 ||
    /[\\/<>:"|?*\x00-\x1f]/.test(value) || value === '.' || value === '..' || /[. ]$/.test(value) ||
    /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(value)) {
    throw invalid(`Invalid ${field}. Use a plain filename, not a path.`);
  }
}

const filenames = new Set(['file', 'fileName', 'filename', 'chatFileName', 'characterAvatar', 'avatar', 'rootFile', 'activeChatFile']);
const integers = new Map([['limit', [1, 1000]], ['offset', [0, 1_000_000]], ['beforeIndex', [0, 1_000_000]],
  ['afterIndex', [0, 1_000_000]], ['messageIndex', [0, 1_000_000]], ['swipeId', [0, 1_000_000]],
  ['variantIndex', [0, 1_000_000]], ['afterSeq', [0, 1_000_000]], ['greetingIndex', [0, 1_000_000]],
  ['upToMessageIndex', [0, 1_000_000]],
  ['targetPort', [1, 65535]]]);
const booleans = new Set(['isGroup', 'persist', 'dryRun', 'rotateToken']);

function checkFields(data, query = false) {
  for (const [key, value] of Object.entries(data || {})) {
    if (value === null || value === '' && filenames.has(key)) continue;
    if (filenames.has(key)) assertFilename(value, key);
    if (integers.has(key)) {
      const number = query && typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
      const [min, max] = integers.get(key);
      if (!Number.isSafeInteger(number) || number < min || number > max) throw invalid(`Invalid ${key}: expected an integer from ${min} to ${max}.`);
    }
    if (booleans.has(key) && !(typeof value === 'boolean' || query && ['true', 'false'].includes(value))) throw invalid(`Invalid ${key}: expected a boolean.`);
    if (key === 'requestId' && (typeof value !== 'string' || !/^[\w.-]{1,160}$/.test(value))) throw invalid('Invalid requestId.');
    if (['files', 'filesToDelete', 'filenames'].includes(key)) {
      if (!Array.isArray(value) || value.length > 1000) throw invalid(`Invalid ${key}: expected a bounded filename array.`);
      value.forEach((name) => assertFilename(name, key));
    }
    if (key === 'indices' && (!Array.isArray(value) || value.length > 1000 || value.some((n) => !Number.isSafeInteger(n) || n < 0))) throw invalid('Invalid indices.');
  }
}

export function validateApiRequest(req, _res, next) {
  try {
    // A request admitted before shutdown may only finish parsing its body later.
    if (req.shutdownSignal?.aborted) throw Object.assign(new Error('The server is shutting down.'), { status: 503 });
    if (req.body !== undefined && (!req.body || typeof req.body !== 'object' || Array.isArray(req.body))) throw invalid('Expected a JSON object.');
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) &&
      (Number(req.headers['content-length']) > 0 || req.headers['transfer-encoding']) && !req.is('application/json')) throw Object.assign(invalid('Use application/json.'), { status: 415 });
    checkFields(req.body);
    checkFields(req.query, true);
    if (/^\/hub\/generate\/?$/i.test(req.path) && req.body?.mode !== undefined &&
      !['reply', 'swipe', 'continue', 'image_swipe'].includes(req.body.mode)) throw invalid('Invalid generation mode.');
    const parts = req.path.split('/').filter(Boolean).map((part) => decodeURIComponent(part));
    if (parts[0]) parts[0] = parts[0].toLowerCase();
    if (['chats', 'characters', 'personas'].includes(parts[0]) && parts[1]) assertFilename(parts[1], 'resource');
    // Batch deletion is a named POST route, not a message index.
    const isBatchDeletion = req.method === 'POST' && parts.length === 4 && parts[3]?.toLowerCase() === 'delete-batch';
    if (parts[0] === 'chats' && parts[2]?.toLowerCase() === 'messages' && parts[3] && !isBatchDeletion &&
      (!/^\d+$/.test(parts[3]) || Number(parts[3]) > 1_000_000)) throw invalid('Invalid message index.');
    next();
  } catch (error) { next(error); }
}

/** Bound ordinary requests, but not uploads/generation or live SSE response lifetimes. */
export function requestDeadline(timeoutMs) {
  return (req, res, next) => {
    if (!/^\/api(?:\/|$)/i.test(req.path) || /\/(?:generate|stream|import|attachments|upload)(?:\/|$)/i.test(req.path)) return next();
    const controller = new AbortController();
    req.operationSignal = controller.signal;
    const timer = setTimeout(() => {
      controller.abort();
      if (!res.headersSent) res.status(504).json(errorPayload(504));
    }, timeoutMs);
    const cleanup = () => { clearTimeout(timer); controller.abort(); res.off('finish', cleanup); res.off('close', cleanup); };
    res.on('finish', cleanup);
    res.on('close', cleanup);
    next();
  };
}