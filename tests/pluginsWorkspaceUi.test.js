import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('desktop plugin navigation opens a separate modal without replacing the left page', () => {
  const shell = read('src/app/AppShell/AppShell.jsx');
  assert.match(shell, /if \(id === 'extensions' && layoutMode !== 'compact'\) \{\s*setPluginsOpen\(true\);\s*return;/);
  assert.match(shell, /<PluginsWorkspace open=\{pluginsOpen\}/);
  assert.match(shell, /leftTomeSharedProps\.pluginsProps/);
  const workspace = read('src/app/AppShell/PluginsWorkspace.jsx');
  assert.match(workspace, /<CategoryWorkspaceModal open=\{open\} title="Plugins" widthStorageKey="plugins"/);
  assert.match(workspace, /<PluginsTomeContent .*workspace onClose=\{onClose\}/);
  assert.match(read('src/app/AppShell/LeftTomeContent.jsx'), /leftTab === 'extensions' && <PluginsTomeContent .*workspace/);
});

test('workspace back navigation precedes the path and preserves subscreen behavior without duplicate buttons', () => {
  const content = read('src/app/AppShell/PluginsTomeContent.jsx');
  assert.match(content, /const goBack = \(\) => \{ setEnableExtensionId\(null\); setActiveExtensionId\(null\); \}/);
  assert.match(content, /const detailNavigation = \{ onBack: goBack, hideBackButton: workspace \}/);
  assert.match(content, /<CategoryWorkspacePath[^>]*>\s*\{!managerView && activeExtensionId && <Button[^>]*aria-label="Back to Plugins"[^>]*onClick=\{goBack\}/);
  assert.equal((content.match(/\{\.\.\.detailNavigation\}/g) || []).length, 6);
  assert.match(read('src/ui/molecules/PanelScreenHeader/PanelScreenHeader.jsx'), /onBack && !hideBackButton/);
});

test('categorized plugins embed management without introducing a second modal or focus trap', () => {
  const content = read('src/app/AppShell/PluginsTomeContent.jsx');
  assert.match(content, /aria-label="Plugin categories"/);
  assert.match(content, /className="bb-plugins-workspace__manage"/);
  assert.match(content, /embedded=\{workspace\}/);
  const manager = read('src/ui/organisms/PluginManagerPanel/PluginManagerModal.jsx');
  assert.match(manager, /const Container = embedded \? 'section' : Modal/);
  assert.match(manager, /if \(embedded\) return \(\) => \{ operation\.current\?\.abort\(\); \}/);
  const managerCss = read('src/ui/organisms/PluginManagerPanel/PluginManagerPanel.css');
  assert.match(managerCss, /\.bb-plugin-manager \.bb-settings-card__row:not\(:has\(\.bb-settings-card__icon\)\)\s*\{\s*padding-inline:\s*var\(--bb-space-3\);/);
});