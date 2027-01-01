import { recordConsoleLog } from '../services/consoleLogger.js';
import { errorPayload } from '../../src/core/api/apiErrors.js';
import { PluginManagerError } from '../../src/core/plugins/managerContracts.js';
import { PluginIntegrationError } from '../../src/core/plugins/integrationContracts.js';

export function errorResponseContract(_req, res, next) {
  const json = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode >= 400 && body?.e2ee !== true) {
      const safe = body?.code === 'STORED_DATA_INVALID' || body?.code === 'INVALID_REQUEST';
      let pluginDiagnostic;
      try {
        const error = new PluginManagerError(body?.code);
        if (error.status === res.statusCode) pluginDiagnostic = error.toJSON();
      } catch { /* Reconstruct endpoint diagnostics from their fixed vocabulary, never caller messages. */
        try {
          const error = new PluginIntegrationError(body?.code);
          if (error.status === res.statusCode) pluginDiagnostic = error.toJSON();
        } catch { /* Unknown diagnostics remain generic. */ }
      }
      const payload = errorPayload(res.statusCode, pluginDiagnostic ?? (safe ? body : {}));
      return json({ ...payload, ...(body?.hub ? { hub: body.hub } : {}) });
    }
    return json(body);
  };
  next();
}

export function respondHttpError(err, res, { fallbackStatus = 500, extra = {} } = {}) {
  recordConsoleLog({ category: 'error', level: 'error', scope: 'HTTP', title: 'HTTP request failed',
    summary: err?.message || 'Request failed.', details: { error: err } });
  const provided = Number(err?.status || err?.statusCode);
  const filesystemError = /^(?:EACCES|EPERM|ENOSPC|EIO|EBUSY|EROFS|EMFILE|ENFILE)$/.test(err?.code || '');
  const status = err?.code === 'STORED_DATA_INVALID' ? 409 : filesystemError ? 500
    : Number.isInteger(provided) && provided >= 400 && provided <= 599 ? provided : fallbackStatus;
  const safe = err?.code === 'STORED_DATA_INVALID' || err?.code === 'INVALID_REQUEST';
  if (res.writableEnded || res.destroyed) return;
  return res.status(status).json({ ...extra, ...errorPayload(status, safe ? { code: err.code, error: err.message, line: err.line } : {}) });
}

export function notFoundHandler(_req, res) {
  return res.status(404).json(errorPayload(404));
}

/** Avoid Express's default terminal dump of raw errors and credential-bearing URLs. */
export function httpErrorHandler(err, _req, res, _next) {
  if (res.headersSent) {
    // Never delegate to Express's HTML/terminal fallback after streaming has begun.
    recordConsoleLog({ category: 'error', level: 'error', scope: 'HTTP', title: 'HTTP stream failed', details: { error: err } });
    return res.destroy();
  }
  if (err instanceof URIError) err.status = 400;
  return respondHttpError(err, res);
}
