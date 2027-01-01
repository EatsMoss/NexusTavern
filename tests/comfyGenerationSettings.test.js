import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const read = (relative) => fs.readFile(new URL(`../${relative}`, import.meta.url), 'utf8');

test('image settings gear precedes ratio and reuses the plugin generation fields through the shell', async () => {
  const [card, viewport, shell, fields, control, kit, sandbox] = await Promise.all([
    read('src/ui/organisms/ChatMessageCard/ChatMessageCard.jsx'),
    read('src/features/chat/ChatViewport.jsx'), read('src/app/AppShell/CenterWorkspaceSheets.jsx'),
    read('src/features/comfyui/ComfyWorkflowFields.jsx'),
    read('src/ui/molecules/ImageGenerationSettingsControl/ImageGenerationSettingsControl.jsx'),
    read('src/ui/index.js'), read('src/ui/tokens/TokenSandbox.jsx'),
  ]);
  assert.match(card, /leadingControls=\{<>\s*<ImageGenerationSettingsControl[\s\S]*<ImageAspectRatioControl/);
  assert.match(card, /prev.renderImageGenerationSettings === next.renderImageGenerationSettings/);
  assert.doesNotMatch(card + viewport, /@features\/comfyui/);
  assert.match(viewport, /renderImageGenerationSettings=\{renderImageGenerationSettings\}/);
  assert.match(shell, /<ComfyWorkflowFields[\s\S]*workspace=\{comfyWorkspace\} generationOnly/);
  assert.match(fields, /!generationOnly && <SettingsGroup title="Workflow Setup"/);
  assert.match(fields, /<SettingsExpander title="Models"/);
  assert.match(control, /<PopoverSheet icon="settings" title="Generation Settings"/);
  assert.match(control, /appearance="picker"/);
  assert.match(kit, /export \{ ImageGenerationSettingsControl \}/);
  assert.match(sandbox, /renderImageGenerationSettings=\{\(\) => <SettingsGroup surface="plain"/);
  assert.match(fields, /title=\{generationOnly \? undefined : 'Generation Settings'\} icon="sliders" surface=\{generationOnly \? 'plain' : 'container'\}/);
});

test('generation fields share immediate workflow state and synchronize controls without duplicate IDs', async () => {
  const [workspace, fields, typed] = await Promise.all([
    read('src/features/comfyui/useComfyWorkspace.js'), read('src/features/comfyui/ComfyWorkflowFields.jsx'),
    read('src/ui/molecules/TypedValueField/TypedValueField.jsx'),
  ]);
  assert.match(workspace, /saveWorkflow: \(importedAt, settings\) => \{\s*setConfig/);
  assert.match(workspace, /workflowSettings: settings/);
  assert.doesNotMatch(workspace, /workflowSettings: result.config.workflowSettings/);
  assert.match(fields, /const settings = resolveComfySettings\(imported, config.workflowSettings\)/);
  assert.match(fields, /const fieldId = useId\(\)/);
  assert.doesNotMatch(fields, /setSettings/);
  assert.match(typed, /!Object.is\(previousValue, value\)/);
});

test('nested dropdowns remain above their settings popover and do not dismiss it on selection', async () => {
  const [popover, dropdown, css, settingsCss] = await Promise.all([
    read('src/ui/molecules/PopoverSheet/PopoverSheet.jsx'), read('src/ui/molecules/Dropdown/Dropdown.jsx'),
    read('src/ui/molecules/Dropdown/Dropdown.css'),
    read('src/ui/molecules/ImageGenerationSettingsControl/ImageGenerationSettingsControl.css'),
  ]);
  assert.match(popover, /PopoverLayerContext.Provider value=\{layerId\}/);
  assert.match(popover, /dataset.popoverOwner === layerId/);
  assert.match(dropdown, /data-popover-owner=\{popoverOwner \|\| undefined\}/);
  assert.match(css, /\.bb-starred-dropdown-overlay\[data-popover-owner\]\s*\{\s*z-index: 9990/);
  assert.match(popover, /new ResizeObserver\(updatePosition\)/);
  assert.match(popover, /<header className="bb-popover-sheet__header">/);
  assert.match(popover, /<h3 className="bb-popover-sheet__title">\{title\}<\/h3>/);
  assert.match(popover, /<OverlayScrollArea className="bb-popover-sheet__body-wrap"/);
  assert.match(settingsCss, /max-height: min\(500px, calc\(100dvh - 16px\)\)/);
  assert.match(settingsCss, /\.bb-image-generation-settings-trigger\.bb-m3-btn\s*\{\s*display: grid;\s*place-items: center;\s*padding: 0;\s*gap: 0;/);
  assert.match(settingsCss, /\.bb-image-generation-settings-trigger > \.bb-m3-btn__icon\s*\{\s*display: grid;\s*place-items: center;/);
});