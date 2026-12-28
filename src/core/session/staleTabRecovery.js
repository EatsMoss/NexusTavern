const CHUNK_RELOAD_KEY = 'bb_stale_tab_chunk_reload_v1';
const SESSION_RELOAD_KEY = 'bb_stale_tab_session_reload_v1';

export function isChunkLoadError(error) {
  return error?.name === 'ChunkLoadError' || (typeof error?.message === 'string' &&
    /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Loading (?:CSS )?chunk [\w-]+ failed|Unable to preload CSS for/i.test(error.message));
}

function moduleEntries(document, origin) {
  const page = new URL(origin);
  return Array.from(document?.querySelectorAll('script[type="module"][src]') || [])
    .map((script) => {
      const source = script.getAttribute('src');
      if (!source?.trim()) return '';
      try {
        const url = new URL(source, page);
        return url.origin === page.origin ? url.pathname + url.search : '';
      } catch { return ''; }
    }).filter(Boolean).join('\n');
}

/** No credentials/drafts are stored. If tab storage is unavailable, fail without a reload loop. */
export function createStaleTabRecovery({ browser = globalThis.window,
  fetchPage = (...args) => globalThis.fetch(...args),
  parseDocument = (html) => new DOMParser().parseFromString(html, 'text/html') } = {}) {
  const entry = browser ? moduleEntries(browser.document, browser.location.href) : '';
  let reloading = false;
  let checking = null;
  let activeCheck = null;
  let stop = null;

  const reload = (reason) => {
    if (!browser || !['chunk', 'session'].includes(reason)) return false;
    if (reloading) return true;
    const key = reason === 'chunk' ? CHUNK_RELOAD_KEY : SESSION_RELOAD_KEY;
    const marker = reason === 'chunk' ? entry : 'attempted';
    if (!marker || browser.navigator?.onLine === false) return false;
    try {
      if (browser.sessionStorage.getItem(key) === marker) return false;
      browser.sessionStorage.setItem(key, marker);
      if (browser.sessionStorage.getItem(key) !== marker) return false;
      reloading = true;
      browser.location.reload();
      return true;
    } catch {
      reloading = false;
      return false;
    }
  };

  const recoverChunkError = (error) => isChunkLoadError(error) && reload('chunk');
  const recoverSessionError = (error) => error?.status === 401 && error?.code === 'UNAUTHORIZED' && reload('session');
  const sessionValidated = () => {
    if (reloading) return;
    try { browser?.sessionStorage.removeItem(SESSION_RELOAD_KEY); } catch { /* Storage may be disabled. */ }
  };

  const checkForUpdate = () => {
    if (!browser || !entry || reloading || browser.document.visibilityState === 'hidden' || browser.navigator?.onLine === false) return Promise.resolve(false);
    if (checking) return checking;
    const controller = new AbortController();
    activeCheck = controller;
    const timer = setTimeout(() => controller.abort(), 5000);
    checking = (async () => {
      try {
        // Never request query/hash pairing credentials or send page contents to the server.
        const response = await fetchPage(browser.location.pathname, { cache: 'no-store', redirect: 'error',
          referrerPolicy: 'no-referrer', headers: { Accept: 'text/html' }, signal: controller.signal });
        if (!response.ok || !/^text\/html\b/i.test(response.headers.get('Content-Type') || '')) return false;
        const nextEntry = moduleEntries(parseDocument(await response.text()), browser.location.href);
        if (controller.signal.aborted || browser.document.visibilityState === 'hidden') return false;
        return Boolean(nextEntry && nextEntry !== entry && reload('chunk'));
      } catch {
        // Offline/restart/proxy failures do not establish that this tab is stale.
        return false;
      } finally { clearTimeout(timer); checking = null; activeCheck = null; }
    })();
    return checking;
  };

  const start = () => {
    if (!browser) return () => {};
    if (stop) return stop;
    const wake = () => { void checkForUpdate(); };
    const pageshow = (event) => { if (event.persisted) wake(); };
    browser.document.addEventListener('visibilitychange', wake);
    browser.addEventListener('pageshow', pageshow);
    browser.addEventListener('online', wake);
    stop = () => {
      activeCheck?.abort();
      browser.document.removeEventListener('visibilitychange', wake);
      browser.removeEventListener('pageshow', pageshow);
      browser.removeEventListener('online', wake);
      stop = null;
    };
    return stop;
  };

  return { reload, recoverChunkError, recoverSessionError, sessionValidated, checkForUpdate, start };
}

export const staleTabRecovery = createStaleTabRecovery();