import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchComfyConfig, updateComfyConfig, connectComfyServer, importComfyFile, saveComfyWorkflow } from '@core/api/comfyui.js';
import { createComfyAutosave } from '@core/comfyui/autosave.js';
import { describeComfyAspectRatio } from '@core/comfyui/aspectRatio.js';

export function useComfyWorkspace({ enabled = true, onNotify } = {}) {
  const [config, setConfig] = useState({ enabled: false, useFunctionTool: false, promptInstruction: '', reviewPromptBeforeGeneration: false, address: 'http://127.0.0.1:8188', imported: null });
  const [connection, setConnection] = useState(null);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const notifyRef = useRef(onNotify);
  useEffect(() => { notifyRef.current = onNotify; }, [onNotify]);
  const notify = useCallback((message, tone = 'info') => notifyRef.current?.(message, tone), []);
  const activeRef = useRef(null);
  const autosaveRef = useRef(null);
  const prefixSaveRef = useRef(null);
  const prefixDraftRef = useRef(null);
  const instructionDraftRef = useRef(null);
  const instructionSaveRef = useRef(null);
  useEffect(() => {
    const controller = new AbortController();
    const queue = createComfyAutosave(async (promptInstruction) => {
      await updateComfyConfig({ promptInstruction }, controller.signal);
    }, (status) => {
      if (status.startsWith('Not saved: ')) notify(`ComfyUI instruction save failed: ${status.slice(11)}`, 'error');
    }, 350);
    instructionSaveRef.current = queue;
    return () => { queue.stop(); controller.abort(); };
  }, [notify]);
  useEffect(() => {
    const controller = new AbortController();
    const queue = createComfyAutosave(async (prefixes) => {
      await updateComfyConfig({ prefixes }, controller.signal);
    }, (status) => {
      if (status.startsWith('Not saved: ')) notify(`ComfyUI prefix save failed: ${status.slice(11)}`, 'error');
    }, 350);
    prefixSaveRef.current = queue;
    return () => { queue.stop(); controller.abort(); };
  }, [notify]);
  useEffect(() => {
    const controller = new AbortController();
    const queue = createComfyAutosave(async ({ importedAt, settings }) => {
      const result = await saveComfyWorkflow(importedAt, settings, controller.signal);
      if (!controller.signal.aborted) setConfig((current) => current.imported?.importedAt === importedAt
        ? { ...current, aspectRatioControl: result.config.aspectRatioControl } : current);
    }, (status) => {
      if (status.startsWith('Not saved: ')) notify(`ComfyUI save failed: ${status.slice(11)}`, 'error');
    }, 350);
    autosaveRef.current = queue;
    return () => { queue.stop(); controller.abort(); };
  }, [notify]);

  const run = useCallback(async (operation, successMessage) => {
    if (activeRef.current) return;
    const controller = new AbortController();
    activeRef.current = controller;
    setBusy(true);
    try {
      const result = await operation(controller.signal);
      if (!controller.signal.aborted) {
        setConfig({ ...result.config,
          ...(prefixDraftRef.current ? { prefixes: prefixDraftRef.current } : {}),
          ...(instructionDraftRef.current !== null ? { promptInstruction: instructionDraftRef.current } : {}),
        });
        if (result.connection) setConnection(result.connection);
        if (successMessage) notify(typeof successMessage === 'function' ? successMessage(result) : successMessage, 'success');
        if (result.connection?.issues?.length) notify(result.connection.issues.map((issue) => issue.message).join('\n'), 'warning');
      }
    } catch (err) {
      if (!controller.signal.aborted) { notify(`ComfyUI: ${err.message}`, 'error'); setConnection(null); }
    } finally {
      if (activeRef.current === controller) { activeRef.current = null; setBusy(false); }
    }
  }, [notify]);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    fetchComfyConfig(controller.signal).then(async (result) => {
      if (controller.signal.aborted) return;
      setConfig(result.config);
      setReady(true);
      if (result.config.imported || result.config.enabled) {
        await run((signal) => connectComfyServer(result.config.address, signal));
      }
    }).catch((err) => { if (!controller.signal.aborted) notify(`ComfyUI configuration failed: ${err.message}`, 'error'); });
    return () => { controller.abort(); activeRef.current?.abort(); };
  }, [enabled, notify, run]);

  return {
    config: connection ? { ...config, aspectRatioControl: describeComfyAspectRatio(config.imported, connection.definitions || {}) } : config,
    connection, busy, ready, notify,
    saveWorkflow: (importedAt, settings) => {
      setConfig((current) => current.imported?.importedAt === importedAt
        ? { ...current, workflowSettings: settings } : current);
      autosaveRef.current?.enqueue({ importedAt, settings });
    },
    savePrefixes: (prefixes) => {
      prefixDraftRef.current = prefixes;
      setConfig((current) => ({ ...current, prefixes }));
      prefixSaveRef.current?.enqueue(prefixes);
    },
    connect: (address) => { setConnection(null); return run((signal) => connectComfyServer(address, signal), (result) => `Connected to ComfyUI ${result.connection.version}`); },
    importFile: (file) => run((signal) => importComfyFile(file, signal), (result) => `Imported ComfyUI workflow: ${result.config.imported.filename}`),
    toggle: (value) => run((signal) => updateComfyConfig({ enabled: value }, signal)),
    toggleFunctionTool: (value) => run((signal) => updateComfyConfig({ useFunctionTool: value }, signal)),
    toggleReview: (value) => run((signal) => updateComfyConfig({ reviewPromptBeforeGeneration: value }, signal)),
    toggleSwipeOption: (key, value) => {
      if (!['randomSeedOnSwipe', 'limitGeneratedImageHeight', 'generationAspectRatio'].includes(key)) return;
      return run((signal) => updateComfyConfig({ [key]: value }, signal));
    },
    saveInstruction: (promptInstruction) => {
      instructionDraftRef.current = promptInstruction;
      setConfig((current) => ({ ...current, promptInstruction }));
      instructionSaveRef.current?.enqueue(promptInstruction);
    },
  };
}