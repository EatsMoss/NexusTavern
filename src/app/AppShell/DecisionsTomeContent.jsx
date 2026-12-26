import React, { lazy, Suspense, useState } from 'react';
import { readDecisionTree, saveDecisionTree } from '@core/chats/decisionTree.js';
import { ProgressIndicator } from '@ui/index.js';

const LazyDecisionTreePanel = lazy(() =>
  import('@features/decision-tree/DecisionTreePanel.jsx').then((m) => ({
    default: m.DecisionTreePanel,
  })),
);

export function DecisionsTomeContent(props) {
  const [config, setConfig] = useState(readDecisionTree);

  function save(tree) {
    saveDecisionTree(tree);
    setConfig(tree);
  }

  return (
    <Suspense fallback={<ProgressIndicator variant="linear" size="sm"
      ariaLabel="Load decision tree" />}>
      <LazyDecisionTreePanel {...props} config={config} onSave={save} />
    </Suspense>
  );
}
