import React from 'react';
import { createRoot } from 'react-dom/client';
import { DevHost } from './browser.jsx';
createRoot(document.getElementById('root')).render(<DevHost />);
