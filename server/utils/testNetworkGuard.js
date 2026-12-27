import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { syncBuiltinESMExports } from 'node:module';

/** Native external requests are forbidden; tests can still replace transports with mocks. */
if (process.env.NODE_TEST_CONTEXT) {
  const loopback = (host) => ['localhost', '127.0.0.1', '::1', '[::1]'].includes(String(host || 'localhost').toLowerCase());
  const guardRequest = (original) => function (...args) {
    const first = args[0];
    const target = typeof first === 'string' || first instanceof URL ? new URL(first) : first || {};
    if (!loopback(target.hostname || target.host)) throw new Error('External network access is disabled in tests. Use a mock transport.');
    return original.apply(this, args);
  };
  http.request = guardRequest(http.request);
  https.request = guardRequest(https.request);
  http.get = guardRequest(http.get);
  https.get = guardRequest(https.get);
  const originalConnect = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function (...args) {
    const first = Array.isArray(args[0]) ? args[0][0] : args[0];
    const host = typeof first === 'object' ? first?.host : typeof args[1] === 'string' ? args[1] : 'localhost';
    if (!loopback(host)) throw new Error('External sockets are disabled in tests.');
    return originalConnect.apply(this, args);
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (input, options) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (!loopback(url.hostname)) return Promise.reject(new Error('External fetch is disabled in tests. Use a mock transport.'));
    return originalFetch(input, options);
  };
  syncBuiltinESMExports();
}