import React, { lazy, Suspense, useState } from 'react';
import { readDecisionTree, saveDecisionTree } from '@core/chats/decisionTree.js';
import { ProgressIndicator } from '@ui/index.js';
// React.lazy expects a default export. The panel uses a named export.
const LazyDecisionTreePanel = lazy(() =>
  import('@features/decision-tree/DecisionTreePanel.jsx').then((m) => ({
    default: m.DecisionTreePanel,
  })),
);

export function DecisionsTomeContent(props) {
  const [config, setConfig] = useState(readDecisionTree);
  // A failed storage write must leave the previous React state intact.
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
