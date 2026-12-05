import React from 'react';
import { createRoot } from 'react-dom/client';
import { bootCachedCustomizationEarly } from '@core/customization/customizationDom.js';
import { bootPrivacyModeEarly } from '@core/session/privacyStore.js';
import { App } from './App.jsx';
import { PrivacyMaskFilter } from '@ui/atoms/PrivacyMaskFilter/PrivacyMaskFilter.jsx';
import './styles/base.css';
import './styles/privacy.css';

// Recover cleanly when a lazy chunk hash changes after a rebuild while the tab is open
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    try {
      const key = 'bb_vite_preload_reload_ts';
      const lastTs = Number(window.sessionStorage.getItem(key) || 0);
      if (Date.now() - lastTs > 10000) {
        window.sessionStorage.setItem(key, String(Date.now()));
        window.location.reload();
      }
    } catch {
      window.location.reload();
    }
  });
}

// Apply cached theme, typography, and custom CSS before first React paint (zero flash)
bootCachedCustomizationEarly();
bootPrivacyModeEarly();

const container = document.getElementById('root');
const root = createRoot(container);

root.render(
  <React.StrictMode>
    <PrivacyMaskFilter />
    <App />
  </React.StrictMode>,
);
