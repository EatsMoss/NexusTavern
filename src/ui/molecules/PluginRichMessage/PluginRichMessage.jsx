import React, { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';

export const PluginRichMessageContext = createContext(null);
const subscribeEmpty = () => () => {};
const getEmpty = () => 0;

function MessageIsland({ result }) {
  const slot = useRef(null);
  useEffect(() => {
    try { return result.adapter.mountIsland(result.token, result.pluginId, slot.current); }
    catch { return undefined; /* HTML fallback remains visible when mounting is denied. */ }
  }, [result]);
  return <div ref={slot} data-plugin-message-island="" />;
}

/** Native content stays outside widget styles; only current sanitized host projections are rendered. */
export function PluginRichMessage({ ownerId, text, source, disabled = false, children }) {
  const adapter = useContext(PluginRichMessageContext);
  const revision = useSyncExternalStore(adapter?.host.subscribe ?? subscribeEmpty, adapter?.host.getRevision ?? getEmpty, getEmpty);
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!adapter || disabled || !ownerId || !adapter.host.hasRenderers()) return undefined;
    const controller = new AbortController(); let token;
    Promise.resolve().then(() => adapter.host.render(ownerId, text, { signal: controller.signal }))
      .then((reply) => {
        if (!reply) return;
        token = reply.token;
        if (controller.signal.aborted) { adapter.host.release(token); return; }
        try {
          const clean = adapter.sanitize(reply, reply.pluginId, token);
          if (!clean.html.trim()) { adapter.host.release(token); return; }
          setResult({ ...clean, island: reply.island, token, pluginId: reply.pluginId, adapter, ownerId, text, source, revision });
        } catch { adapter.host.release(token); }
      }).catch(() => {});
    return () => { controller.abort(); if (token) adapter.host.release(token); };
  }, [adapter, ownerId, text, source, disabled, revision]);
  if (disabled || !result || result.adapter !== adapter || result.ownerId !== ownerId
    || result.text !== text || result.source !== source || result.revision !== revision) return children;
  const widget = <div data-plugin-scope={result.pluginId} data-plugin-render={result.token}
    style={{ contain: 'layout paint style', isolation: 'isolate', overflow: 'hidden', maxWidth: '100%' }}
    onClick={(event) => {
      const target = event.target.closest?.('[data-plugin-action]');
      if (!target || !event.currentTarget.contains(target)) return;
      event.stopPropagation();
      try { adapter.host.invoke(result.token, target.getAttribute('data-plugin-action'), target.getAttribute('data-plugin-payload') ?? 'null'); }
      catch { /* Revoked/stale clicks never gain another owner's authority. */ }
    }}>
    {result.css && <style>{result.css}</style>}
    <div dangerouslySetInnerHTML={{ __html: result.html }} />
    {result.island && <MessageIsland key={result.token} result={result} />}
  </div>;
  if (result.mode === 'append') return <>{children}{widget}</>;
  if (result.mode === 'prepend') return <>{widget}{children}</>;
  return widget;
}