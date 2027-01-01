import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILTIN_THEME_PRESETS,
  DEFAULT_CUSTOMIZATION_CONFIG,
  normalizeCustomizationConfig,
  parseGoogleFontUrl,
  resolveEffectiveThemeConfig,
} from '@core/customization/customizationDefaults.js';
import {
  DEFAULT_STREAMING_TIMEOUT_SETTINGS,
  STREAMING_TIMEOUT_LIMITS,
  normalizeStreamingTimeoutSettings,
} from '@core/customization/streamingTimeoutSettings.js';
import {
  buildDerivedTavernPalette,
  resolveEffectiveAmbientLightColors,
  resolveEffectiveChatTextColors,
  resolveWorkspaceFrameColor,
  hexToRgb,
} from '@core/customization/paletteEngine.js';
import {
  deriveThemeSeedsFromClusters,
  extractColorClustersFromRgbSamples,
} from '@core/customization/portraitPalette.js';
import {
  JRPG_BACKDROP_PATTERNS,
  buildJrpgPatternDataUri,
} from '@core/customization/jrpgPatterns.js';
import {
  applyCustomizationToDom,
  resolveAmbientLightsDomVars,
  resolveMessageSurfaceDomVars,
  resolveSurfaceBackdropFilter,
  resolveTomeSurfaceDomVars,
  resolveStageBackdropDomVars,
} from '@core/customization/customizationDom.js';
import {
  readCachedCustomization,
  writeCachedCustomization,
} from '@core/customization/customizationApi.js';
import {
  decorateInlineText,
  tokenizeStreamingInline,
  applyTextFormattingRules,
  decoratorStyles,
} from '@core/messages/messageDecorator.js';

test('customizationCore — Indigo Slate default, automatic palette engine & RP apostrophes/formatting', async (t) => {
  await t.test('persists the optional last-message opacity exception without changing history', () => {
    assert.equal(normalizeCustomizationConfig({}).keepLastMessageOpaque, false);
    assert.equal(normalizeCustomizationConfig({ keepLastMessageOpaque: 'true' }).keepLastMessageOpaque, false);
    for (const themeMode of ['dark', 'light']) {
      for (const lowGpu of [false, true]) {
        for (const keepLastMessageOpaque of [false, true]) {
          const cfg = normalizeCustomizationConfig(JSON.parse(JSON.stringify({
            themeMode, mesBgOpacity: 35, mesBackdropBlur: 12, keepLastMessageOpaque,
          })));
          assert.equal(cfg.keepLastMessageOpaque, keepLastMessageOpaque);
          const { vars } = resolveMessageSurfaceDomVars(cfg, buildDerivedTavernPalette(cfg), { lowGpu });
          assert.equal(vars['--bb-mes-bg-opacity'], '0.35');
          assert.equal(vars['--bb-last-mes-bg-opacity'], keepLastMessageOpaque ? '1' : '0.35');
          assert.match(vars['--bb-last-mes-card-bg'], keepLastMessageOpaque ? /, 1\)$/ : /, 0\.35\)$/);
          assert.equal(vars['--bb-last-mes-backdrop-filter'], keepLastMessageOpaque || lowGpu ? 'none' : 'blur(12px)');
        }
      }
    }
  });
  await t.test('adds streaming timeout defaults to new and older customization configs', () => {
    const defaults = {
      streamingInitialWaitSeconds: 15,
      streamingRetryCountdownSeconds: 5,
      streamingMaxRetries: 3,
      streamingInactivityTimeoutSeconds: 240,
    };
    assert.deepEqual(DEFAULT_STREAMING_TIMEOUT_SETTINGS, defaults);
    assert.deepEqual(STREAMING_TIMEOUT_LIMITS, {
      streamingInitialWaitSeconds: { min: 1, max: 600 },
      streamingRetryCountdownSeconds: { min: 1, max: 60 },
      streamingMaxRetries: { min: 0, max: 10 },
      streamingInactivityTimeoutSeconds: { min: 1, max: 3600 },
    });
    for (const raw of [undefined, {}, { chatAndAi: null }, { chatAndAi: { smoothStreaming: false } }]) {
      const ai = normalizeCustomizationConfig(raw).chatAndAi;
      for (const [field, value] of Object.entries(defaults)) {
        assert.equal(DEFAULT_CUSTOMIZATION_CONFIG.chatAndAi[field], value);
        assert.equal(ai[field], value);
      }
    }
    assert.equal(normalizeCustomizationConfig({ chatAndAi: { smoothStreaming: false } }).chatAndAi.smoothStreaming, false);
  });

  await t.test('normalizes streaming timeouts to bounded whole numbers without coercing empty or malformed values', () => {
    for (const [field, { min, max }] of Object.entries(STREAMING_TIMEOUT_LIMITS)) {
      const cases = [
        [min, min], [max, max], [-20, min], [max + 100, max],
        [3.4, 3], [3.5, 4], [' 6 ', 6], ['6.8', 7],
        [0, min], ['0', min], [Number.MAX_VALUE, max], [-Number.MAX_VALUE, min],
      ];
      for (const [raw, expected] of cases) {
        assert.equal(normalizeCustomizationConfig({ chatAndAi: { [field]: raw } }).chatAndAi[field], expected);
      }
      for (const raw of [undefined, null, '', '   ', 'invalid', 'NaN', 'Infinity', true, false, [], [6], {}, NaN, Infinity, -Infinity]) {
        assert.equal(normalizeCustomizationConfig({ chatAndAi: { [field]: raw } }).chatAndAi[field], DEFAULT_STREAMING_TIMEOUT_SETTINGS[field]);
      }
    }
    for (const raw of [undefined, null, false, 'invalid']) {
      assert.deepEqual(normalizeStreamingTimeoutSettings(raw), DEFAULT_STREAMING_TIMEOUT_SETTINGS);
    }
  });

  await t.test('preserves retry disablement, timeout values and unrelated chat settings through JSON round trips', () => {
    const values = {
      streamingInitialWaitSeconds: 31,
      streamingRetryCountdownSeconds: 9,
      streamingMaxRetries: 0,
      streamingInactivityTimeoutSeconds: 480,
    };
    const config = normalizeCustomizationConfig({
      chatAndAi: { ...values, enterToSend: 'ctrl-enter', promptCaching: { enabled: false } },
    });
    const restored = normalizeCustomizationConfig(JSON.parse(JSON.stringify(config)));
    for (const [field, value] of Object.entries(values)) assert.equal(restored.chatAndAi[field], value);
    assert.equal(restored.chatAndAi.enterToSend, 'ctrl-enter');
    assert.equal(restored.chatAndAi.promptCaching.enabled, false);
    assert.deepEqual(normalizeCustomizationConfig(restored), restored);
  });

  await t.test('preserves Custom CSS beyond 60,000 characters through normalization and JSON round trips', () => {
    const finalRule = '*/\n:root { --css-limit-test: "🌸"; }';
    for (const length of [59_999, 60_000, 60_001, 250_000, 1_000_000]) {
      const customCss = `/*${'x'.repeat(length - 2 - finalRule.length)}${finalRule}`;
      for (const customCssEnabled of [false, true]) {
        const cfg = normalizeCustomizationConfig({ customCss, customCssEnabled });
        assert.equal(cfg.customCss, customCss);
        assert.equal(cfg.customCssEnabled, customCssEnabled);
        assert.equal(normalizeCustomizationConfig(JSON.parse(JSON.stringify(cfg))).customCss, customCss);
      }
    }
    for (const customCss of [undefined, null, 123, false, [], {}]) {
      assert.equal(normalizeCustomizationConfig({ customCss }).customCss, '');
    }
    assert.equal(normalizeCustomizationConfig({ customCss: '' }).customCss, '');
  });

  await t.test('caches and applies the full long Custom CSS stylesheet, including its final rule', () => {
    const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
    const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    const nodes = new Map();
    const storage = new Map();
    Object.defineProperty(globalThis, 'document', { configurable: true, value: {
      documentElement: { style: { setProperty() {} }, setAttribute() {} },
      head: { querySelectorAll: () => [], appendChild: (node) => nodes.set(node.id, node) },
      getElementById: (id) => nodes.get(id),
      createElement: () => ({}),
      querySelector: () => null,
    } });
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
      setItem: (key, value) => storage.set(key, value),
      getItem: (key) => storage.get(key) ?? null,
    } });
    try {
      const customCss = `/*${'x'.repeat(250_000)}*/\n:root { --css-limit-test: 1; }`;
      writeCachedCustomization({ customCss, customCssEnabled: true });
      const cfg = readCachedCustomization();
      assert.equal(cfg.customCss, customCss);
      applyCustomizationToDom(cfg);
      const style = nodes.get('bb-user-custom-css');
      assert.equal(style.textContent, customCss);
      applyCustomizationToDom({ ...cfg, customCssEnabled: false });
      assert.equal(style.textContent, '');
      assert.equal(readCachedCustomization().customCss, customCss);
      applyCustomizationToDom(cfg);
      assert.equal(nodes.get('bb-user-custom-css'), style);
      assert.equal(style.textContent, customCss);
    } finally {
      if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
      else delete globalThis.document;
      if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
      else delete globalThis.localStorage;
    }
  });

  await t.test('darkens the darkest window surface, including custom palettes with a darker center', () => {
    assert.equal(resolveWorkspaceFrameColor({
      slots: { bgDeepHex: '#202020' },
      vars: { '--md-sys-color-surface-container-low': 'rgba(100, 100, 100, 0.84)' },
    }), '#1A1A1A');
    assert.equal(resolveWorkspaceFrameColor({
      slots: { bgDeepHex: '#AAAAAA' },
      vars: { '--md-sys-color-surface-container-low': '#101010' },
    }), '#0D0D0D');
    const luminance = ({ r, g, b }) => {
      const linear = (channel) => {
        const v = channel / 255;
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      };
      return linear(r) * 0.2126 + linear(g) * 0.7152 + linear(b) * 0.0722;
    };
    for (const preset of BUILTIN_THEME_PRESETS) {
      for (const themeMode of ['dark', 'light']) {
        const palette = buildDerivedTavernPalette({ ...preset, themeMode });
        const frame = hexToRgb(resolveWorkspaceFrameColor(palette));
        const centerColor = palette.vars['--md-sys-color-surface-container-low'];
        const channels = /^rgba?\((\d+), (\d+), (\d+)/.exec(centerColor);
        const center = channels
          ? { r: +channels[1], g: +channels[2], b: +channels[3] }
          : hexToRgb(centerColor);
        const side = hexToRgb(palette.slots.bgDeepHex);
        assert.ok(luminance(frame) < luminance(side), `${preset.id}/${themeMode}: side`);
        assert.ok(luminance(frame) < luminance(center), `${preset.id}/${themeMode}: center`);
      }
    }
  });

  await t.test('normalizes frame opacity independently and preserves it through a storage round trip', () => {
    assert.equal(normalizeCustomizationConfig({}).workspaceFrameOpacity, 100);
    for (const [raw, expected] of [[0, 0], [43, 43], [100, 100], [-10, 0], [180, 100], [42.7, 43], ['invalid', 100]]) {
      const cfg = normalizeCustomizationConfig({ workspaceFrameOpacity: raw });
      assert.equal(cfg.workspaceFrameOpacity, expected);
      assert.equal(normalizeCustomizationConfig(JSON.parse(JSON.stringify(cfg))).workspaceFrameOpacity, expected);
      assert.equal(cfg.tomeSurfaceOpacity, DEFAULT_CUSTOMIZATION_CONFIG.tomeSurfaceOpacity);
      assert.equal(cfg.mesBgOpacity, DEFAULT_CUSTOMIZATION_CONFIG.mesBgOpacity);
    }
  });

  await t.test('applies frame opacity across background modes and Dark/Light themes without altering background effects', () => {
    for (const themeMode of ['dark', 'light']) {
      for (const backdropMode of ['solid', 'jrpg-pattern', 'image']) {
        for (const workspaceFrameOpacity of [0, 43, 100]) {
          const cfg = normalizeCustomizationConfig({ themeMode, backdropMode, workspaceFrameOpacity, imageWorkspaceFrameOpacity: workspaceFrameOpacity, patternWorkspaceFrameOpacity: workspaceFrameOpacity, bgImageFile: 'frame-test.jpg' });
          const palette = buildDerivedTavernPalette(cfg);
          const options = { authorizeUrl: (url) => url };
          const dom = resolveStageBackdropDomVars(cfg, palette, options);
          const opaque = resolveStageBackdropDomVars({ ...cfg, workspaceFrameOpacity: 100, imageWorkspaceFrameOpacity: 100, patternWorkspaceFrameOpacity: 100 }, palette, options);
          assert.equal(dom.vars['--bb-workspace-frame-opacity'], String(workspaceFrameOpacity / 100));
          const { '--bb-workspace-frame-opacity': _opacity, ...backgroundVars } = dom.vars;
          const { '--bb-workspace-frame-opacity': _opaqueOpacity, ...opaqueBackgroundVars } = opaque.vars;
          assert.deepEqual(backgroundVars, opaqueBackgroundVars);
          assert.deepEqual(dom.attrs, opaque.attrs);
          assert.ok(palette.vars['--md-sys-color-surface-container-lowest']);
        }
      }
    }
  });

  await t.test('updates the frame DOM token and caches it for startup while theme colors follow the active preset', () => {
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
      for (const workspaceFrameOpacity of [0, 43, 100]) {
        applyCustomizationToDom({ workspaceFrameOpacity });
        assert.equal(vars.get('--bb-workspace-frame-opacity'), String(workspaceFrameOpacity / 100));
        assert.equal(vars.get('--bb-workspace-frame-bg'), resolveWorkspaceFrameColor(buildDerivedTavernPalette(DEFAULT_CUSTOMIZATION_CONFIG)));
        const snapshot = JSON.parse(storage.get('nexustavern_early_theme_vars_v1'));
        assert.equal(snapshot.vars['--bb-workspace-frame-opacity'], String(workspaceFrameOpacity / 100));
        assert.equal(snapshot.vars['--bb-workspace-frame-bg'], vars.get('--bb-workspace-frame-bg'));
      }
      const darkSurface = vars.get('--md-sys-color-surface-container-lowest');
      applyCustomizationToDom({ workspaceFrameOpacity: 43, themeMode: 'light' });
      assert.notEqual(vars.get('--md-sys-color-surface-container-lowest'), darkSurface);
      applyCustomizationToDom({ workspaceFrameOpacity: 43 }, { characterThemePresetId: 'bronze-tome' });
      const expected = buildDerivedTavernPalette(BUILTIN_THEME_PRESETS.find((preset) => preset.id === 'bronze-tome'));
      assert.equal(vars.get('--md-sys-color-surface-container-lowest'), expected.vars['--md-sys-color-surface-container-lowest']);
      assert.equal(vars.get('--bb-workspace-frame-bg'), resolveWorkspaceFrameColor(expected));
      assert.equal(vars.get('--bb-workspace-frame-opacity'), '0.43');
    } finally {
      if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
      else delete globalThis.document;
      if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
      else delete globalThis.localStorage;
    }
  });

  await t.test('keeps Indigo Slate as default and enables ST Formatting hygiene rules by default', () => {
    const cfg = normalizeCustomizationConfig({});
    assert.equal(cfg.activePresetId, 'indigo-slate');
    assert.equal(cfg.primaryColor, '#6D6D83');
    assert.equal(cfg.accentColor, '#6575B3');
    assert.equal(cfg.chatAndAi.trimSpaces, true);
    assert.equal(cfg.chatAndAi.collapseNewlines, true);
    assert.equal(cfg.chatAndAi.autoFixMarkdown, true);
    assert.equal(cfg.chatAndAi.floatingChatAvatar, true);
    assert.equal(cfg.chatAndAi.characterEnterAnimationsEnabled, true);
    assert.equal(cfg.chatAndAi.characterEnterPortraitMode, 'full');
    assert.equal('characterEnterBranchNotify' in cfg.chatAndAi, false);
    assert.equal('characterEnterBranchStyle' in cfg.chatAndAi, false);
    assert.equal(BUILTIN_THEME_PRESETS[0].id, 'indigo-slate');
    assert.ok(BUILTIN_THEME_PRESETS.some((p) => p.id === 'bronze-tome'));
    assert.ok(BUILTIN_THEME_PRESETS.some((p) => p.id === 'crimson-eclipse'));
    assert.ok(BUILTIN_THEME_PRESETS.some((p) => p.id === 'abyssal-void'));
    assert.ok(BUILTIN_THEME_PRESETS.some((p) => p.id === 'corrupted-purple'));

    const customEnter = normalizeCustomizationConfig({
      chatAndAi: {
        floatingChatAvatar: false,
        characterEnterAnimationsEnabled: false,
        characterEnterPortraitMode: 'fast',
        characterEnterBranchNotify: false,
        characterEnterBranchStyle: 'compact',
      },
    });
    assert.equal(customEnter.chatAndAi.floatingChatAvatar, false);
    assert.equal(customEnter.chatAndAi.characterEnterAnimationsEnabled, false);
    assert.equal(customEnter.chatAndAi.characterEnterPortraitMode, 'fast');
    assert.equal('characterEnterBranchNotify' in customEnter.chatAndAi, false);
    assert.equal('characterEnterBranchStyle' in customEnter.chatAndAi, false);
  });

  await t.test('derives full Dark & Light M3 + 8-slot RP chat typography palettes automatically', () => {
    const darkPal = buildDerivedTavernPalette(DEFAULT_CUSTOMIZATION_CONFIG);
    assert.equal(darkPal.themeMode, 'dark');
    assert.ok(darkPal.vars['--bb-sheet-bg']);
    assert.ok(darkPal.vars['--bb-page-border-subtle']);
    assert.ok(darkPal.vars['--bb-field-border-idle']);
    const chatColors = resolveEffectiveChatTextColors(DEFAULT_CUSTOMIZATION_CONFIG, darkPal);
    assert.match(chatColors.apostrophe, /^#[0-9A-F]{6}$/);
    assert.match(chatColors.quote, /^#[0-9A-F]{6}$/);

    const lightPal = buildDerivedTavernPalette({
      themeMode: 'light',
      colorScheme: 'two-color',
      primaryColor: '#EDE3D2',
      accentColor: '#B08248',
    });
    assert.equal(lightPal.themeMode, 'light');
    assert.ok(lightPal.vars['--bb-page-border-subtle']);
    assert.ok(lightPal.vars['--bb-field-border-idle']);
    assert.equal(lightPal.vars['--bb-sheet-well-bg'], '#FFFFFF');
    assert.equal(lightPal.vars['--bb-list-card-bg'], '#FFFFFF');
    assert.notEqual(lightPal.vars['--bb-sheet-bg'], lightPal.vars['--bb-sheet-well-bg']);
    assert.ok(lightPal.vars['--md-sys-elevation-1'].includes('rgba('));
    assert.ok(lightPal.chatTextPalette.apostrophe);
    assert.ok(darkPal.vars['--md-sys-color-tertiary']);
    assert.ok(lightPal.vars['--md-sys-color-tertiary']);
    assert.notEqual(
      darkPal.vars['--md-sys-color-tertiary'],
      lightPal.vars['--md-sys-color-tertiary'],
    );
  });

  await t.test('decorates single-quoted RP apostrophes without underline while preserving English contractions', () => {
    const sample = `She didn't look back. 'I'm still waiting for Elowen's signal,' she thought, whispering "Don't move."`;
    const html = decorateInlineText(sample);
    assert.ok(html.includes('didn&#39;t look back.'));
    assert.ok(
      html.includes(
        `<span class="bb-decorator-apostrophe">&#39;I&#39;m still waiting for Elowen&#39;s signal,&#39;</span>`,
      ),
    );
    assert.ok(html.includes(`<span class="bb-decorator-quote">&quot;Don&#39;t move.&quot;</span>`));
    assert.ok(decoratorStyles().includes('.bb-decorator-apostrophe'));
    assert.ok(decoratorStyles().includes('text-decoration: none'));

    const streamSegs = tokenizeStreamingInline(`He paused. 'Maybe it's not too late`);
    assert.equal(streamSegs[streamSegs.length - 1].kind, 'apostrophe');
  });

  await t.test('applies ST Formatting hygiene rules (trimSpaces, collapseNewlines, autoFixMarkdown)', () => {
    const messy = '  Hello there!   \n\n\n\n* softly sighs *  \n\n"Wait for me   ';
    const cleaned = applyTextFormattingRules(messy);
    assert.equal(cleaned, 'Hello there!\n\n*softly sighs*\n\n"Wait for me"');

    // User & AI unclosed trailing delimiters
    assert.equal(applyTextFormattingRules('*медленно обернулся'), '*медленно обернулся*');
    assert.equal(applyTextFormattingRules('**важный знак'), '**важный знак**');
    assert.equal(applyTextFormattingRules('«Привет, давно не виделись'), '«Привет, давно не виделись»');
    assert.equal(applyTextFormattingRules('“Stay close tonight'), '“Stay close tonight”');
    assert.equal(applyTextFormattingRules("'I don't think she knows..."), "'I don't think she knows...'");
    assert.equal(applyTextFormattingRules('Check `seal_integrity'), 'Check `seal_integrity`');
    assert.equal(applyTextFormattingRules('*он прошептал: "Не двигайся'), '*он прошептал: "Не двигайся"*');

    // Must preserve English contractions & markdown bullet lists untouched
    assert.equal(applyTextFormattingRules("She didn't look at Elowen's tome."), "She didn't look at Elowen's tome.");
    assert.equal(applyTextFormattingRules('* First item\n* Second item'), '* First item\n* Second item');
  });

  await t.test('parses Google Fonts URLs and clusters RGB portrait samples cleanly', () => {
    const parsed = parseGoogleFontUrl(
      'https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@500;700&display=swap',
    );
    assert.deepEqual(parsed?.families, ['Cormorant Garamond']);

    const samples = [
      ...Array.from({ length: 40 }, () => ({ r: 30, g: 34, b: 48 })),
      ...Array.from({ length: 25 }, () => ({ r: 196, g: 138, b: 84 })),
    ];
    const clusters = extractColorClustersFromRgbSamples(samples, 2);
    assert.equal(clusters.length, 2);

    const darkSeeds = deriveThemeSeedsFromClusters(clusters, 'dark', 0);
    const lightSeeds = deriveThemeSeedsFromClusters(clusters, 'light', 1);
    assert.equal(darkSeeds.colorScheme, 'two-color');
    assert.match(darkSeeds.primaryColor, /^#[0-9A-F]{6}$/);
    assert.match(darkSeeds.accentColor, /^#[0-9A-F]{6}$/);
    assert.match(lightSeeds.primaryColor, /^#[0-9A-F]{6}$/);
    assert.ok(Array.isArray(darkSeeds.swatches) && darkSeeds.swatches.length === 2);

    const normBgPalCfg = normalizeCustomizationConfig({
      activePresetId: 'backdrop-auto',
      portraitPalette: {
        enabled: true,
        sourceKind: 'background',
        sourceUrl: '/user-data/backgrounds/forest.webp',
        variant: 1,
        swatches: darkSeeds.swatches,
      },
    });
    assert.equal(normBgPalCfg.portraitPalette?.sourceKind, 'background');
    assert.equal(normBgPalCfg.portraitPalette?.variant, 1);
  });

  await t.test('normalizes clean system block without legacy ST rudiments', () => {
    const cfg = normalizeCustomizationConfig({
      system: {
        lowGpu: true,
        autoOpenBrowser: false,
        labMode: true,
        verbosePromptLogging: true,
      },
    });
    assert.deepEqual(cfg.system, {
      lowGpu: true,
      autoOpenBrowser: false,
    });
  });

  await t.test('builds valid data URIs and exact tile dimensions for all 6 JRPG patterns', () => {
    assert.equal(JRPG_BACKDROP_PATTERNS.length, 6);
    for (const pat of JRPG_BACKDROP_PATTERNS) {
      const built = buildJrpgPatternDataUri(pat.id, '#ECECF4', '#6575B3');
      assert.ok(built.dataUri.startsWith('url("data:image/svg+xml,'));
      assert.ok(built.baseWidth > 0 && built.baseHeight > 0);
    }
    const hexPat = buildJrpgPatternDataUri('arcane-hex', '#ECECF4', '#6575B3');
    assert.equal(hexPat.baseWidth, 40);
    assert.equal(hexPat.baseHeight, 46);
  });

  await t.test('returns strict "none" backdrop-filter when blur is 0, surface is opaque, or lowGpu is enabled', () => {
    assert.deepEqual(
      resolveSurfaceBackdropFilter({ blurPx: 12, opacityPct: 0 }),
      { blurPx: 0, cssFilter: 'none' },
    );
    assert.deepEqual(
      resolveSurfaceBackdropFilter({ blurPx: 0, opacityPct: 85, lowGpu: false }),
      { blurPx: 0, cssFilter: 'none' },
    );
    assert.deepEqual(
      resolveSurfaceBackdropFilter({ blurPx: 12, opacityPct: 100, lowGpu: false }),
      { blurPx: 0, cssFilter: 'none' },
    );
    assert.deepEqual(
      resolveSurfaceBackdropFilter({ blurPx: 12, opacityPct: 85, lowGpu: true }),
      { blurPx: 0, cssFilter: 'none' },
    );
    assert.deepEqual(
      resolveSurfaceBackdropFilter({ blurPx: 10, opacityPct: 85, lowGpu: false }),
      { blurPx: 10, cssFilter: 'blur(10px)' },
    );

    const pal = buildDerivedTavernPalette(DEFAULT_CUSTOMIZATION_CONFIG);
    const mesDom = resolveMessageSurfaceDomVars(
      { mesBgOpacity: 59, mesBackdropBlur: 14, chatEdgeFade: false },
      pal,
      { lowGpu: false },
    );
    assert.equal(mesDom.vars['--bb-mes-bg-opacity'], '0.59');
    assert.equal(mesDom.vars['--bb-mes-backdrop-filter'], 'blur(14px)');
    assert.equal(mesDom.attrs['data-mes-blur'], 'true');
    assert.equal(mesDom.attrs['data-hide-edge-fade'], 'true');

    const normTomeCfg = normalizeCustomizationConfig({
      tomeSurfaceOpacity: 72,
      tomeCardOpacity: 35,
      tomeBackdropBlur: 10,
    });
    assert.equal(normTomeCfg.tomeCardOpacity, 35);
    const tomeDom = resolveTomeSurfaceDomVars(normTomeCfg, pal, { lowGpu: false });
    assert.equal(tomeDom.vars['--bb-tome-card-opacity'], '0.35');
    assert.match(tomeDom.vars['--bb-tome-card-bg'], /^rgba\(\d+, \d+, \d+, 0\.35\)$/);
    assert.match(tomeDom.vars['--bb-tome-well-bg'], /^rgba\(\d+, \d+, \d+, 0\.35\)$/);
    assert.equal(tomeDom.vars['--bb-tome-backdrop-filter'], 'blur(10px)');
  });

  await t.test('normalizes Ambient Stage Lights config and derives M3 Auto & Custom dual colors', () => {
    const defCfg = normalizeCustomizationConfig({});
    assert.equal(defCfg.ambientLightsEnabled, false);
    assert.equal(defCfg.ambientLightsStyle, 'fireflies');
    assert.equal(defCfg.ambientLightsIntensity, 15);
    assert.equal(defCfg.ambientLightsSpeed, 54);
    assert.equal(defCfg.ambientLightsScale, 77);
    assert.equal(defCfg.ambientLightsColorAuto, true);

    const clampedCfg = normalizeCustomizationConfig({
      ambientLightsEnabled: false,
      ambientLightsStyle: 'fireflies',
      ambientLightsIntensity: 180,
      ambientLightsSpeed: -10,
      ambientLightsScale: 300,
      ambientLightsColorAuto: false,
      ambientLightsColorA: '#c97a4b',
      ambientLightsColorB: '#5a3b6e',
    });
    assert.equal(clampedCfg.ambientLightsEnabled, false);
    assert.equal(clampedCfg.ambientLightsStyle, 'fireflies');
    assert.equal(clampedCfg.ambientLightsIntensity, 100);
    assert.equal(clampedCfg.ambientLightsSpeed, 0);
    assert.equal(clampedCfg.ambientLightsScale, 180);
    assert.equal(clampedCfg.ambientLightsColorAuto, false);
    assert.equal(clampedCfg.ambientLightsColorA, '#C97A4B');
    assert.equal(clampedCfg.ambientLightsColorB, '#5A3B6E');

    const monoPalette = buildDerivedTavernPalette({
      themeMode: 'dark',
      colorScheme: 'monochrome',
      primaryColor: '#7D7162',
      accentColor: '#C9975B',
    });
    const autoAmb = resolveEffectiveAmbientLightColors(defCfg, monoPalette);
    assert.match(autoAmb.colorA, /^#[0-9A-F]{6}$/);
    assert.match(autoAmb.colorB, /^#[0-9A-F]{6}$/);
    assert.match(autoAmb.colorC, /^#[0-9A-F]{6}$/);
    assert.notEqual(autoAmb.colorA, autoAmb.colorB);

    const domOut = resolveAmbientLightsDomVars(clampedCfg, monoPalette);
    assert.equal(domOut.vars['--bb-ambient-enabled'], '0');
    assert.equal(domOut.vars['--bb-ambient-style'], 'fireflies');
    assert.equal(domOut.vars['--bb-ambient-intensity'], '0');
    assert.equal(domOut.vars['--bb-ambient-speed'], '0');
    assert.equal(domOut.vars['--bb-ambient-scale'], '1.8');
    assert.equal(domOut.vars['--bb-ambient-color-a'], '#C97A4B');
    assert.equal(domOut.vars['--bb-ambient-color-b'], '#5A3B6E');

    const domEnabled = resolveAmbientLightsDomVars(
      { ...clampedCfg, ambientLightsEnabled: true },
      monoPalette,
    );
    assert.equal(domEnabled.vars['--bb-ambient-enabled'], '1');
    assert.equal(domEnabled.vars['--bb-ambient-intensity'], '1');
  });

  await t.test('resolves effective character theme preset overrides and rejects dead backdrop modes', () => {
    const cfg = normalizeCustomizationConfig({
      backdropMode: 'scenario-image',
      stageBackdropBlur: 18,
    });
    assert.equal(cfg.backdropMode, 'solid');
    assert.equal('stageBackdropBlur' in cfg, false);

    const { activeThemeCfg, matchedCharacterPreset } = resolveEffectiveThemeConfig(cfg, {
      characterThemePresetId: 'crimson-eclipse',
      customPresets: [],
    });
    assert.equal(matchedCharacterPreset?.id, 'crimson-eclipse');
    assert.equal(activeThemeCfg.primaryColor, matchedCharacterPreset.primaryColor);
    assert.equal(activeThemeCfg.accentColor, matchedCharacterPreset.accentColor);
  });
});

