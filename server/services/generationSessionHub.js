import { encryptJsonPayload } from '../utils/auth.js';

const COMPLETED_SESSION_TTL_MS = 60_000;
const ORPHAN_STREAM_GRACE_MS = 25_000;

const activeGenerationControllers = new Map();
const generationSessions = new Map();

export async function shutdownGenerationSessions() {
  const sessions = [...generationSessions.values()];
  for (const session of sessions) session.abortCtrl.abort();
  await Promise.allSettled(sessions.filter((session) => session.work).map((session) => session.work));
  for (const session of sessions) {
    finalizeGenerationSession(session);
    cleanupGenerationSession(session.requestId);
  }
}

export function cleanupGenerationSession(requestId) {
  const session = generationSessions.get(requestId);
  if (!session) return;
  if (session.ttlTimer) clearTimeout(session.ttlTimer);
  if (session.orphanTimer) clearTimeout(session.orphanTimer);
  generationSessions.delete(requestId);
  activeGenerationControllers.delete(requestId);
}

function scheduleOrphanCheck(session) {
  if (session.finished || session.subscribers.size > 0) return;
  if (session.orphanTimer) clearTimeout(session.orphanTimer);
  session.orphanTimer = setTimeout(() => {
    session.orphanTimer = null;
    if (!session.finished && session.subscribers.size === 0) {
      session.abortCtrl.abort();
    }
  }, session.orphanGraceMs);
}

export function createOrGetGenerationSession(
  requestId,
  { orphanGraceMs = ORPHAN_STREAM_GRACE_MS, completedTtlMs = COMPLETED_SESSION_TTL_MS } = {},
) {
  const existing = generationSessions.get(requestId);
  if (existing) {
    return { session: existing, isNew: false };
  }

  const abortCtrl = new AbortController();
  const session = {
    requestId,
    abortCtrl,
    events: [],
    nextSeq: 1,
    finished: false,
    subscribers: new Set(),
    orphanGraceMs,
    completedTtlMs,
    orphanTimer: null,
    ttlTimer: null,
  };

  generationSessions.set(requestId, session);
  activeGenerationControllers.set(requestId, abortCtrl);
  return { session, isNew: true };
}

export function getGenerationSession(requestId) {
  return requestId ? generationSessions.get(requestId) || null : null;
}

export function pushGenerationEvent(session, payload) {
  const seq = session.nextSeq;
  session.nextSeq += 1;
  const enriched = { ...payload, _seq: seq };
  session.events.push(enriched);
  for (const sendFn of session.subscribers) {
    try {
      sendFn(enriched);
    } catch {
      // subscriber cleanup handled on close
    }
  }
  return enriched;
}

export function finalizeGenerationSession(session) {
  if (!session || session.finished) return;
  session.finished = true;
  activeGenerationControllers.delete(session.requestId);
  if (session.orphanTimer) {
    clearTimeout(session.orphanTimer);
    session.orphanTimer = null;
  }
  for (const sendFn of [...session.subscribers]) {
    try {
      sendFn(null);
    } catch {
      // ignore
    }
  }
  session.subscribers.clear();
  session.ttlTimer = setTimeout(() => {
    cleanupGenerationSession(session.requestId);
  }, session.completedTtlMs);
}

export function abortGenerationByRequestId(requestId = '') {
  let stoppedCount = 0;
  if (requestId) {
    const ctrl = activeGenerationControllers.get(requestId);
    if (ctrl) {
      ctrl.abort();
      activeGenerationControllers.delete(requestId);
      stoppedCount = 1;
    }
    return stoppedCount;
  }

  for (const [id, ctrl] of activeGenerationControllers.entries()) {
    ctrl.abort();
    activeGenerationControllers.delete(id);
    stoppedCount += 1;
  }
  return stoppedCount;
}

export function attachResponseToGenerationSession(req, res, session, afterSeq = 0) {
  const useE2EE = req.headers['x-bb-e2ee'] === '1';
  const allowE2eeComp = req.headers['x-bb-e2ee-comp'] === 'gzip';

  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }

  const writeSseObj = (eventObj) => {
    if (res.writableEnded || res.destroyed) return;
    try {
      const wireObj = useE2EE
        ? encryptJsonPayload(eventObj, { allowCompression: allowE2eeComp })
        : eventObj;
      res.write(`data: ${JSON.stringify(wireObj)}\n\n`);
    } catch {
      // socket closed mid-write; cleanup runs on close/error
    }
  };

  const minSeq = Number(afterSeq) || 0;
  for (let i = 0; i < session.events.length; i += 1) {
    const evt = session.events[i];
    if (evt._seq > minSeq) {
      writeSseObj(evt);
    }
  }

  if (session.finished) {
    if (!res.writableEnded && !res.destroyed) {
      try {
        res.write('data: [DONE]\n\n');
        res.end();
      } catch {
        // ignore closed socket
      }
    }
    return;
  }

  if (session.orphanTimer) {
    clearTimeout(session.orphanTimer);
    session.orphanTimer = null;
  }

  const subscriber = (evt) => {
    if (evt === null) {
      if (!res.writableEnded && !res.destroyed) {
        try {
          res.write('data: [DONE]\n\n');
          res.end();
        } catch {
          // ignore closed socket
        }
      }
      return;
    }
    writeSseObj(evt);
  };

  session.subscribers.add(subscriber);

  const detach = () => {
    clearInterval(heartbeat);
    session.subscribers.delete(subscriber);
    req.off('aborted', detach);
    res.off('close', detach);
    res.off('error', detach);
    scheduleOrphanCheck(session);
  };

  const heartbeat = setInterval(() => {
    if (res.writableEnded || res.destroyed) {
      detach();
      return;
    }
    try {
      res.write(': ping\n\n');
    } catch {
      detach();
    }
  }, 4000);

  req.on('aborted', detach);
  res.on('close', detach);
  res.on('error', detach);
}
