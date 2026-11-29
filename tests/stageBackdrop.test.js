import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeCustomizationConfig,
  DEFAULT_CUSTOMIZATION_CONFIG,
} from '@core/customization/customizationDefaults.js';
import {
  DEFAULT_BACKDROP_FRAMING,
  getBackdropFramingForFile,
  isDefaultBackdropFraming,
  listBoundCharactersForBackground,
  normalizeBackdropFraming,
  resolveEffectiveBackdropState,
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

    const globalState = resolveEffectiveBackdropState(cfg, { activeScenarioAvatar: 'Unbound.png' });
    assert.equal(globalState.mode, 'solid');
    assert.equal(globalState.isScenarioBound, false);

    const boundState = resolveEffectiveBackdropState(cfg, { activeScenarioAvatar: 'Aura.png' });
    assert.equal(boundState.mode, 'image');
    assert.equal(boundState.imageFile, 'rainy_alley.gif');
    assert.equal(boundState.isGif, true);
    assert.equal(boundState.isScenarioBound, true);
    assert.equal(boundState.framing.zoom, 1.6);

    const palette = buildDerivedTavernPalette(DEFAULT_CUSTOMIZATION_CONFIG);
    const domVars = resolveStageBackdropDomVars(cfg, palette, {
      activeScenarioAvatar: 'Aura.png',
      lowGpu: false,
      authorizeUrl: (u) => u,
    });
    assert.equal(domVars.attrs['data-backdrop-mode'], 'image');
    assert.equal(domVars.attrs['data-bg-is-gif'], 'true');
    assert.equal(domVars.attrs['data-bg-gif-animated'], 'false');
    assert.equal(domVars.vars['--bb-bg-pos-x'], '30%');
    assert.equal(domVars.vars['--bb-bg-pos-y'], '20%');
    assert.equal(domVars.vars['--bb-bg-zoom'], '1.6');
    assert.equal(domVars.vars['--bb-bg-blur-filter'], 'blur(14px)');
    assert.equal(domVars.vars['--bb-bg-overlay-color'], '#3A4B7C');
    assert.equal(domVars.vars['--bb-bg-overlay-opacity'], '0.42');
    assert.equal(domVars.vars['--bb-bg-overlay-blend'], 'soft-light');
    assert.equal(domVars.vars['--bb-screen-dim-opacity'], '0.28');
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
