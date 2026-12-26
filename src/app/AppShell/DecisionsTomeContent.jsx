import React, { lazy, Suspense, useEffect, useState } from 'react';
import { decisionApi } from '@core/api/decisionApi.js';
import {
  Button, PanelScreenHeader, ProgressIndicator, SettingsGroup,
} from '@ui/index.js';

const LazyDecisionTreePanel = lazy(() =>
  import('@features/decision-tree/DecisionTreePanel.jsx').then((m) => ({
    default: m.DecisionTreePanel,
  })),
);
let pendingTreeSave;

function DecisionTreeStatus({ icon, onBack, error, retry }) {
  return (
    <div className="bb-tome-plugins-stack">
      <PanelScreenHeader title="Decision Tree" icon={icon}
        backLabel="Back to Plugins" onBack={onBack} />
      {error ? (
        <SettingsGroup title="Decision tree unavailable" padded>
          <p role="alert">{error}</p>
          <Button size="sm" onClick={retry}>Retry</Button>
        </SettingsGroup>
      ) : (
        <ProgressIndicator variant="linear" size="sm" ariaLabel="Load decision tree" />
      )}
    </div>
  );
}

export function DecisionsTomeContent({ onBack, ...props }) {
  const [config, setConfig] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (error) return;
    const controller = new AbortController();
    const { signal } = controller;
    // Mobile Back can close the view before a write completes.
    Promise.resolve(pendingTreeSave).catch(() => {}).then(async () => {
      if (signal.aborted) return;
      const tree = await decisionApi.tree({ signal });
      if (!signal.aborted) setConfig(tree);
    }).catch((err) => {
      if (!signal.aborted) setError(err?.message || 'Could not load the decision tree.');
    });
    return () => controller.abort();
  }, [error]);

  async function save(nextConfig) {
    if (pendingTreeSave) throw new Error('A decision tree save is in progress.');
    pendingTreeSave = decisionApi.tree({ method: 'PUT', body: nextConfig });
    try {
      setConfig(await pendingTreeSave);
    } finally {
      pendingTreeSave = undefined;
    }
  }

  if (!config) {
    return <DecisionTreeStatus icon="codeBranch" onBack={onBack} error={error}
      retry={() => setError('')} />;
  }
  return (
    <Suspense fallback={<DecisionTreeStatus onBack={onBack} />}>
      <LazyDecisionTreePanel {...props} onBack={onBack} config={config} onSave={save} />
    </Suspense>
  );
}
