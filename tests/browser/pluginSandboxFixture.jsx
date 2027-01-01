import { useEffect } from 'react';

/** Fixture-only owner port handoff to text-based browser checks. Never a plugin-facing global or application consumer. */
export function PluginSandboxOwnerProbe({ port }) {
  useEffect(() => {
    globalThis.__sandboxOwner = port;
    return () => { delete globalThis.__sandboxOwner; };
  }, [port]);
  return null;
}
