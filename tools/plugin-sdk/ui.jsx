import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { PLUGIN_THEME_TOKENS, validatePluginTheme } from '../../src/core/plugins/themeContracts.js';
export { Button } from '../../src/ui/atoms/Button/Button.jsx';
export { Input, Textarea } from '../../src/ui/atoms/Input/Input.jsx';
export { Switch } from '../../src/ui/atoms/Switch/Switch.jsx';
export { Badge } from '../../src/ui/atoms/Badge/Badge.jsx';
export { Checkbox } from '../../src/ui/atoms/Checkbox/Checkbox.jsx';
import '../../src/styles/tokens.css';
import './ui.css';

/** Controlled, plugin-local selection. Never changes the API Hub's active target. */
export function PluginModelPicker({ targets, value, onChange, disabled = false,
  label = 'Connection / model', placeholder = 'Choose a model', className = '' }) {
  const selected = targets.findIndex((target) => target.connectionId === value?.connectionId && target.modelId === value?.modelId);
  const groups = new Map();
  targets.forEach((target, index) => {
    if (!groups.has(target.connectionId)) groups.set(target.connectionId, { name: target.connectionName, models: [] });
    groups.get(target.connectionId).models.push({ target, index });
  });
  return <label className={`plugin-model-picker ${className}`}>
    <span>{label}</span>
    <select value={selected < 0 ? '' : String(selected)} disabled={disabled || targets.length === 0}
      onChange={(event) => {
        const target = event.target.value === '' ? null : targets[Number(event.target.value)];
        if (target) onChange({ connectionId: target.connectionId, modelId: target.modelId });
      }}>
      <option value="" disabled>{placeholder}</option>
      {[...groups].map(([id, group]) => <optgroup key={id} label={group.name}>
        {group.models.map(({ target, index }) => <option key={index} value={String(index)}>
          {target.modelName}{target.isCurrent ? ' (active)' : ''}
        </option>)}
      </optgroup>)}
    </select>
  </label>;
}

class PanelBoundary extends React.Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <p role="alert">Plugin panel failed. Disable and enable it to retry.</p> : this.props.children; }
}

function applyTheme(raw) {
  const theme = validatePluginTheme(raw);
  document.documentElement.dataset.theme = theme.mode;
  document.documentElement.dataset.reducedMotion = String(theme.reducedMotion);
  for (const key of PLUGIN_THEME_TOKENS) {
    if (theme.tokens[key]) document.documentElement.style.setProperty(key, theme.tokens[key]);
    else document.documentElement.style.removeProperty(key);
  }
  return theme;
}

/** Each plugin owns exactly one root inside its document. Never mount into parent or share host React state. */
export async function mountPluginPanel(api, element, Component) {
  if (!api?.signal || typeof api.onDispose !== 'function' || !element || typeof Component !== 'function') {
    throw new TypeError('Supply a bound plugin API, document element and panel component.');
  }
  let closed = false;
  let root;
  let unsubscribe;
  const close = () => {
    if (closed) return;
    closed = true; api.signal.removeEventListener('abort', close);
    root?.unmount(); void unsubscribe?.().catch(() => {});
  };
  api.onDispose(close); api.signal.addEventListener('abort', close, { once: true });
  try {
    applyTheme(await api.ui.getTheme());
    unsubscribe = await api.ui.subscribeTheme(async () => {
      try { const theme = await api.ui.getTheme(); if (!closed) applyTheme(theme); } catch { /* Retain last valid presentation. */ }
    });
    if (closed || api.signal.aborted) { void unsubscribe().catch(() => {}); close(); return; }
    root = createRoot(element); root.render(<PanelBoundary><Component api={api} /></PanelBoundary>);
  } catch (error) { close(); throw error; }
}

export function usePluginTheme(api) {
  const [theme, setTheme] = useState(null);
  useEffect(() => {
    const read = () => setTheme({ mode: document.documentElement.dataset.theme,
      reducedMotion: document.documentElement.dataset.reducedMotion === 'true' });
    read();
    const observer = new MutationObserver(read);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-reduced-motion', 'style'] });
    return () => observer.disconnect();
  }, [api]);
  return theme;
}
