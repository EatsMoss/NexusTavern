import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeCustomizationConfig } from '@core/customization/customizationDefaults.js';
import { resolveWorkspaceSurfaceSettings, restoreOpaqueBackdropSurfaces } from '@core/customization/workspaceSurfaces.js';
import { buildDerivedTavernPalette } from '@core/customization/paletteEngine.js';
import { applyCustomizationToDom, resolveStageBackdropDomVars, resolveTomeSurfaceDomVars } from '@core/customization/customizationDom.js';

test('wallpaper surface defaults do not inherit existing opaque plain-stage settings', () => {
  const config = normalizeCustomizationConfig({
    backdropMode: 'image', workspaceFrameOpacity: 100, tomeSurfaceOpacity: 100,
  });
  const surfaces = resolveWorkspaceSurfaceSettings(config);
  assert.equal(surfaces.frameOpacity, 50);
  assert.equal(surfaces.windowOpacity, 67);
  assert.equal(surfaces.frameKey, 'imageWorkspaceFrameOpacity');
  assert.equal(surfaces.windowKey, 'imageWindowOpacity');
  assert.equal(config.workspaceFrameOpacity, 100);
  assert.equal(config.tomeSurfaceOpacity, 100);
});

test('surface settings support the entire 0–100 range and survive storage and background switches', () => {
  for (const [input, expected] of [[0, 0], [23, 23], [100, 100], [-2, 0], [105, 100], [42.8, 43]]) {
    let config = normalizeCustomizationConfig({
      backdropMode: 'image', bgImageFile: 'forest.jpg',
      imageWindowOpacity: input, imageWorkspaceFrameOpacity: input,
      patternWindowOpacity: input, patternWorkspaceFrameOpacity: input,
      tomeSurfaceOpacity: input, workspaceFrameOpacity: 81,
    });
    config = normalizeCustomizationConfig(JSON.parse(JSON.stringify(config)));
    assert.equal(config.tomeSurfaceOpacity, expected);
    for (const backdropMode of ['solid', 'jrpg-pattern', 'image']) {
      config = normalizeCustomizationConfig({ ...config, backdropMode, bgImageFile: 'beach.jpg' });
      const surfaces = resolveWorkspaceSurfaceSettings(config);
      assert.equal(surfaces.windowOpacity, expected);
      assert.equal(surfaces.frameOpacity, backdropMode === 'solid' ? 81 : expected);
      assert.equal(config.imageWindowOpacity, expected);
      assert.equal(config.imageWorkspaceFrameOpacity, expected);
    }
  }
});

test('wallpaper frame and windows resolve independently in both themes and GPU modes', () => {
  for (const themeMode of ['dark', 'light']) {
    for (const lowGpu of [false, true]) {
      for (const [windowOpacity, frameOpacity] of [[67, 50], [0, 100], [100, 0], [0, 0]]) {
        const config = normalizeCustomizationConfig({
          backdropMode: 'image', bgImageFile: 'forest.jpg', themeMode,
          imageWindowOpacity: windowOpacity, imageWorkspaceFrameOpacity: frameOpacity,
        });
        const palette = buildDerivedTavernPalette(config);
        const backdrop = resolveStageBackdropDomVars(config, palette, { lowGpu, authorizeUrl: (url) => url });
        const windows = resolveTomeSurfaceDomVars(config, palette, { lowGpu });
        assert.equal(backdrop.vars['--bb-workspace-frame-opacity'], String(frameOpacity / 100));
        assert.equal(windows.surfaceAlpha, windowOpacity / 100);
        assert.match(windows.vars['--bb-tome-surface-bg'], new RegExp(`, ${windowOpacity / 100}\\)$`));
        assert.equal(windows.vars['--bb-workspace-window-bg'],
          windows.vars['--bb-tome-surface-bg']);
        assert.equal(windows.vars['--bb-chat-window-bg'], windows.vars['--bb-tome-surface-bg']);
        assert.equal(windows.cardAlpha, 1);
        assert.match(palette.vars['--bb-sheet-bg'], /^#/);
      }
    }
  }
});

test('missing wallpaper uses plain-stage surfaces without losing image settings', () => {
  const config = normalizeCustomizationConfig({
    backdropMode: 'image', bgImageFile: 'missing.jpg',
    workspaceFrameOpacity: 91, tomeSurfaceOpacity: 82,
    imageWorkspaceFrameOpacity: 20, imageWindowOpacity: 0,
  });
  const palette = buildDerivedTavernPalette(config);
  const backdrop = resolveStageBackdropDomVars(config, palette, { availableFileSet: new Set(['available.jpg']) });
  const windows = resolveTomeSurfaceDomVars(config, palette, { imageMode: Boolean(backdrop.attrs['data-bg-src']) });
  assert.equal(backdrop.vars['--bb-workspace-frame-opacity'], '0.91');
  assert.equal(windows.surfaceAlpha, 0.82);
  assert.equal(windows.vars['--bb-workspace-window-bg'], windows.vars['--bb-tome-surface-bg']);
  assert.equal(config.imageWindowOpacity, 0);
});

test('DOM application and startup cache follow wallpaper switches and character bindings', () => {
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const vars = new Map();
  const storage = new Map();
  const nodes = new Map();
  Object.defineProperty(globalThis, 'document', { configurable: true, value: {
    documentElement: { style: { setProperty: (key, value) => vars.set(key, value) }, setAttribute() {} },
    head: { querySelectorAll: () => [], appendChild: (node) => nodes.set(node.id, node) },
    getElementById: (id) => nodes.get(id),
    createElement: () => ({}),
    querySelector: () => null,
  } });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    setItem: (key, value) => storage.set(key, value),
  } });
  try {
    const config = normalizeCustomizationConfig({
      workspaceFrameOpacity: 100, tomeSurfaceOpacity: 100,
      imageWorkspaceFrameOpacity: 24, imageWindowOpacity: 0,
      patternWorkspaceFrameOpacity: 24, patternWindowOpacity: 0,
      bgImageFile: 'forest.jpg', bgCharacterBindings: { 'Aura.png': 'beach.jpg' },
    });
    for (const backdropMode of ['image', 'solid', 'jrpg-pattern', 'image']) {
      applyCustomizationToDom({ ...config, backdropMode }, {
        activeCharacterAvatar: 'Aura.png',
        availableBackgroundFiles: new Set(['forest.jpg', 'beach.jpg']),
      });
      assert.equal(vars.get('--bb-workspace-frame-opacity'), backdropMode !== 'solid' ? '0.24' : '1');
      assert.match(vars.get('--bb-tome-surface-bg'), backdropMode !== 'solid' ? /, 0\)$/ : /, 1\)$/);
      const snapshot = JSON.parse(storage.get('nexustavern_early_theme_vars_v1'));
      assert.equal(snapshot.vars['--bb-workspace-window-bg'], vars.get('--bb-workspace-window-bg'));
      assert.equal(snapshot.vars['--bb-workspace-frame-opacity'], vars.get('--bb-workspace-frame-opacity'));
      assert.equal(snapshot.glassStage, backdropMode === 'image' ? 'true' : 'false');
      assert.equal(vars.get('--bb-sheet-bg'), buildDerivedTavernPalette(config).vars['--bb-sheet-bg']);
      if (backdropMode === 'jrpg-pattern') {
        assert.match(vars.get('--bb-stage-pattern-image'), /^url\(/);
        assert.equal(vars.get('--bb-stage-pattern-opacity'), '0.08');
        assert.match(vars.get('--bb-chat-window-bg'), /, 0\)$/);
      } else {
        assert.equal(vars.get('--bb-stage-pattern-image'), 'none');
      }
    }
    // Ambient stage lights also activate data-glass-stage even on solid/pattern backdrops
    applyCustomizationToDom({ ...config, backdropMode: 'solid', ambientLightsEnabled: true });
    assert.equal(JSON.parse(storage.get('nexustavern_early_theme_vars_v1')).ambientLights, 'true');
    assert.equal(JSON.parse(storage.get('nexustavern_early_theme_vars_v1')).glassStage, 'true');
    applyCustomizationToDom({ ...config, backdropMode: 'solid', ambientLightsEnabled: true, system: { lowGpu: true } });
    assert.equal(JSON.parse(storage.get('nexustavern_early_theme_vars_v1')).ambientLights, 'false');
    assert.equal(JSON.parse(storage.get('nexustavern_early_theme_vars_v1')).glassStage, 'false');
  } finally {
    if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
    else delete globalThis.document;
    if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
    else delete globalThis.localStorage;
  }
});

test('workspace UI uses shared fill tokens and mode-specific sliders, not container opacity', () => {
  const source = (relative) => readFileSync(new URL(`../src/${relative}`, import.meta.url), 'utf8');
  const layout = source('ui/layouts/WorkspaceLayout/WorkspaceLayout.css');
  const panel = source('ui/molecules/WorkspacePanel/WorkspacePanel.css');
  const settings = source('features/customization/sections/LayoutAndSurfacesSection.jsx');
  assert.match(layout, /\.bb-chat-window-surface\s*\{[^}]*background-color:\s*var\(--bb-chat-window-bg/);
  assert.match(panel, /background-color:\s*var\(--bb-workspace-panel-bg, var\(--bb-workspace-window-bg/);
  assert.doesNotMatch(panel, /(?:^|\s)opacity:/);
  assert.match(settings, /value=\{surfaces\.windowOpacity\}\s+min=\{0\}/);
  assert.match(settings, /\[surfaces\.windowKey\]: value/);
  assert.match(settings, /\[surfaces\.frameKey\]: value/);
});

test('chat opacity inherits the global window value until explicitly separated', () => {
  assert.equal(normalizeCustomizationConfig({}).separateChatWindowOpacity, false);
  for (const backdropMode of ['solid', 'jrpg-pattern', 'image']) {
    const config = normalizeCustomizationConfig({
      backdropMode, tomeSurfaceOpacity: 81, imageWindowOpacity: 45,
      patternWindowOpacity: 81,
      chatWindowOpacity: 12,
    });
    const inherited = resolveWorkspaceSurfaceSettings(config);
    assert.equal(inherited.chatOpacity, backdropMode === 'image' ? 45 : 81);
    const separated = normalizeCustomizationConfig({ ...config, separateChatWindowOpacity: true });
    assert.equal(resolveWorkspaceSurfaceSettings(separated).chatOpacity, 12);
    const updated = normalizeCustomizationConfig({ ...separated, imageWindowOpacity: 97, tomeSurfaceOpacity: 99, patternWindowOpacity: 99 });
    assert.equal(resolveWorkspaceSurfaceSettings(updated).chatOpacity, 12);
    const restored = normalizeCustomizationConfig({ ...updated, separateChatWindowOpacity: false });
    assert.equal(resolveWorkspaceSurfaceSettings(restored).chatOpacity, backdropMode === 'image' ? 97 : 99);
    assert.equal(restored.chatWindowOpacity, 12);
    const roundTrip = normalizeCustomizationConfig(JSON.parse(JSON.stringify(separated)));
    assert.equal(roundTrip.separateChatWindowOpacity, true);
    assert.equal(roundTrip.chatWindowOpacity, 12);
  }
  for (const [raw, expected] of [[0, 0], [100, 100], [-10, 0], [110, 100], ['invalid', 67]]) {
    assert.equal(normalizeCustomizationConfig({ chatWindowOpacity: raw }).chatWindowOpacity, expected);
  }
});

test('shared window blur respects chat opacity independently and disables unused GPU filters', () => {
  for (const themeMode of ['dark', 'light']) {
    for (const lowGpu of [false, true]) {
      for (const [windowOpacity, chatOpacity] of [[100, 40], [40, 100], [0, 0], [0, 40], [40, 0], [1, 99]]) {
        const config = normalizeCustomizationConfig({
          themeMode, backdropMode: 'image', imageWindowOpacity: windowOpacity,
          separateChatWindowOpacity: true, chatWindowOpacity: chatOpacity, tomeBackdropBlur: 14,
        });
        const palette = buildDerivedTavernPalette(config);
        const dom = resolveTomeSurfaceDomVars(config, palette, { lowGpu });
        assert.equal(dom.vars['--bb-tome-backdrop-filter'], !lowGpu && windowOpacity > 0 && windowOpacity < 100 ? 'blur(14px)' : 'none');
        assert.equal(dom.vars['--bb-chat-window-backdrop-filter'], !lowGpu && chatOpacity > 0 && chatOpacity < 100 ? 'blur(14px)' : 'none');
        assert.equal(dom.vars['--bb-chat-window-bg'],
          resolveTomeSurfaceDomVars(normalizeCustomizationConfig({ ...config, separateChatWindowOpacity: false,
            tomeSurfaceOpacity: chatOpacity, imageWindowOpacity: chatOpacity, patternWindowOpacity: chatOpacity }), palette, { lowGpu }).vars['--bb-tome-surface-bg']);
        assert.equal(dom.surfaceAlpha, windowOpacity / 100);
        const noBlur = resolveTomeSurfaceDomVars({ ...config, tomeBackdropBlur: 0 }, palette);
        assert.equal(noBlur.vars['--bb-tome-backdrop-filter'], 'none');
        assert.equal(noBlur.vars['--bb-chat-window-backdrop-filter'], 'none');
      }
    }
  }
});

test('zero-opacity chat blur uses the effective separate or inherited opacity', () => {
  for (const backdropMode of ['solid', 'jrpg-pattern', 'image']) {
    for (const separateChatWindowOpacity of [false, true]) {
      for (const [windowOpacity, chatWindowOpacity] of [[0, 55], [55, 0], [0, 0]]) {
        const config = normalizeCustomizationConfig({
          backdropMode, separateChatWindowOpacity, chatWindowOpacity,
          tomeSurfaceOpacity: windowOpacity, imageWindowOpacity: windowOpacity, tomeBackdropBlur: 12,
          patternWindowOpacity: windowOpacity,
        });
        const dom = resolveTomeSurfaceDomVars(config, buildDerivedTavernPalette(config));
        const effectiveChatOpacity = separateChatWindowOpacity ? chatWindowOpacity : windowOpacity;
        assert.equal(dom.vars['--bb-chat-window-backdrop-filter'], effectiveChatOpacity === 0 ? 'none' : 'blur(12px)');
        assert.equal(dom.vars['--bb-tome-backdrop-filter'], windowOpacity === 0 ? 'none' : 'blur(12px)');
        assert.equal(dom.vars['--bb-tome-backdrop-blur'], windowOpacity === 0 ? '0px' : '12px');
      }
    }
  }
});

test('pattern defaults reveal the stage independently of opaque plain-stage settings', () => {
  const config = normalizeCustomizationConfig({
    backdropMode: 'jrpg-pattern', workspaceFrameOpacity: 100, tomeSurfaceOpacity: 100,
  });
  const palette = buildDerivedTavernPalette(config);
  const surfaces = resolveWorkspaceSurfaceSettings(config);
  assert.equal(surfaces.patternMode, true);
  assert.equal(surfaces.frameOpacity, 50);
  assert.equal(surfaces.windowOpacity, 67);
  assert.equal(surfaces.chatOpacity, 67);
  assert.equal(resolveStageBackdropDomVars(config, palette).vars['--bb-workspace-frame-opacity'], '0.5');
  const windows = resolveTomeSurfaceDomVars(config, palette);
  assert.equal(windows.surfaceAlpha, 0.67);
  assert.equal(windows.vars['--bb-chat-window-bg'], windows.vars['--bb-tome-surface-bg']);
});

test('pattern is a child of the backdrop above its base fill, not a covered shell pseudo-element', () => {
  const source = (relative) => readFileSync(new URL(`../src/${relative}`, import.meta.url), 'utf8');
  const backdrop = source('ui/atoms/StageBackdrop/StageBackdrop.jsx');
  const css = source('ui/atoms/StageBackdrop/StageBackdrop.css');
  const shell = source('ui/layouts/WorkspaceLayout/WorkspaceLayout.css');
  const ambient = source('ui/atoms/AmbientStageLights/AmbientStageLights.jsx');
  assert.match(backdrop, /effectiveMode === 'jrpg-pattern' && <div className="bb-stage-backdrop__pattern"/);
  assert.match(css, /\.bb-stage-backdrop__pattern\s*\{[^}]*background-image:\s*var\(--bb-stage-pattern-image, none\);[^}]*background-size:\s*var\(--bb-stage-pattern-size, 48px 48px\);[^}]*opacity:\s*var\(--bb-stage-pattern-opacity, 0\)/);
  assert.doesNotMatch(shell, /\.bb-app-shell::before\s*\{/);
  assert.doesNotMatch(shell, /background-image:\s*var\(--bb-stage-pattern-image/);
  assert.match(ambient, /domHasBackdropPattern: root\.getAttribute\('data-backdrop-mode'\) === 'jrpg-pattern'/);
  assert.match(ambient, /domHasBackdropPattern: dom\.domHasBackdropPattern/);
});

test('selecting decorative backdrops restores only 100% fills and preserves separate chat toggle', () => {
  for (const backdropMode of ['image', 'jrpg-pattern']) {
    const base = normalizeCustomizationConfig({
      backdropMode, imageWindowOpacity: 100, imageWorkspaceFrameOpacity: 100,
      patternWindowOpacity: 100, patternWorkspaceFrameOpacity: 100,
      separateChatWindowOpacity: true, chatWindowOpacity: 100,
    });
    const surfaces = resolveWorkspaceSurfaceSettings(base);
    const restored = restoreOpaqueBackdropSurfaces(base, { backdropMode });
    assert.equal(restored[surfaces.frameKey], 50);
    assert.equal(restored[surfaces.windowKey], 67);
    assert.equal(restored.chatWindowOpacity, 67);
    assert.equal(restored.separateChatWindowOpacity, true);
    assert.equal(base[surfaces.frameKey], 100);
    for (const opacity of [0, 32, 99]) {
      const custom = { ...base, [surfaces.frameKey]: opacity, [surfaces.windowKey]: opacity, chatWindowOpacity: opacity };
      assert.deepEqual(restoreOpaqueBackdropSurfaces(custom, { backdropMode }), custom);
    }
    const mixed = { ...base, [surfaces.windowKey]: 42, chatWindowOpacity: 21 };
    const mixedRestored = restoreOpaqueBackdropSurfaces(mixed, { backdropMode });
    assert.equal(mixedRestored[surfaces.frameKey], 50);
    assert.equal(mixedRestored[surfaces.windowKey], 42);
    assert.equal(mixedRestored.chatWindowOpacity, 21);
    assert.strictEqual(restoreOpaqueBackdropSurfaces(base, { [surfaces.windowKey]: 100 }), base);
    assert.strictEqual(restoreOpaqueBackdropSurfaces(base, { backdropMode: 'solid' }), base);
    const inherited = { ...base, separateChatWindowOpacity: false };
    assert.equal(restoreOpaqueBackdropSurfaces(inherited, { backdropMode }).chatWindowOpacity, 100);
    const roundTrip = normalizeCustomizationConfig(JSON.parse(JSON.stringify(restored)));
    assert.equal(roundTrip[surfaces.windowKey], 67);
    assert.equal(roundTrip[surfaces.frameKey], 50);
  }
});

test('shared blur reaches desktop and mobile windows and the separate chat control uses UI-kit', () => {
  const source = (relative) => readFileSync(new URL(`../src/${relative}`, import.meta.url), 'utf8');
  const layout = source('ui/layouts/WorkspaceLayout/WorkspaceLayout.css');
  const mobile = source('app/AppShell/MobileCompactStage.css');
  const settings = source('features/customization/sections/LayoutAndSurfacesSection.jsx');
  assert.match(layout, /\.bb-chat-window-surface\s*\{[^}]*backdrop-filter:\s*var\(--bb-chat-window-backdrop-filter, none\)/);
  for (const selector of ['bb-mobile-pane', 'bb-mobile-scroll-wrap']) {
    assert.match(mobile, new RegExp(`\\.${selector}\\s*\\{[^}]*backdrop-filter:\\s*var\\(--bb-tome-backdrop-filter, none\\)`));
  }
  assert.match(mobile, /\.bb-mobile-chat-window\s*\{[^}]*background:\s*var\(--bb-chat-window-bg, transparent\);[^}]*backdrop-filter:\s*var\(--bb-chat-window-backdrop-filter, none\)/);
  assert.match(settings, /<SettingsExpander\s+title="Separate Chat Window Opacity"/);
  assert.match(settings, /onToggle=\{\(separateChatWindowOpacity\) => updateConfig\(\{ separateChatWindowOpacity \}\)\}/);
  assert.match(settings, /label="Workspace Window Backdrop Blur"/);
});

test('Low-GPU mode suppresses heavy effects by default but honors per-setting overrides', () => {
  const normalized = normalizeCustomizationConfig({
    system: {
      lowGpu: true,
      lowGpuOverrides: { ambientLights: true, bgBlur: true, unknownKey: true, chatEdgeFade: false },
    },
  });
  assert.deepEqual(normalized.system.lowGpuOverrides, { ambientLights: true, bgBlur: true });

  const attrs = new Map();
  const vars = new Map();
  const storage = new Map();
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      documentElement: {
        setAttribute: (k, v) => attrs.set(k, v),
        removeAttribute: (k) => attrs.delete(k),
        style: { setProperty: (k, v) => vars.set(k, v), removeProperty: (k) => vars.delete(k) },
      },
      head: { querySelectorAll: () => [], appendChild: () => {} },
      querySelector: () => null,
      getElementById: () => null,
      createElement: () => ({ setAttribute: () => {}, remove: () => {} }),
    },
  });
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, String(v)) },
  });
  try {
    const base = {
      backdropMode: 'image',
      bgImageFile: 'night.png',
      bgBlur: 10,
      mesBgOpacity: 60,
      mesBackdropBlur: 8,
      chatEdgeFade: true,
      imageWindowOpacity: 60,
      tomeBackdropBlur: 12,
      ambientLightsEnabled: true,
      system: { lowGpu: true, lowGpuOverrides: {} },
    };
    applyCustomizationToDom(base);
    assert.equal(attrs.get('data-ambient-lights'), 'false');
    assert.equal(attrs.get('data-hide-edge-fade'), 'true');
    assert.equal(attrs.get('data-mes-blur'), 'false');
    assert.equal(attrs.get('data-tome-blur'), 'false');
    assert.equal(vars.get('--bb-bg-blur'), '0px');

    applyCustomizationToDom({
      ...base,
      system: {
        lowGpu: true,
        lowGpuOverrides: {
          ambientLights: true,
          chatEdgeFade: true,
          mesBackdropBlur: true,
          tomeBackdropBlur: true,
          bgBlur: true,
        },
      },
    });
    assert.equal(attrs.get('data-ambient-lights'), 'true');
    assert.equal(attrs.get('data-hide-edge-fade'), 'false');
    assert.equal(attrs.get('data-mes-blur'), 'true');
    assert.equal(attrs.get('data-tome-blur'), 'true');
    assert.equal(vars.get('--bb-bg-blur'), '10px');
  } finally {
    if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
    else delete globalThis.document;
    if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
    else delete globalThis.localStorage;
  }
});