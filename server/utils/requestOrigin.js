import { getLanAddresses } from './network.js';
import { isLocalHostRequest } from './auth.js';

/** Uses the same origin decision for rejection middleware and CORS response headers. */
export function createOriginPolicy({
  serverPort = Number(process.env.NEXUSTAVERN_SERVER_PORT) || 8088,
  clientPort = Number(process.env.NEXUSTAVERN_CLIENT_PORT) || 5173,
  extraOrigins = process.env.NEXUSTAVERN_ALLOWED_ORIGINS || '',
  getTunnelUrl = () => null,
  getLanHosts = () => getLanAddresses().map((item) => item.address),
} = {}) {
  const localPorts = new Set([String(serverPort), String(clientPort), '4173']);
  const extra = new Set(String(extraOrigins).split(',')
    .map((origin) => origin.trim().replace(/\/+$/, '').toLowerCase()).filter(Boolean));

  return function isAllowedOrigin(rawOrigin, req = null) {
    if (!rawOrigin) return true;
    const normalized = String(rawOrigin).trim().replace(/\/+$/, '').toLowerCase();
    if (!normalized || normalized === 'null') return false;
    let parsed;
    try {
      parsed = new URL(normalized);
    } catch {
      return false;
    }
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password ||
      parsed.pathname !== '/' || parsed.search || parsed.hash) return false;
    if (extra.has(normalized)) return true;
    const hostname = parsed.hostname;
    const isLoopback = ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
    const effectivePort = parsed.port || (parsed.protocol === 'https:' ? '443' : '80');
    if (req && isLocalHostRequest(req) !== isLoopback) return false;
    const tunnelUrl = getTunnelUrl();
    if (tunnelUrl && normalized === tunnelUrl.replace(/\/+$/, '').toLowerCase()) return true;
    if (localPorts.has(effectivePort) &&
      (isLoopback || getLanHosts().includes(hostname))) return true;

    // Forwarded hosts are untrusted; they cannot authorize an arbitrary web origin.
    return false;
  };
}

export function createOriginGuard(isAllowedOrigin) {
  return (req, res, next) => {
    if (!isAllowedOrigin(req.headers.origin, req)) {
      return res.status(403).json({
        ok: false,
        error: 'Cross-origin request blocked by NexusTavern Zero-Trust CORS policy.',
      });
    }
    return next();
  };
}