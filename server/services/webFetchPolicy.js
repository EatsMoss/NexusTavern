import { isIP } from 'node:net';
import { normalizeWebFetchUrl } from '../../src/core/tools/webFetch.js';
import { isPublicAddress } from '../utils/publicAddress.js';

const messages = Object.freeze({
  url_denied: 'Only public HTTP(S) reading URLs without credentials, secrets or action endpoints are allowed.',
  dns_denied: 'The destination did not resolve exclusively to public IP addresses.',
  unavailable: 'The page could not be retrieved.',
  timeout: 'The page reading deadline expired.',
  cancelled: 'Page reading was cancelled.',
  redirect_denied: 'The page redirected to an unsafe destination or exceeded the redirect limit.',
  http_error: 'The website returned an unsuccessful HTTP status.',
  response_invalid: 'The response is not supported HTML or plain text.',
  body_too_large: 'The page exceeded the response size limit.',
  challenge: 'The website returned an access challenge instead of readable content.',
  empty_text: 'No readable page text was found.',
});

export class WebFetchError extends Error {
  constructor(code) {
    super(messages[code] || messages.unavailable);
    this.name = 'WebFetchError';
    this.code = Object.hasOwn(messages, code) ? code : 'unavailable';
  }
}

export function validateWebFetchDestination(raw) {
  let url;
  try { url = new URL(normalizeWebFetchUrl(raw)); } catch { throw new WebFetchError('url_denied'); }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) ? !isPublicAddress(host)
    : !host.includes('.') || /(?:^|\.)(?:localhost|local|internal|lan|home|test|invalid)$/.test(host)) {
    throw new WebFetchError('url_denied');
  }
  let path;
  try { path = decodeURIComponent(url.pathname); } catch { throw new WebFetchError('url_denied'); }
  if (/\x00|[\\\x01-\x1f\x7f]/.test(path)
    || /(?:^|\/)(?:login|logout|signin|signout|oauth|authorize|delete|remove|submit|execute|shutdown)(?:[/.]|$)/i.test(path)
    || /(?:^|\/)(?:api|graphql)(?:\/|$)/i.test(path)) throw new WebFetchError('url_denied');
  for (const [key, value] of url.searchParams) {
    if (/(?:token|secret|password|passwd|credential|api.?key|authorization|signature|session|csrf)/i.test(key)
      || /^(?:auth|key|code)$/i.test(key)
      || /^(?:action|do)$/i.test(key) && !/^(?:view|read|render)$/i.test(value)) throw new WebFetchError('url_denied');
  }
  return url;
}