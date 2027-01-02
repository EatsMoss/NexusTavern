import { Worker } from 'node:worker_threads';
import { normalizeRegexScript } from '../../src/core/regex/regexEngine.js';

const WORKER_URL = new URL('./regexWorker.js', import.meta.url);

export const REGEX_BACKEND_LIMITS = Object.freeze({
  MAX_MESSAGES: 2000,
  MAX_SCRIPTS: 200,
  MAX_TOTAL_CHARS: 5_000_000,
  DEFAULT_TIMEOUT_MS: 2500,
  MIN_TIMEOUT_MS: 100,
  MAX_TIMEOUT_MS: 10000,
});

let activeWorker = null;
let nextTaskId = 1;
let inFlightTask = null;
const pendingQueue = [];

function clampTimeout(raw) {
  const num = Number(raw);
  if (!Number.isFinite(num)) return REGEX_BACKEND_LIMITS.DEFAULT_TIMEOUT_MS;
  return Math.min(
    REGEX_BACKEND_LIMITS.MAX_TIMEOUT_MS,
    Math.max(REGEX_BACKEND_LIMITS.MIN_TIMEOUT_MS, Math.floor(num)),
  );
}

function destroyWorker() {
  if (!activeWorker) return;
  const w = activeWorker;
  activeWorker = null;
  w.removeAllListeners();
  w.terminate().catch(() => {});
}

function ensureWorker() {
  if (activeWorker) return activeWorker;
  const worker = new Worker(WORKER_URL);
  worker.unref();

  worker.on('message', (msg) => {
    if (!inFlightTask || msg?.id !== inFlightTask.id) return;
    const task = inFlightTask;
    inFlightTask = null;
    clearTimeout(task.timer);

    if (msg.ok) {
      task.resolve(msg.result);
    } else {
      task.reject(new Error(msg.error || 'Backend regex worker error'));
    }
    pumpQueue();
  });

  worker.on('error', (err) => {
    destroyWorker();
    if (inFlightTask) {
      const task = inFlightTask;
      inFlightTask = null;
      clearTimeout(task.timer);
      task.reject(err instanceof Error ? err : new Error(String(err || 'Regex worker crashed')));
    }
    pumpQueue();
  });

  worker.on('exit', (code) => {
    if (activeWorker === worker) {
      activeWorker = null;
    }
    if (inFlightTask) {
      const task = inFlightTask;
      inFlightTask = null;
      clearTimeout(task.timer);
      task.reject(new Error(`Regex worker exited unexpectedly (code ${code})`));
    }
    pumpQueue();
  });

  activeWorker = worker;
  return worker;
}

function pumpQueue() {
  if (inFlightTask || pendingQueue.length === 0) return;
  const task = pendingQueue.shift();
  const worker = ensureWorker();

  inFlightTask = task;
  task.timer = setTimeout(() => {
    if (inFlightTask !== task) return;
    inFlightTask = null;
    destroyWorker();
    const timeoutErr = new Error(
      `Backend regex execution timed out after ${task.timeoutMs}ms (possible catastrophic backtracking or oversized input)`,
    );
    timeoutErr.code = 'REGEX_TIMEOUT';
    timeoutErr.status = 408;
    task.reject(timeoutErr);
    pumpQueue();
  }, task.timeoutMs);

  worker.postMessage({
    id: task.id,
    mode: task.mode,
    payload: task.payload,
  });
}

function enqueueWorkerTask(mode, payload, timeoutMs) {
  const safeTimeout = clampTimeout(timeoutMs);
  return new Promise((resolve, reject) => {
    pendingQueue.push({
      id: nextTaskId++,
      mode,
      payload,
      timeoutMs: safeTimeout,
      timer: null,
      resolve,
      reject,
    });
    pumpQueue();
  });
}

function validateBatchInput(messages, scripts) {
  if (!Array.isArray(messages)) {
    const err = new Error('`messages` must be an array');
    err.status = 400;
    throw err;
  }
  if (messages.length > REGEX_BACKEND_LIMITS.MAX_MESSAGES) {
    const err = new Error(
      `Too many messages in batch (${messages.length} > ${REGEX_BACKEND_LIMITS.MAX_MESSAGES})`,
    );
    err.status = 413;
    throw err;
  }
  if (!Array.isArray(scripts)) {
    const err = new Error('`scripts` must be an array');
    err.status = 400;
    throw err;
  }
  if (scripts.length > REGEX_BACKEND_LIMITS.MAX_SCRIPTS) {
    const err = new Error(
      `Too many regex scripts (${scripts.length} > ${REGEX_BACKEND_LIMITS.MAX_SCRIPTS})`,
    );
    err.status = 413;
    throw err;
  }

  let totalChars = 0;
  for (let i = 0; i < messages.length; i += 1) {
    const item = messages[i];
    if (typeof item === 'string') {
      totalChars += item.length;
    } else if (item && typeof item === 'object') {
      totalChars += String(item.text ?? '').length;
      if (item.reasoning !== undefined && item.reasoning !== null) {
        totalChars += String(item.reasoning).length;
      }
    }
    if (totalChars > REGEX_BACKEND_LIMITS.MAX_TOTAL_CHARS) {
      const err = new Error(
        `Batch text payload exceeds limit (${REGEX_BACKEND_LIMITS.MAX_TOTAL_CHARS} chars)`,
      );
      err.status = 413;
      throw err;
    }
  }
}

/**
 * Executes a batch of messages against regex scripts inside a dedicated worker thread
 * with strict timeout protection and depth (`minDepth` / `maxDepth`) support.
 */
export async function executeRegexBatchOnBackend({
  messages = [],
  scripts = [],
  charName = 'Character',
  userName = 'User',
  isMarkdown = true,
  isPrompt = false,
  isPermanent = false,
  isStreaming = false,
  isEdit = false,
  timeoutMs = REGEX_BACKEND_LIMITS.DEFAULT_TIMEOUT_MS,
} = {}) {
  validateBatchInput(messages, scripts);
  const normalizedScripts = scripts.map((s) => normalizeRegexScript(s));
  if (messages.length === 0) {
    return { results: [], executedOn: 'backend', elapsedMs: 0 };
  }
  return enqueueWorkerTask(
    'batch',
    {
      messages,
      scripts: normalizedScripts,
      charName,
      userName,
      isMarkdown,
      isPrompt,
      isPermanent,
      isStreaming,
      isEdit,
    },
    timeoutMs,
  );
}

/**
 * Debugs a single regex script against sample text (with optional message depth)
 * inside the isolated backend worker thread.
 */
export async function debugRegexOnBackend({
  script = {},
  text = '',
  charName = 'Character',
  userName = 'User',
  depth = null,
  placement = null,
  maxMatches = 200,
  timeoutMs = REGEX_BACKEND_LIMITS.DEFAULT_TIMEOUT_MS,
} = {}) {
  const sample = String(text ?? '');
  if (sample.length > REGEX_BACKEND_LIMITS.MAX_TOTAL_CHARS) {
    const err = new Error('Sample text exceeds backend limit');
    err.status = 413;
    throw err;
  }
  return enqueueWorkerTask(
    'debug',
    {
      script: normalizeRegexScript(script),
      text: sample,
      charName,
      userName,
      depth,
      placement,
      maxMatches,
    },
    timeoutMs,
  );
}

export function shutdownRegexWorker() {
  while (pendingQueue.length > 0) {
    const task = pendingQueue.shift();
    task.reject(new Error('Regex worker shut down'));
  }
  if (inFlightTask) {
    clearTimeout(inFlightTask.timer);
    inFlightTask.reject(new Error('Regex worker shut down'));
    inFlightTask = null;
  }
  destroyWorker();
}
