import { useEffect, useRef } from 'react';
import { createPluginHostOwner } from './pluginHostOwner.js';

/** Installed packages are registered disabled; only explicit approval enables isolated execution. */
export function usePluginHost(chatContext) {
  const ownerRef = useRef(null);
  if (ownerRef.current === null) ownerRef.current = createPluginHostOwner({ packages: true });
  const owner = ownerRef.current;
  useEffect(() => owner.mount(chatContext), [owner, chatContext]);
  return owner;
}
