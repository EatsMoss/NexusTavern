import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchToolsConfig, updateToolsConfig } from '@core/api/tools.js';
import { DEFAULT_TOOLS_CONFIG } from '@core/tools/settings.js';

export function useToolsWorkspace({ enabled = true, availableTools = [], onNotify } = {}) {
  const [config, setConfig] = useState(DEFAULT_TOOLS_CONFIG);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const notifyRef = useRef(onNotify);
  const activeRef = useRef(null);
  useEffect(() => { notifyRef.current = onNotify; }, [onNotify]);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    fetchToolsConfig(controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      setConfig(result.config);
      setReady(true);
    }).catch((error) => {
      if (!controller.signal.aborted) notifyRef.current?.(`Tools configuration failed: ${error.message}`, 'error');
    });
    return () => { controller.abort(); activeRef.current?.abort(); };
  }, [enabled]);
  const toggle = useCallback(async (value) => {
    if (!ready || activeRef.current) return;
    const controller = new AbortController();
    activeRef.current = controller;
    setBusy(true);
    try {
      const result = await updateToolsConfig(value, controller.signal);
      if (!controller.signal.aborted) {
        setConfig(result.config);
      }
    } catch (error) {
      if (!controller.signal.aborted) notifyRef.current?.(`Tools save failed: ${error.message}`, 'error');
    } finally {
      if (activeRef.current === controller) {
        activeRef.current = null;
        if (!controller.signal.aborted) setBusy(false);
      }
    }
  }, [ready]);
  return { config, ready, busy, availableTools, toggle };
}