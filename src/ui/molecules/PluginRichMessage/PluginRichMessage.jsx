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

function RichWidget({ item, adapter }) {
  return <div data-plugin-scope={item.pluginId} data-plugin-render={item.token}
    style={{ contain: 'layout paint style', isolation: 'isolate', overflow: 'hidden', maxWidth: '100%' }}
    onClick={(event) => {
      const target = event.target.closest?.('[data-plugin-action]');
      if (!target || !event.currentTarget.contains(target)) return;
      event.stopPropagation();
      try { adapter.host.invoke(item.token, target.getAttribute('data-plugin-action'), target.getAttribute('data-plugin-payload') ?? 'null'); }
      catch { /* Revoked/stale clicks never gain another owner's authority. */ }
    }}>
    {item.css && <style>{item.css}</style>}
    <div dangerouslySetInnerHTML={{ __html: item.html }} />
    {item.island && <MessageIsland key={item.token} result={item} />}
  </div>;
}

/** Native content stays outside widget styles; only current sanitized host projections are rendered. */
export function PluginRichMessage({ ownerId, text, source, disabled = false, children }) {
  const adapter = useContext(PluginRichMessageContext);
  const revision = useSyncExternalStore(adapter?.host.subscribe ?? subscribeEmpty, adapter?.host.getRevision ?? getEmpty, getEmpty);
  const [state, setState] = useState(null);
  useEffect(() => {
    if (!adapter || disabled || !ownerId || !adapter.host.hasRenderers()) return undefined;
    const controller = new AbortController(); const tokens = [];
    const run = adapter.host.renderAll
      ? () => adapter.host.renderAll(ownerId, text, { signal: controller.signal })
      : () => adapter.host.render(ownerId, text, { signal: controller.signal }).then((one) => (one ? [one] : []));
    Promise.resolve().then(run)
      .then((replies) => {
        if (!Array.isArray(replies) || !replies.length) return;
        const items = [];
        for (const reply of replies) {
          tokens.push(reply.token);
          if (controller.signal.aborted) { adapter.host.release(reply.token); continue; }
          try {
            const clean = adapter.sanitize(reply, reply.pluginId, reply.token);
            if (!clean.html.trim()) { adapter.host.release(reply.token); continue; }
            items.push({ ...clean, island: reply.island, token: reply.token, pluginId: reply.pluginId, adapter });
          } catch { adapter.host.release(reply.token); }
        }
        if (controller.signal.aborted) return;
        if (items.length) setState({ items, adapter, ownerId, text, source, revision });
      }).catch(() => {});
    return () => { controller.abort(); for (const token of tokens) adapter.host.release(token); };
  }, [adapter, ownerId, text, source, disabled, revision]);
  if (disabled || !state || state.adapter !== adapter || state.ownerId !== ownerId
    || state.text !== text || state.source !== source || state.revision !== revision) return children;
  const prepends = state.items.filter((item) => item.mode === 'prepend');
  const replace = state.items.find((item) => item.mode === 'replace');
  const appends = state.items.filter((item) => item.mode === 'append');
  return <>
    {prepends.map((item) => <RichWidget key={item.token} item={item} adapter={adapter} />)}
    {replace ? <RichWidget key={replace.token} item={replace} adapter={adapter} /> : children}
    {appends.map((item) => <RichWidget key={item.token} item={item} adapter={adapter} />)}
  </>;
}