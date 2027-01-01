import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');

test('category workspace owns reference geometry and all its semantic tokens exist', () => {
  const css = read('ui/layouts/CategoryWorkspace/CategoryWorkspace.css');
  const tokens = read('styles/tokens.css');
  for (const name of new Set(css.match(/--bb-category-[\w-]+/g))) {
    assert.ok(tokens.includes(`${name}:`), `Missing token ${name}`);
  }
  assert.doesNotMatch(css.replace(/@media[^{]+/g, ''), /\d+px/);
  const plugins = read('app/AppShell/PluginsWorkspace.css');
  assert.doesNotMatch(plugins.replace(/@media[^{]+/g, ''), /\d+px/);
  const settings = read('features/customization/SettingsTomePanel.css');
  assert.doesNotMatch(settings, /--bb-settings-content-width:\s*760px|flex:\s*0 0 224px/);
});

test('both workspaces compose the shared layout without moving domain logic into UI', () => {
  const settings = read('features/customization/SettingsTomePanel.jsx');
  const plugins = read('app/AppShell/PluginsTomeContent.jsx');
  for (const part of ['CategoryWorkspaceSidebar', 'CategoryWorkspaceTitle', 'CategoryWorkspaceItem',
    'CategoryWorkspaceMain', 'CategoryWorkspacePath', 'CategoryWorkspaceHeader', 'CategoryWorkspaceScroll']) {
    assert.ok(settings.includes(part), `Settings missing ${part}`);
    assert.ok(plugins.includes(part), `Plugins missing ${part}`);
  }
  assert.ok(settings.includes('bb-category-workspace__crumbs'), 'Settings missing breadcrumbs');
  assert.ok(plugins.includes('bb-category-workspace__crumbs'), 'Plugins missing breadcrumbs');
  const ui = read('ui/layouts/CategoryWorkspace/CategoryWorkspace.jsx');
  assert.doesNotMatch(ui, /@features|pluginManager|customization|SETTINGS_CATEGORY/);
  assert.match(ui, /<OverlayScrollArea/);
  assert.match(ui, /<EditorModal/);
  assert.match(ui, /bb-category-workspace-modal/);
  assert.match(read('ui/layouts/CategoryWorkspace/CategoryWorkspace.css'), /max-height:\s*min\(var\(--bb-category-modal-max-height\)/);
  assert.ok(read('ui/tokens/TokenSandbox.jsx').includes('<CategoryWorkspaceShowcase />'));
});