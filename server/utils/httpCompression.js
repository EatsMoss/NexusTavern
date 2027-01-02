import zlib from 'node:zlib';

const COMPRESSIBLE_MIME_RE =
  /^(?:text\/(?:html|css|plain|javascript|xml)|application\/(?:javascript|x-javascript|json|manifest\+json|xml)|image\/svg\+xml)\b/i;

const MIN_COMPRESS_BYTES = 1024;

function appendVaryAcceptEncoding(res) {
  const existing = res.getHeader('Vary');
  if (!existing) {
    res.setHeader('Vary', 'Accept-Encoding');
    return;
  }
  const str = Array.isArray(existing) ? existing.join(', ') : String(existing);
  if (!/\baccept-encoding\b/i.test(str)) {
    res.setHeader('Vary', `${str}, Accept-Encoding`);
  }
}

export function isCompressibleContentType(contentType = '') {
  const clean = String(contentType || '').trim();
  if (!clean) return false;
  if (/^text\/event-stream\b/i.test(clean)) return false;
  return COMPRESSIBLE_MIME_RE.test(clean);
}

/**
 * Zero-dependency streaming Gzip HTTP compression middleware using Node's native `node:zlib`.
 * Speeds up bundled JS/CSS assets (`dist/`) and `/api/*` JSON responses by ~4-5x over remote SSH tunnels,
 * while strictly bypassing SSE streams (`text/event-stream`), range requests, and binary media.
 */
export function httpCompressionMiddleware(req, res, next) {
  if (req.method === 'HEAD' || req.headers.range) {
    return next();
  }

  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  const encoding = /\bbr\b/i.test(acceptEncoding)
    ? 'br'
    : /\bgzip\b/i.test(acceptEncoding)
      ? 'gzip'
      : '';
  if (!encoding) {
    return next();
  }

  const rawWrite = res.write.bind(res);
  const rawEnd = res.end.bind(res);
  const rawWriteHead = res.writeHead.bind(res);

  let decided = false;
  let gzipStream = null;
  let pendingStatus = null;
  let pendingStatusMessage = undefined;
  let pendingHeaders = null;

  const shouldEnableGzip = () => {
    const status = pendingStatus || res.statusCode || 200;
    if (status < 200 || status === 204 || status === 205 || status === 304) {
      return false;
    }
    if (res.getHeader('Content-Encoding')) {
      return false;
    }
    const cacheControl = String(res.getHeader('Cache-Control') || '');
    if (/\bno-transform\b/i.test(cacheControl)) {
      return false;
    }
    const contentType = String(res.getHeader('Content-Type') || '');
    if (!isCompressibleContentType(contentType)) {
      return false;
    }
    const rawLen = res.getHeader('Content-Length');
    if (rawLen !== undefined && Number(rawLen) > 0 && Number(rawLen) < MIN_COMPRESS_BYTES) {
      return false;
    }
    return true;
  };

  const commitHeadIfPending = () => {
    if (pendingStatus !== null) {
      const code = pendingStatus;
      const msg = pendingStatusMessage;
      const hdrs = pendingHeaders;
      pendingStatus = null;
      pendingStatusMessage = undefined;
      pendingHeaders = null;
      if (msg !== undefined) {
        rawWriteHead(code, msg, hdrs);
      } else if (hdrs !== null && hdrs !== undefined) {
        rawWriteHead(code, hdrs);
      } else {
        rawWriteHead(code);
      }
    }
  };

  const decide = (finalSingleChunkByteLength = null) => {
    if (decided) return;
    decided = true;

    const contentType = String(res.getHeader('Content-Type') || '');
    if (isCompressibleContentType(contentType)) {
      appendVaryAcceptEncoding(res);
    }

    if (
      finalSingleChunkByteLength !== null &&
      finalSingleChunkByteLength < MIN_COMPRESS_BYTES
    ) {
      commitHeadIfPending();
      return;
    }

    if (!shouldEnableGzip()) {
      commitHeadIfPending();
      return;
    }

    res.removeHeader('Content-Length');
    res.setHeader('Content-Encoding', encoding);
    if (pendingHeaders && typeof pendingHeaders === 'object' && !Array.isArray(pendingHeaders)) {
      delete pendingHeaders['content-length'];
      delete pendingHeaders['Content-Length'];
      pendingHeaders['Content-Encoding'] = encoding;
    }

    commitHeadIfPending();

    let forwardingDrain = false;
    gzipStream =
      encoding === 'br'
        ? zlib.createBrotliCompress({
            params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 },
          })
        : zlib.createGzip({ level: zlib.constants.Z_DEFAULT_COMPRESSION });
    gzipStream.on('data', (chunk) => {
      if (rawWrite(chunk) === false && gzipStream) {
        gzipStream.pause();
      }
    });
    res.on('drain', () => {
      if (forwardingDrain) return;
      if (gzipStream) {
        gzipStream.resume();
      }
    });
    gzipStream.on('drain', () => {
      forwardingDrain = true;
      try {
        res.emit('drain');
      } finally {
        forwardingDrain = false;
      }
    });
    gzipStream.on('end', () => {
      rawEnd();
    });
    gzipStream.on('error', () => {
      rawEnd();
    });

    req.on('close', () => {
      if (gzipStream && !gzipStream.destroyed) {
        gzipStream.destroy();
      }
    });
  };

  res.writeHead = function patchedWriteHead(statusCode, statusMessage, headers) {
    pendingStatus = statusCode;
    if (typeof statusMessage === 'object' && statusMessage !== null) {
      pendingHeaders = statusMessage;
      pendingStatusMessage = undefined;
      for (const [k, v] of Object.entries(statusMessage)) {
        if (v !== undefined) res.setHeader(k, v);
      }
    } else {
      pendingStatusMessage = statusMessage;
      pendingHeaders = headers;
      if (headers && typeof headers === 'object' && !Array.isArray(headers)) {
        for (const [k, v] of Object.entries(headers)) {
          if (v !== undefined) res.setHeader(k, v);
        }
      }
    }
    if (!decided) {
      decide(null);
    } else {
      commitHeadIfPending();
    }
    return res;
  };

  res.write = function patchedWrite(chunk, encoding, cb) {
    if (!decided) {
      decide(null);
    }
    if (gzipStream) {
      return gzipStream.write(chunk, encoding, cb);
    }
    return rawWrite(chunk, encoding, cb);
  };

  res.end = function patchedEnd(chunk, encoding, cb) {
    let singleLen = null;
    if (!decided) {
      if (!chunk) {
        singleLen = 0;
      } else if (Buffer.isBuffer(chunk)) {
        singleLen = chunk.length;
      } else if (typeof chunk === 'string') {
        singleLen = Buffer.byteLength(chunk, typeof encoding === 'string' ? encoding : 'utf8');
      }
      decide(singleLen);
    }

    if (gzipStream) {
      if (chunk) {
        return gzipStream.end(chunk, encoding, cb);
      }
      return gzipStream.end(cb);
    }
    return rawEnd(chunk, encoding, cb);
  };

  res.flush = function patchedFlush() {
    if (gzipStream) {
      gzipStream.flush();
    }
  };

  return next();
}
