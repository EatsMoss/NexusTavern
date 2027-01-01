import React from 'react';
import { createRoot } from 'react-dom/client';
import { bootCachedCustomizationEarly } from '@core/customization/customizationDom.js';
import { bootPrivacyModeEarly } from '@core/session/privacyStore.js';
import { staleTabRecovery } from '@core/session/staleTabRecovery.js';
import { App } from './App.jsx';
import { PrivacyMaskFilter } from '@ui/atoms/PrivacyMaskFilter/PrivacyMaskFilter.jsx';
import { WorkspaceErrorBoundary } from '@ui/organisms/WorkspaceErrorBoundary/WorkspaceErrorBoundary.jsx';
import './styles/base.css';
import './styles/privacy.css';

// Apply cached theme, typography, and custom CSS before first React paint (zero flash)
bootCachedCustomizationEarly();
bootPrivacyModeEarly();
staleTabRecovery.start();

const container = document.getElementById('root');
const root = createRoot(container);

root.render(
  <React.StrictMode>
    <PrivacyMaskFilter />
    <WorkspaceErrorBoundary label="Application" listenForChunkErrors
      onRecoverError={staleTabRecovery.recoverChunkError}><App /></WorkspaceErrorBoundary>
  </React.StrictMode>,
);
