import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeCustomizationConfig,
  DEFAULT_CUSTOMIZATION_CONFIG,
} from '@core/customization/customizationDefaults.js';
import {
  DEFAULT_BACKDROP_FRAMING,
  applyGradientSpreadToPosition,
  buildBackdropGradientCss,
  distributeBackdropGradientStops,
  getBackdropFramingForFile,
  isDefaultBackdropFraming,
  listBoundCharactersForBackground,
  normalizeBackdropFraming,
  normalizeBackdropGradient,
  resizeBackdropGradientStops,
  resolveEffectiveBackdropState,
  reverseBackdropGradientStops,
  sanitizeBackgroundFileName,
} from '@core/customization/stageBackdropMath.js';
import { buildDerivedTavernPalette } from '@core/customization/paletteEngine.js';
import { resolveStageBackdropDomVars } from '@core/customization/customizationDom.js';
import {
  listBackgroundFiles,
  saveUploadedBackgrounds,
  renameBackgroundFileOnDisk,
  deleteBackgroundFileOnDisk,
} from '../server/services/backgroundsStore.js';

const TINY_GIF_B64 = 'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

test('stageBackdrop — framing, character bindings, DOM vars & GIF background store', async (t) => {
  await t.test('sanitizes filenames and normalizes non-destructive per-image framing', () => {
    assert.equal(sanitizeBackgroundFileName('../secret.png'), '');
    assert.equal(sanitizeBackgroundFileName('sub/bg.jpg'), '');
    assert.equal(sanitizeBackgroundFileName('tavern day.jpg'), 'tavern day.jpg');

    const def = normalizeBackdropFraming(null);
    assert.deepEqual(def, DEFAULT_BACKDROP_FRAMING);
    assert.equal(isDefaultBackdropFraming(def), true);

    const custom = normalizeBackdropFraming({ fit: 'cover', zoom: 2.345, posX: -12, posY: 84.66 });
    assert.deepEqual(custom, { fit: 'cover', zoom: 2.35, posX: 0, posY: 84.7 });
    assert.equal(isDefaultBackdropFraming(custom), false);
  });

  await t.test('stores per-image framing and resolves character-bound backgrounds over global mode', () => {
    const cfg = normalizeCustomizationConfig({
      backdropMode: 'solid',
      bgSolidColorAuto: false,
      bgSolidColor: '#1a2233',
      bgImageFile: 'tavern day.jpg',
      bgFramingMap: {
        'tavern day.jpg': { fit: 'cover', zoom: 1, posX: 50, posY: 50 },
        'rainy_alley.gif': { fit: 'cover', zoom: 1.6, posX: 30, posY: 20 },
      },
      bgCharacterBindings: {
        'Aura.png': 'rainy_alley.gif',
        '../bad.png': 'tavern day.jpg',
      },
      bgGifAnimated: false,
      bgBlur: 14,
      bgOverlayColorAuto: false,
      bgOverlayColor: '#3a4b7c',
      bgOverlayOpacity: 42,
      bgOverlayBlendMode: 'soft-light',
      screenDimOpacity: 28,
    });

    assert.equal('tavern day.jpg' in cfg.bgFramingMap, false);
    assert.deepEqual(getBackdropFramingForFile(cfg.bgFramingMap, 'rainy_alley.gif'), {
      fit: 'cover',
      zoom: 1.6,
      posX: 30,
      posY: 20,
    });
    assert.deepEqual(listBoundCharactersForBackground(cfg.bgCharacterBindings, 'rainy_alley.gif'), [
      'Aura.png',
    ]);

    // When backdropMode is 'solid' (or 'jrpg-pattern'), character bindings & image effects do NOT override or apply
    const solidWithBinding = resolveEffectiveBackdropState(cfg, {
      activeCharacterAvatar: 'Aura.png',
    });
    assert.equal(solidWithBinding.mode, 'solid');
    assert.equal(solidWithBinding.imageFile, '');
    assert.equal(solidWithBinding.isCharacterBound, false);

    const palette = buildDerivedTavernPalette(DEFAULT_CUSTOMIZATION_CONFIG);
    const solidDomVars = resolveStageBackdropDomVars(cfg, palette, {
      activeCharacterAvatar: 'Aura.png',
      lowGpu: false,
      authorizeUrl: (u) => u,
    });
    assert.equal(solidDomVars.attrs['data-backdrop-mode'], 'solid');
    assert.equal(solidDomVars.attrs['data-backdrop-image'], 'false');
    assert.equal(solidDomVars.attrs['data-bg-src'], '');
    assert.equal(solidDomVars.attrs['data-bg-is-gif'], 'false');
    assert.equal(solidDomVars.vars['--bb-bg-blur-filter'], 'none');
    assert.equal(solidDomVars.vars['--bb-bg-overlay-opacity'], '0');
    assert.equal(solidDomVars.vars['--bb-bg-gradient-opacity'], '0');
    assert.equal(solidDomVars.vars['--bb-screen-dim-opacity'], '0');

    // Switching backdropMode to 'image' activates character-bound wallpaper & image effects
    const imgCfg = { ...cfg, backdropMode: 'image' };
    const boundState = resolveEffectiveBackdropState(imgCfg, { activeCharacterAvatar: 'Aura.png' });
    assert.equal(boundState.mode, 'image');
    assert.equal(boundState.imageFile, 'rainy_alley.gif');
    assert.equal(boundState.isGif, true);
    assert.equal(boundState.isCharacterBound, true);
    assert.equal(boundState.framing.zoom, 1.6);

    const domVars = resolveStageBackdropDomVars(imgCfg, palette, {
      activeCharacterAvatar: 'Aura.png',
      lowGpu: false,
      authorizeUrl: (u) => u,
    });
    assert.equal(domVars.attrs['data-backdrop-mode'], 'image');
    assert.equal(domVars.attrs['data-backdrop-image'], 'true');
    assert.equal(domVars.attrs['data-bg-is-gif'], 'true');
    assert.equal(domVars.attrs['data-bg-gif-animated'], 'false');
    assert.equal(domVars.vars['--bb-bg-pos-x'], '30%');
    assert.equal(domVars.vars['--bb-bg-pos-y'], '20%');
    assert.equal(domVars.vars['--bb-bg-zoom'], '1.6');
    assert.equal(domVars.vars['--bb-bg-blur-filter'], 'blur(14px)');
    assert.equal(domVars.vars['--bb-bg-overlay-color'], '#3A4B7C');
    assert.equal(domVars.vars['--bb-bg-overlay-opacity'], '0.42');
    assert.equal(domVars.vars['--bb-bg-overlay-blend'], 'soft-light');
    assert.match(domVars.vars['--bb-bg-gradient-image'], /^linear-gradient\(180deg,/);
    assert.equal(domVars.vars['--bb-bg-gradient-opacity'], '1');
    assert.equal(domVars.vars['--bb-screen-dim-opacity'], '0.28');
  });

  await t.test('normalizes multi-stop backdrop gradient, spread, radial/linear CSS & DOM vars', () => {
    const resized4 = resizeBackdropGradientStops(
      [
        { id: 's0', color: '#000000', opacity: 0, position: 20 },
        { id: 's1', color: '#112233', opacity: 90, position: 100 },
      ],
      4,
      '#111115',
    );
    assert.equal(resized4.length, 4);

    const distributed = distributeBackdropGradientStops(resized4);
    assert.equal(distributed[0].position, 0);
    assert.equal(distributed[3].position, 100);

    const reversed = reverseBackdropGradientStops([
      { id: 'a', color: '#AA0000', opacity: 10, position: 20 },
      { id: 'b', color: '#00AA00', opacity: 95, position: 100 },
    ]);
    assert.equal(reversed[0].position, 0);
    assert.equal(reversed[0].color, '#00AA00');
    assert.equal(reversed[1].position, 80);

    assert.equal(applyGradientSpreadToPosition(0, 50), 25);
    assert.equal(applyGradientSpreadToPosition(100, 50), 75);
    assert.equal(applyGradientSpreadToPosition(0, -50), -50);
    assert.equal(applyGradientSpreadToPosition(100, -50), 150);

    const gradCfg = normalizeBackdropGradient({
      enabled: true,
      shape: 'radial',
      angle: 135,
      spread: 25,
      opacity: 76,
      blendMode: 'multiply',
      stops: [
        { id: 'center', color: '#101218', opacity: 0, position: 30 },
        { id: 'edge', color: '#050608', opacity: 95, position: 100 },
      ],
    });
    const css = buildBackdropGradientCss(gradCfg);
    assert.match(css, /^radial-gradient\(ellipse at 50% 50%, rgba\(16, 18, 24, 0\)/);

    const cfgWithGrad = normalizeCustomizationConfig({
      backdropMode: 'image',
      bgImageFile: 'forest.webp',
      bgGradient: gradCfg,
    });
    const palette = buildDerivedTavernPalette(DEFAULT_CUSTOMIZATION_CONFIG);
    const domVars = resolveStageBackdropDomVars(cfgWithGrad, palette, {
      lowGpu: false,
      authorizeUrl: (u) => u,
    });
    assert.equal(domVars.vars['--bb-bg-gradient-opacity'], '0.76');
    assert.equal(domVars.vars['--bb-bg-gradient-blend'], 'multiply');
    assert.match(domVars.vars['--bb-bg-gradient-image'], /^radial-gradient\(/);

    // data-backdrop-image is strictly true only when an active image URL exists (not pattern or empty image)
    const patternVars = resolveStageBackdropDomVars(
      normalizeCustomizationConfig({ backdropMode: 'jrpg-pattern', bgImageFile: 'forest.webp' }),
      palette,
      { lowGpu: false, authorizeUrl: (u) => u },
    );
    assert.equal(patternVars.attrs['data-backdrop-mode'], 'jrpg-pattern');
    assert.equal(patternVars.attrs['data-backdrop-image'], 'false');

    const emptyImgVars = resolveStageBackdropDomVars(
      normalizeCustomizationConfig({ backdropMode: 'image', bgImageFile: '' }),
      palette,
      { lowGpu: false, authorizeUrl: (u) => u },
    );
    assert.equal(emptyImgVars.attrs['data-backdrop-mode'], 'image');
    assert.equal(emptyImgVars.attrs['data-backdrop-image'], 'false');
  });

  await t.test('uploads, renames, lists and deletes GIF backgrounds cleanly', async () => {
    const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    let storedName = '';
    try {
      const uploadRes = await saveUploadedBackgrounds([
        { fileName: `__nt_unit_bg_${stamp}.gif`, dataUrl: `data:image/gif;base64,${TINY_GIF_B64}` },
      ]);
      storedName = uploadRes.uploaded[0].fileName;
      assert.equal(uploadRes.uploaded[0].isGif, true);
      assert.ok(listBackgroundFiles().some((b) => b.fileName === storedName));

      const renamedTitle = `__nt_unit_bg_renamed_${stamp}`;
      const renameRes = await renameBackgroundFileOnDisk(storedName, renamedTitle);
      storedName = renameRes.newFileName;
      assert.equal(storedName, `${renamedTitle}.gif`);
      assert.ok(listBackgroundFiles().some((b) => b.fileName === storedName));

      const deleted = await deleteBackgroundFileOnDisk(storedName);
      assert.equal(deleted, true);
      assert.equal(listBackgroundFiles().some((b) => b.fileName === storedName), false);
      storedName = '';
    } finally {
      if (storedName) await deleteBackgroundFileOnDisk(storedName).catch(() => {});
    }
  });
});
