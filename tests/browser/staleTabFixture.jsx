import React, { useEffect, useState } from 'react';
import { apiFetchJson } from '../../src/core/api/apiClient.js';
import { staleTabRecovery } from '../../src/core/session/staleTabRecovery.js';
import { WorkspaceErrorBoundary } from '../../src/ui/organisms/WorkspaceErrorBoundary/WorkspaceErrorBoundary.jsx';

const OldModule = React.lazy(() => import('./staleTabLazyFixture.jsx'));

function RecoveryEditor() {
  const [failure, setFailure] = useState(null);
  const [loadModule, setLoadModule] = useState(false);
  if (failure) throw failure;
  if (loadModule) return <React.Suspense fallback={<p>Loading module…</p>}><OldModule /></React.Suspense>;
  return <section>
    <label>Recovery draft<input aria-label="Recovery draft" /></label>
    <button onClick={() => setFailure(new TypeError('Failed to fetch dynamically imported module: /assets/old.js'))}>Break old module</button>
    <button onClick={() => setFailure(new Error('Synthetic render failure'))}>Break render</button>
    <button onClick={() => setLoadModule(true)}>Load old lazy module</button>
  </section>;
}

export function StaleTabFixture() {
  useEffect(() => staleTabRecovery.start(), []);
  const checkSession = async () => {
    try {
      await apiFetchJson('/api/system/status');
      staleTabRecovery.sessionValidated();
    } catch (error) { staleTabRecovery.recoverSessionError(error); }
  };
  return <main>
    <button onClick={() => { void checkSession(); }}>Check session</button>
    <button onClick={() => window.dispatchEvent(new Event('online'))}>Wake old tab</button>
    <button onClick={() => window.dispatchEvent(Object.assign(new Event('vite:preloadError', { cancelable: true }),
      { payload: new TypeError('Failed to fetch dynamically imported module') }))}>Break preloaded module</button>
    <WorkspaceErrorBoundary label="Application" listenForChunkErrors
      onRecoverError={staleTabRecovery.recoverChunkError}><RecoveryEditor /></WorkspaceErrorBoundary>
  </main>;
}