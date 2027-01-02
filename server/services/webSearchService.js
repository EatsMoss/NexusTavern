/**
 * Lightweight, zero-dependency server-side web search service for the Assistant agent.
 * Supports Wikipedia MediaWiki API, Fandom MediaWiki API, and DuckDuckGo HTML Lite.
 */

const SEARCH_TIMEOUT_MS = 10_000;
const USER_AGENT = 'NexusTavernAssistant/1.0 (+https://localhost)';

function stripHtmlTags(html = '') {
  return String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizeSubdomain(raw = '') {
  const clean = String(raw || '')
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\.fandom\.com.*$/, '')
    .replace(/[^a-z0-9-]/g, '')
    .slice(0, 64);
  return clean;
}

async function fetchJsonWithTimeout(url, { signal, timeoutMs = SEARCH_TIMEOUT_MS } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const onAbort = () => ctrl.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
      },
      redirect: 'follow',
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

async function fetchTextWithTimeout(url, { signal, timeoutMs = SEARCH_TIMEOUT_MS } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const onAbort = () => ctrl.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml',
      },
      redirect: 'follow',
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

export async function searchWikipedia(query, { limit = 5, signal } = {}) {
  const safeLimit = Math.max(1, Math.min(8, Number(limit) || 5));
  const url = `https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=${safeLimit}&srsearch=${encodeURIComponent(query)}`;
  const data = await fetchJsonWithTimeout(url, { signal });
  const items = Array.isArray(data?.query?.search) ? data.query.search : [];
  return items.map((item) => ({
    title: String(item.title || '').trim(),
    url: `https://en.wikipedia.org/wiki/${encodeURIComponent(String(item.title || '').replace(/ /g, '_'))}`,
    snippet: stripHtmlTags(item.snippet || '').slice(0, 320),
    source: 'wikipedia',
  }));
}

export async function searchFandomWiki(query, { wikiSubdomain = '', limit = 5, signal } = {}) {
  const safeLimit = Math.max(1, Math.min(8, Number(limit) || 5));
  const sub = sanitizeSubdomain(wikiSubdomain);
  if (sub) {
    try {
      const url = `https://${sub}.fandom.com/api.php?action=query&list=search&format=json&srlimit=${safeLimit}&srsearch=${encodeURIComponent(query)}`;
      const data = await fetchJsonWithTimeout(url, { signal });
      const items = Array.isArray(data?.query?.search) ? data.query.search : [];
      if (items.length > 0) {
        return items.map((item) => ({
          title: String(item.title || '').trim(),
          url: `https://${sub}.fandom.com/wiki/${encodeURIComponent(String(item.title || '').replace(/ /g, '_'))}`,
          snippet: stripHtmlTags(item.snippet || '').slice(0, 320),
          source: 'fandom',
        }));
      }
    } catch {
      // Fall through to DuckDuckGo site search
    }
  }
  return searchDuckDuckGoHtml(`site:fandom.com ${query}`, { limit: safeLimit, signal });
}

function decodeDdgRedirectUrl(rawHref = '') {
  const href = String(rawHref || '').trim();
  if (!href) return '';
  try {
    const parsed = new URL(href.startsWith('//') ? `https:${href}` : href, 'https://duckduckgo.com');
    const uddg = parsed.searchParams.get('uddg');
    if (uddg && /^https?:\/\//i.test(uddg)) return uddg;
    if (/^https?:\/\//i.test(parsed.href) && !parsed.hostname.includes('duckduckgo.com')) {
      return parsed.href;
    }
  } catch {
    return '';
  }
  return '';
}

export async function searchDuckDuckGoHtml(query, { limit = 5, signal } = {}) {
  const safeLimit = Math.max(1, Math.min(8, Number(limit) || 5));
  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
  const html = await fetchTextWithTimeout(url, { signal });
  const results = [];
  const blockRe = /<div[^>]*class="[^"]*result[^"]*"[^>]*>([\s\S]*?)<\/div>\s*<\/div>/gi;
  let match;
  while ((match = blockRe.exec(html)) !== null && results.length < safeLimit) {
    const block = match[1];
    const linkMatch = block.match(/<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!linkMatch) continue;
    const resolvedUrl = decodeDdgRedirectUrl(linkMatch[1]);
    if (!resolvedUrl) continue;
    const title = stripHtmlTags(linkMatch[2]).slice(0, 180);
    const snippetMatch = block.match(/class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:a|div|span)>/i);
    const snippet = snippetMatch ? stripHtmlTags(snippetMatch[1]).slice(0, 320) : '';
    if (title) {
      results.push({ title, url: resolvedUrl, snippet, source: 'web' });
    }
  }
  return results;
}

export function createWebSearchService() {
  return {
    async search({ query, source = 'auto', wikiSubdomain = '', limit = 5 } = {}, { signal } = {}) {
      const cleanQuery = String(query || '').trim();
      if (!cleanQuery) {
        return { status: 'failed', code: 'empty_query', message: 'Search query cannot be empty.', results: [] };
      }
      const safeLimit = Math.max(1, Math.min(8, Number(limit) || 5));
      try {
        let results = [];
        if (source === 'wikipedia') {
          results = await searchWikipedia(cleanQuery, { limit: safeLimit, signal });
        } else if (source === 'fandom') {
          results = await searchFandomWiki(cleanQuery, { wikiSubdomain, limit: safeLimit, signal });
        } else if (source === 'web') {
          results = await searchDuckDuckGoHtml(cleanQuery, { limit: safeLimit, signal });
        } else {
          // auto: try DuckDuckGo first, then fall back to Wikipedia if empty or blocked
          try {
            results = await searchDuckDuckGoHtml(cleanQuery, { limit: safeLimit, signal });
          } catch (err) {
            if (signal?.aborted || err?.name === 'AbortError') throw err;
            results = [];
          }
          if (results.length === 0) {
            results = await searchWikipedia(cleanQuery, { limit: safeLimit, signal });
          }
        }
        return {
          status: 'success',
          query: cleanQuery,
          source,
          results,
          message: results.length
            ? `Found ${results.length} result(s). Use fetch_web_content on the most relevant URLs to read full details.`
            : 'No results found. Try broader keywords or another source.',
        };
      } catch (err) {
        if (signal?.aborted || err?.name === 'AbortError') throw err;
        return {
          status: 'failed',
          code: 'search_unavailable',
          query: cleanQuery,
          results: [],
          message: `Search failed (${err?.message || 'network error'}). Try another query or answer from existing knowledge.`,
        };
      }
    },
  };
}
