const REDACTED = '[REDACTED]';
const SENSITIVE_NAMES = new Set([
  'authorization', 'proxyauthorization', 'xapikey', 'xgoogapikey', 'apikey',
  'key', 'secret', 'password', 'proxypassword', 'token', 'accesstoken',
  'refreshtoken', 'auth', 'xbbauth', 'bbkey', 'masterkey',
  'masterkeyhex', 'pairingkey', 'pairingsecret', 'derivedauthid', 'authid',
  'cookie', 'setcookie',
]);
const LABELLED_SECRET_RE = new RegExp(
  `(?<![\\w-])(["']?)(${[...SENSITIVE_NAMES].map((name) => name.split('').join('[_-]?')).join('|')})\\1` +
    `([ \\t]*[:=][ \\t]*)("[^"]*"|'[^']*'|(?:Bearer|Basic)[ \\t]+[^\\s,;}&<>]+|[^\\s,;}&<>]+)`,
  'gi',
);

function decodeName(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    // A malformed escape must not prevent masking another valid parameter.
    return value.replace(/%([a-f\d]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  }
}

export function isSensitiveLogKey(key = '') {
  return SENSITIVE_NAMES.has(decodeName(String(key)).replace(/[_-]/g, '').toLowerCase());
}

/** Masks labelled credentials, including URLs embedded in error messages or JSON strings. */
export function redactSecretsForLog(value = '') {
  return String(value)
    .replace(/(https?:\/\/)[^\s/<>"'@]+@/gi, `$1${REDACTED}@`)
    .replace(/([?&#]|&amp;)([\w%.-]+)=([^\s&#"'<>`]*)/gi, (match, prefix, name) =>
      isSensitiveLogKey(name) ? `${prefix}${name}=${REDACTED}` : match)
    .replace(/\b(Bearer|Basic)[ \t]+[a-z\d._~+/=-]+/gi, `$1 ${REDACTED}`)
    .replace(LABELLED_SECRET_RE,
      (match, quote, name, separator, secret) => {
        if (!isSensitiveLogKey(name)) return match;
        const valueQuote = /^["']/.test(secret) ? secret[0] : '';
        return `${quote}${name}${quote}${separator}${valueQuote}${REDACTED}${valueQuote}`;
      });
}

export function redactLogSecret() {
  return REDACTED;
}