import { useEffect, useState } from 'react';
import { contributionBytes } from '../plugins/contributionContracts.js';

/** Presentation-only projection; source changes/unmount reject late replies. Sanitization stays downstream. */
export function usePluginDisplayText(text, transform, isUser, depth, isStreaming) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!transform) return undefined;
    const controller = new AbortController();
    let current = true;
    const timer = setTimeout(() => controller.abort(), 2000);
    Promise.resolve().then(() => transform('display', String(text), { isUser, depth, isStreaming }, {
      signal: controller.signal, assertCurrent: () => controller.signal.throwIfAborted(),
    })).then((reply) => {
      if (current && !controller.signal.aborted && typeof reply?.text === 'string' && contributionBytes(reply.text) <= 262144) {
        setResult({ source: text, transform, isUser, depth, isStreaming, text: reply.text });
      }
    }).catch(() => {}).finally(() => clearTimeout(timer));
    return () => { current = false; clearTimeout(timer); controller.abort(); };
  }, [text, transform, isUser, depth, isStreaming]);
  return result?.source === text && result.transform === transform && result.isUser === isUser
    && result.depth === depth && result.isStreaming === isStreaming ? result.text : text;
}
