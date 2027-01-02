import { useEffect, useRef, useState, useCallback } from 'react';
import { readPluginPolicy, readPluginPackages } from '@core/api/pluginsApi.js';
import { pluginManagerDiagnostic, validatePluginPolicy } from '@core/plugins/managerContracts.js';
import { createPluginManager } from '../plugins/manager.js';

/** Server policy and lifecycle authority stay above both desktop/mobile panel lifetimes. */
export function usePluginManager(owner) {
  const managerRef = useRef(null);
  if (!managerRef.current) managerRef.current = createPluginManager();
  const manager = managerRef.current;
  const [snapshot, setSnapshot] = useState(() => manager.view.getSnapshot());
  const [policyStatus, setPolicyStatus] = useState({ busy: false, diagnostic: null });
  const [hostStatus, setHostStatus] = useState(() => owner.getStatus());
  const [packages, setPackages] = useState([]);
  const [packageDiagnostic, setPackageDiagnostic] = useState(null);
  const sessionRef = useRef(null);
  const setPackageSlot = useCallback((id, element) => owner.getHost()?.setPackageSlot?.(id, element), [owner]);
  const refresh = useCallback(async () => {
    const session = sessionRef.current;
    if (!session || session.pending) return;
    session.pending = true;
    const epoch = session.epoch;
    try {
      const result = await readPluginPolicy(session.controller.signal);
      if (sessionRef.current !== session || session.epoch !== epoch) return;
      if (result?.ok !== true || typeof result.canManage !== 'boolean') throw new Error();
      const policy = validatePluginPolicy(result.policy);
      if (policy.safeMode || !result.canManage) {
        await manager.configure({ connected: true, canManage: result.canManage, safeMode: policy.safeMode });
        if (sessionRef.current !== session || session.epoch !== epoch) return;
      }
      if (owner.getHost()?.syncPackages) {
        try {
          const response = await readPluginPackages(session.controller.signal);
          if (sessionRef.current !== session || session.epoch !== epoch) return;
          await owner.getHost()?.syncPackages(response.packages);
          if (sessionRef.current === session && session.epoch === epoch) { setPackages(response.packages); setPackageDiagnostic(null); }
        } catch (error) {
          if (sessionRef.current !== session || session.epoch !== epoch) return;
          await manager.configure({ connected: false, safeMode: true });
          if (sessionRef.current === session && session.epoch === epoch) setPackageDiagnostic(error);
          return;
        }
      }
      if (sessionRef.current !== session || session.epoch !== epoch) return;
      await manager.configure({ connected: true, canManage: result.canManage, safeMode: policy.safeMode });
      if (sessionRef.current === session && session.epoch === epoch) setPolicyStatus({ busy: false, diagnostic: null });
    } catch (error) {
      if (sessionRef.current !== session || session.epoch !== epoch) return;
      await manager.configure({ connected: false, safeMode: true });
      if (sessionRef.current === session) setPolicyStatus({ busy: false, diagnostic: pluginManagerDiagnostic(error) });
    } finally { session.pending = false; }
  }, [manager, owner]);
  useEffect(() => {
    const session = { controller: new AbortController(), pending: false, epoch: 0 };
    sessionRef.current = session;
    const updateHost = () => { manager.attach(owner.getHost()); setHostStatus(owner.getStatus()); };
    const update = () => setSnapshot(manager.view.getSnapshot());
    const offView = manager.view.subscribe(update);
    const offOwner = owner.subscribe(updateHost);
    updateHost(); update(); void refresh();
    let disposed = false;
    let timer;
    const schedule = () => {
      if (disposed || document.visibilityState === 'hidden') return;
      clearTimeout(timer);
      const hasPlugins = Boolean(owner.getHost()?.list().length);
      timer = setTimeout(async () => {
        if (disposed || document.visibilityState === 'hidden') return;
        await refresh();
        schedule();
      }, hasPlugins ? 15000 : 60000);
    };
    schedule();
    const onVisibilityChange = () => {
      clearTimeout(timer);
      if (document.visibilityState !== 'hidden') {
        void refresh();
        schedule();
      }
    };
    const focus = () => { void refresh(); };
    const offline = () => { session.epoch += 1; void manager.configure({ connected: false, safeMode: true }); };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', focus);
    window.addEventListener('online', focus);
    window.addEventListener('offline', offline);
    return () => {
      disposed = true;
      sessionRef.current = null; session.controller.abort(); clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', focus); window.removeEventListener('online', focus);
      window.removeEventListener('offline', offline);
      offView(); offOwner(); manager.dispose();
    };
  }, [manager, owner, refresh]);
  return { snapshot, policyStatus, hostStatus, packages, packageDiagnostic, actions: manager.view, reconnect: refresh,
    setPackageSlot };
}
