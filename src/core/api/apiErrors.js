const defaults = {
  400: ['INVALID_REQUEST', 'Invalid request. Check the supplied fields.'],
  401: ['UNAUTHORIZED', 'Authorization required. Scan the active QR code on the host PC.'],
  403: ['FORBIDDEN', 'This request is not allowed.'],
  404: ['NOT_FOUND', 'The requested resource was not found.'],
  409: ['CONFLICT', 'The operation conflicts with the current state.'],
  413: ['PAYLOAD_TOO_LARGE', 'The request payload is too large.'],
  415: ['UNSUPPORTED_MEDIA_TYPE', 'Use application/json for this request.'],
  500: ['INTERNAL_ERROR', 'Request failed. See the host console for details.'],
  503: ['SERVER_SHUTTING_DOWN', 'The server is shutting down. Retry after restart.'],
  504: ['REQUEST_TIMEOUT', 'The request timed out. Check its state before retrying a mutation.'],
};

export function errorPayload(status, { code, error, line } = {}) {
  const [defaultCode, message] = defaults[status] || defaults[500];
  return { ok: false, code: code || defaultCode, error: error || message,
    ...(Number.isSafeInteger(line) && line > 0 ? { line } : {}) };
}

export function createApiError(data, status) {
  const error = new Error(typeof data?.error === 'string' ? data.error : errorPayload(status).error);
  error.status = status;
  error.code = typeof data?.code === 'string' ? data.code : errorPayload(status).code;
  if (Number.isSafeInteger(data?.line)) error.line = data.line;
  return error;
}