import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { getAuthorizedAssetUrl } from '@core/api/apiClient.js';
import {
  BUILTIN_THEME_PRESETS,
  DEFAULT_CUSTOMIZATION_CONFIG,
  normalizeCustomizationConfig,
  normalizeThemePreset,
  resolveEffectiveThemeConfig,
} from '@core/customization/customizationDefaults.js';
import {
  buildBackgroundPublicUrl,
  isDefaultBackdropFraming,
  normalizeBackdropFraming,
  resolveEffectiveBackdropState,
  sanitizeBackgroundFileName,
} from '@core/customization/stageBackdropMath.js';
import {
  buildDerivedTavernPalette,
  resolveEffectiveAmbientLightColors,
  resolveEffectiveChatTextColors,
} from '@core/customization/paletteEngine.js';
import { extractPaletteFromImageUrl } from '@core/customization/portraitPalette.js';
import { applyCustomizationToDom } from '@core/customization/customizationDom.js';
import { restoreOpaqueBackdropSurfaces } from '@core/customization/workspaceSurfaces.js';
import {
  readCachedCustomization,
  writeCachedCustomization,
  readCachedCustomPresets,
  writeCachedCustomPresets,
  readCachedBackgrounds,
  writeCachedBackgrounds,
  fetchCustomizationBundle,
  saveCustomizationConfig,
  saveUserThemePreset,
  deleteUserThemePreset,
  uploadCustomFontFile,
  deleteCustomFontFile,
  uploadBackgroundFiles,
  renameBackgroundFileApi,
  deleteBackgroundFileApi,
  importCustomizationBackup,
} from '@core/customization/customizationApi.js';

const EMPTY_CHARACTERS = Object.freeze([]);

export function useCustomizationWorkspace({
  characterThemePresetId = null,
  onClearCharacterTheme = null,
  activePortraitUrl = null,
  activeCharacterAvatar = '',
  activeCharacter = null,
  availableCharacters = EMPTY_CHARACTERS,
  onSelectCharacter = null,
  onNotify,
} = {}) {
  const [config, setConfig] = useState(
    () => readCachedCustomization() || DEFAULT_CUSTOMIZATION_CONFIG,
  );
  const [customPresets, setCustomPresets] = useState(() => readCachedCustomPresets());
  const [backgrounds, setBackgrounds] = useState(() => readCachedBackgrounds());
  const [uploadingBackgrounds, setUploadingBackgrounds] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  const saveTimerRef = useRef(null);
  const latestConfigRef = useRef(config);
  latestConfigRef.current = config;

  useEffect(() => {
    let cancelled = false;
    fetchCustomizationBundle()
      .then((res) => {
        if (cancelled || !res?.ok) return;
        const normalized = normalizeCustomizationConfig(res.config);
        const presets = Array.isArray(res.customPresets) ? res.customPresets : [];
        const bgList = Array.isArray(res.backgrounds) ? res.backgrounds : [];
        setConfig(normalized);
        setCustomPresets(presets);
        setBackgrounds(bgList);
        writeCachedCustomization(normalized);
        writeCachedCustomPresets(presets);
        writeCachedBackgrounds(bgList);
        setHydrated(true);
      })
      .catch(() => {
        if (!cancelled) setHydrated(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const availableBackgroundFileSet = useMemo(
    () => new Set(backgrounds.map((item) => item.fileName)),
    [backgrounds],
  );

  useEffect(() => {
    applyCustomizationToDom(config, {
      characterThemePresetId,
      activeCharacterAvatar,
      availableBackgroundFiles: hydrated ? availableBackgroundFileSet : null,
      customPresets,
    });
  }, [
    config,
    characterThemePresetId,
    activeCharacterAvatar,
    availableBackgroundFileSet,
    hydrated,
    customPresets,
  ]);

  const schedulePersist = useCallback((nextCfg) => {
    writeCachedCustomization(nextCfg);
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      saveCustomizationConfig(nextCfg).catch(() => {});
    }, 260);
  }, []);

  const updateConfig = useCallback(
    (patchOrUpdater) => {
      setConfig((prev) => {
        const rawPatch =
          typeof patchOrUpdater === 'function' ? patchOrUpdater(prev) : patchOrUpdater;
        const normalized = normalizeCustomizationConfig({
          ...prev,
          ...rawPatch,
          chatText: rawPatch?.chatText ? { ...prev.chatText, ...rawPatch.chatText } : prev.chatText,
          chatTextAuto: rawPatch?.chatTextAuto
            ? { ...prev.chatTextAuto, ...rawPatch.chatTextAuto }
            : prev.chatTextAuto,
          chatAndAi: rawPatch?.chatAndAi
            ? {
                ...prev.chatAndAi,
                ...rawPatch.chatAndAi,
                promptCaching: rawPatch.chatAndAi.promptCaching
                  ? { ...prev.chatAndAi.promptCaching, ...rawPatch.chatAndAi.promptCaching }
                  : prev.chatAndAi.promptCaching,
              }
            : prev.chatAndAi,
          system: rawPatch?.system ? { ...prev.system, ...rawPatch.system } : prev.system,
        });
        const merged = restoreOpaqueBackdropSurfaces(normalized, rawPatch);
        schedulePersist(merged);
        return merged;
      });
    },
    [schedulePersist],
  );

  const allPresets = useMemo(
    () => [...BUILTIN_THEME_PRESETS, ...customPresets],
    [customPresets],
  );

  const { activeThemeCfg, matchedCharacterPreset } = useMemo(
    () =>
      resolveEffectiveThemeConfig(config, {
        characterThemePresetId,
        customPresets,
      }),
    [config, characterThemePresetId, customPresets],
  );

  const derivedPalette = useMemo(
    () => buildDerivedTavernPalette(activeThemeCfg),
    [activeThemeCfg],
  );
  const effectiveChatText = useMemo(
    () => resolveEffectiveChatTextColors(activeThemeCfg, derivedPalette),
    [activeThemeCfg, derivedPalette],
  );
  const effectiveAmbientColors = useMemo(
    () => resolveEffectiveAmbientLightColors(activeThemeCfg, derivedPalette),
    [activeThemeCfg, derivedPalette],
  );
  const effectiveBackdropState = useMemo(
    () =>
      resolveEffectiveBackdropState(config, {
        activeCharacterAvatar,
        availableFileSet: hydrated ? availableBackgroundFileSet : null,
      }),
    [config, activeCharacterAvatar, hydrated, availableBackgroundFileSet],
  );

  const activeCustomPreset = useMemo(
    () => customPresets.find((p) => p.id === config.activePresetId) || null,
    [customPresets, config.activePresetId],
  );

  const isActiveCustomPresetDirty = useMemo(() => {
    if (!activeCustomPreset) return false;
    const normCurrent = normalizeThemePreset({
      id: activeCustomPreset.id,
      name: activeCustomPreset.name,
      builtin: false,
      themeMode: config.themeMode,
      colorScheme: config.colorScheme,
      primaryColor: config.primaryColor,
      accentColor: config.accentColor,
      paletteOverrides: config.paletteOverrides,
      bgPatternId: config.bgPatternId,
      chatText: config.chatText,
      chatTextAuto: config.chatTextAuto,
    });
    const normSaved = normalizeThemePreset(activeCustomPreset);
    return JSON.stringify(normCurrent) !== JSON.stringify(normSaved);
  }, [
    activeCustomPreset,
    config.themeMode,
    config.colorScheme,
    config.primaryColor,
    config.accentColor,
    config.paletteOverrides,
    config.bgPatternId,
    config.chatText,
    config.chatTextAuto,
  ]);

  const applyPreset = useCallback(
    (preset) => {
      if (!preset) return;
      updateConfig((prev) => ({
        activePresetId: preset.id,
        themeMode: preset.themeMode,
        colorScheme: preset.colorScheme,
        primaryColor: preset.primaryColor,
        accentColor: preset.accentColor,
        paletteOverrides: preset.paletteOverrides || null,
        portraitPalette: null,
        bgPatternId: preset.bgPatternId || prev.bgPatternId,
        chatText: preset.chatText ? structuredClone(preset.chatText) : prev.chatText,
        chatTextAuto: preset.chatTextAuto ? { ...preset.chatTextAuto } : prev.chatTextAuto,
      }));
    },
    [updateConfig],
  );

  const handleExtractFromPortrait = useCallback(async () => {
    try {
      const patch = await extractPaletteFromImageUrl(
        activePortraitUrl,
        latestConfigRef.current.themeMode,
        { sourceKind: 'portrait' },
      );
      updateConfig({
        ...patch,
        activePresetId: 'portrait-auto',
        chatTextAuto: {
          text: true,
          quote: true,
          apostrophe: true,
          italic: true,
          bold: true,
          code: true,
          codeBlock: true,
          details: true,
        },
      });
      onNotify?.(
        matchedCharacterPreset
          ? 'Palette derived from portrait (clear Character Theme Override to preview on this card)'
          : 'Palette automatically derived from character portrait',
        'success',
      );
    } catch (err) {
      onNotify?.(err.message || 'Could not sample portrait colors', 'error');
    }
  }, [activePortraitUrl, matchedCharacterPreset, updateConfig, onNotify]);

  const handleExtractFromBackground = useCallback(async () => {
    try {
      const cur = latestConfigRef.current;
      const rawUrl =
        effectiveBackdropState?.imageUrl ||
        (cur.bgImageFile ? buildBackgroundPublicUrl(cur.bgImageFile) : '');
      const authorizedUrl = rawUrl ? getAuthorizedAssetUrl(rawUrl) : '';
      const patch = await extractPaletteFromImageUrl(authorizedUrl, cur.themeMode, {
        sourceKind: 'background',
      });
      updateConfig({
        ...patch,
        activePresetId: 'backdrop-auto',
        chatTextAuto: {
          text: true,
          quote: true,
          apostrophe: true,
          italic: true,
          bold: true,
          code: true,
          codeBlock: true,
          details: true,
        },
      });
      const variantNum = (patch.portraitPalette?.variant || 0) + 1;
      onNotify?.(
        matchedCharacterPreset
          ? 'Theme matched to background (clear Character Theme Override to preview on this card)'
          : variantNum > 1
            ? `Theme colors matched to background (variant ${variantNum})`
            : 'Theme colors automatically matched to background image',
        'success',
      );
    } catch (err) {
      onNotify?.(err.message || 'Could not sample background image colors', 'error');
    }
  }, [effectiveBackdropState, matchedCharacterPreset, updateConfig, onNotify]);

  const handleSavePreset = useCallback(
    async (name, existingId = null, explicitSource = null) => {
      const cur = latestConfigRef.current;
      const src = explicitSource && typeof explicitSource === 'object' ? explicitSource : cur;
      const candidate = normalizeThemePreset({
        id: existingId || src.id || undefined,
        name: name || src.name,
        builtin: false,
        themeMode: src.themeMode ?? cur.themeMode,
        colorScheme: src.colorScheme ?? cur.colorScheme,
        primaryColor: src.primaryColor ?? cur.primaryColor,
        accentColor: src.accentColor ?? cur.accentColor,
        paletteOverrides:
          src.paletteOverrides !== undefined ? src.paletteOverrides : cur.paletteOverrides,
        bgPatternId: src.bgPatternId ?? cur.bgPatternId,
        chatText: src.chatText ?? cur.chatText,
        chatTextAuto: src.chatTextAuto ?? cur.chatTextAuto,
      });
      if (!candidate) return null;
      const res = await saveUserThemePreset(candidate);
      if (res?.ok && res.preset) {
        const list = res.customPresets || [];
        setCustomPresets(list);
        writeCachedCustomPresets(list);
        if (!existingId || cur.activePresetId === existingId) {
          updateConfig({ activePresetId: res.preset.id });
        }
        onNotify?.(`Saved theme preset "${res.preset.name}"`, 'success');
        return res.preset;
      }
      return null;
    },
    [updateConfig, onNotify],
  );

  const handleDeletePreset = useCallback(
    async (presetId) => {
      const res = await deleteUserThemePreset(presetId);
      if (res?.ok) {
        const list = res.customPresets || [];
        setCustomPresets(list);
        writeCachedCustomPresets(list);
        if (latestConfigRef.current.activePresetId === presetId) {
          applyPreset(BUILTIN_THEME_PRESETS[0]);
        }
        onNotify?.('Deleted custom theme preset', 'info');
      }
    },
    [applyPreset, onNotify],
  );

  const handleUploadFont = useCallback(
    async ({ fileName, dataUrl, family }) => {
      const res = await uploadCustomFontFile({ fileName, dataUrl, family });
      if (res?.ok && res.font) {
        updateConfig((prev) => ({
          importedFonts: [...(prev.importedFonts || []), res.font],
        }));
        onNotify?.(`Imported font "${res.font.family}"`, 'success');
        return res.font;
      }
      return null;
    },
    [updateConfig, onNotify],
  );

  const handleRemoveFont = useCallback(
    async (fontId) => {
      await deleteCustomFontFile(fontId);
      updateConfig((prev) => {
        const target = (prev.importedFonts || []).find((f) => f.id === fontId);
        const removedFamily = target?.family;
        const def = DEFAULT_CUSTOMIZATION_CONFIG;
        return {
          importedFonts: (prev.importedFonts || []).filter((f) => f.id !== fontId),
          fontHeading:
            removedFamily && prev.fontHeading === removedFamily
              ? def.fontHeading
              : prev.fontHeading,
          fontBody:
            removedFamily && prev.fontBody === removedFamily ? def.fontBody : prev.fontBody,
          fontMono:
            removedFamily && prev.fontMono === removedFamily ? def.fontMono : prev.fontMono,
        };
      });
    },
    [updateConfig],
  );

  const handleRemoveGoogleFont = useCallback(
    (fontId) => {
      updateConfig((prev) => {
        const target = (prev.googleFonts || []).find((f) => f.id === fontId);
        const removedFamily = target?.family;
        const def = DEFAULT_CUSTOMIZATION_CONFIG;
        return {
          googleFonts: (prev.googleFonts || []).filter((f) => f.id !== fontId),
          fontHeading:
            removedFamily && prev.fontHeading === removedFamily
              ? def.fontHeading
              : prev.fontHeading,
          fontBody:
            removedFamily && prev.fontBody === removedFamily ? def.fontBody : prev.fontBody,
          fontMono:
            removedFamily && prev.fontMono === removedFamily ? def.fontMono : prev.fontMono,
        };
      });
    },
    [updateConfig],
  );

  const resetAppearanceToDefault = useCallback(() => {
    const def = DEFAULT_CUSTOMIZATION_CONFIG;
    updateConfig((prev) => ({
      ...def,
      chatAndAi: prev.chatAndAi,
      system: prev.system,
    }));
    onNotify?.('Appearance reset to default Indigo Slate theme', 'info');
  }, [updateConfig, onNotify]);

  const resetAllSettingsToDefault = useCallback(() => {
    const fresh = normalizeCustomizationConfig(DEFAULT_CUSTOMIZATION_CONFIG);
    setConfig(fresh);
    schedulePersist(fresh);
    onNotify?.('All workspace settings reset to defaults', 'info');
  }, [schedulePersist, onNotify]);

  const handleImportBackup = useCallback(
    async (rawPayload) => {
      if (!rawPayload || typeof rawPayload !== 'object') {
        throw new Error('Invalid backup JSON file.');
      }
      const configCandidate =
        rawPayload.config && typeof rawPayload.config === 'object'
          ? rawPayload.config
          : rawPayload;
      const presetsCandidate = Array.isArray(rawPayload.customPresets)
        ? rawPayload.customPresets
        : [];

      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }

      const res = await importCustomizationBackup({
        config: configCandidate,
        customPresets: presetsCandidate,
      });
      if (!res?.ok || !res.config) {
        throw new Error(res?.error || 'Failed to restore workspace backup.');
      }

      const normalized = normalizeCustomizationConfig(res.config);
      const nextPresets = Array.isArray(res.customPresets) ? res.customPresets : [];
      setConfig(normalized);
      setCustomPresets(nextPresets);
      writeCachedCustomization(normalized);
      writeCachedCustomPresets(nextPresets);
      onNotify?.(
        res.importedPresetCount > 0
          ? `Workspace settings & ${res.importedPresetCount} custom theme${
              res.importedPresetCount === 1 ? '' : 's'
            } restored`
          : 'Workspace settings restored from backup',
        'success',
      );
      return res;
    },
    [onNotify],
  );

  const refreshBackgrounds = useCallback(async () => {
    try {
      const res = await fetchCustomizationBundle();
      if (!res?.ok) return [];
      const bgList = Array.isArray(res.backgrounds) ? res.backgrounds : [];
      setBackgrounds(bgList);
      writeCachedBackgrounds(bgList);
      return bgList;
    } catch {
      return [];
    }
  }, []);

  const reloadCustomization = useCallback(async () => {
    try {
      const res = await fetchCustomizationBundle();
      if (!res?.ok || !res.config) return null;
      const normalized = normalizeCustomizationConfig(res.config);
      setConfig(normalized);
      writeCachedCustomization(normalized);
      if (Array.isArray(res.customPresets)) {
        setCustomPresets(res.customPresets);
        writeCachedCustomPresets(res.customPresets);
      }
      return normalized;
    } catch {
      return null;
    }
  }, []);

  const handleUploadBackgrounds = useCallback(
    async (fileList) => {
      const files = Array.from(fileList || []).filter(Boolean);
      if (files.length === 0) return [];
      setUploadingBackgrounds(true);
      try {
        const payloads = await Promise.all(
          files.slice(0, 24).map(
            (file) =>
              new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () =>
                  resolve({ fileName: file.name, dataUrl: String(reader.result || '') });
                reader.onerror = () => reject(new Error(`Failed to read "${file.name}".`));
                reader.readAsDataURL(file);
              }),
          ),
        );
        const res = await uploadBackgroundFiles(payloads);
        if (!res?.ok) throw new Error(res?.error || 'Background upload failed.');
        const nextList = Array.isArray(res.backgrounds) ? res.backgrounds : [];
        const uploaded = Array.isArray(res.uploaded) ? res.uploaded : [];
        setBackgrounds(nextList);
        writeCachedBackgrounds(nextList);

        if (uploaded.length > 0) {
          updateConfig({ backdropMode: 'image', bgImageFile: uploaded[0].fileName });
          onNotify?.(
            uploaded.length === 1
              ? `Background "${uploaded[0].title}" uploaded`
              : `Uploaded ${uploaded.length} backgrounds`,
            'success',
          );
        }
        return uploaded;
      } catch (err) {
        onNotify?.(err.message || 'Failed to upload background image', 'error');
        return [];
      } finally {
        setUploadingBackgrounds(false);
      }
    },
    [updateConfig, onNotify],
  );

  const handleRenameBackground = useCallback(
    async (fileName, newName) => {
      try {
        if (saveTimerRef.current) {
          clearTimeout(saveTimerRef.current);
          saveTimerRef.current = null;
          await saveCustomizationConfig(latestConfigRef.current).catch(() => {});
        }
        const res = await renameBackgroundFileApi(fileName, newName);
        if (!res?.ok) throw new Error(res?.error || 'Failed to rename background.');
        if (Array.isArray(res.backgrounds)) {
          setBackgrounds(res.backgrounds);
          writeCachedBackgrounds(res.backgrounds);
        }
        if (res.config) {
          const norm = normalizeCustomizationConfig(res.config);
          setConfig(norm);
          writeCachedCustomization(norm);
        }
        onNotify?.(`Renamed to "${res.newFileName}"`, 'success');
        return res.newFileName;
      } catch (err) {
        onNotify?.(err.message || 'Failed to rename background', 'error');
        return null;
      }
    },
    [onNotify],
  );

  const handleDeleteBackground = useCallback(
    async (fileName) => {
      try {
        if (saveTimerRef.current) {
          clearTimeout(saveTimerRef.current);
          saveTimerRef.current = null;
          await saveCustomizationConfig(latestConfigRef.current).catch(() => {});
        }
        const res = await deleteBackgroundFileApi(fileName);
        if (!res?.ok) throw new Error(res?.error || 'Failed to delete background.');
        if (Array.isArray(res.backgrounds)) {
          setBackgrounds(res.backgrounds);
          writeCachedBackgrounds(res.backgrounds);
        }
        if (res.config) {
          const norm = normalizeCustomizationConfig(res.config);
          setConfig(norm);
          writeCachedCustomization(norm);
        }
        onNotify?.('Background deleted', 'info');
        return true;
      } catch (err) {
        onNotify?.(err.message || 'Failed to delete background', 'error');
        return false;
      }
    },
    [onNotify],
  );

  const handleSetBackgroundFraming = useCallback(
    (fileName, framingPatchOrNext) => {
      const safeFile = sanitizeBackgroundFileName(fileName);
      if (!safeFile) return;
      updateConfig((prev) => {
        const prevMap = { ...(prev.bgFramingMap || {}) };
        const currentFraming = normalizeBackdropFraming(prevMap[safeFile]);
        const nextRaw =
          typeof framingPatchOrNext === 'function'
            ? framingPatchOrNext(currentFraming)
            : { ...currentFraming, ...(framingPatchOrNext || {}) };
        const normalized = normalizeBackdropFraming(nextRaw);
        if (isDefaultBackdropFraming(normalized)) {
          delete prevMap[safeFile];
        } else {
          prevMap[safeFile] = normalized;
        }
        return { bgFramingMap: prevMap };
      });
    },
    [updateConfig],
  );

  const handleBindBackgroundToCharacter = useCallback(
    (characterAvatar, backgroundFileName) => {
      const safeAv = sanitizeBackgroundFileName(characterAvatar);
      if (!safeAv) return;
      const safeBg = sanitizeBackgroundFileName(backgroundFileName || '');
      updateConfig((prev) => {
        const nextBindings = { ...(prev.bgCharacterBindings || {}) };
        if (!safeBg) {
          delete nextBindings[safeAv];
        } else {
          nextBindings[safeAv] = safeBg;
        }
        return { bgCharacterBindings: nextBindings };
      });
    },
    [updateConfig],
  );

  const handleUnbindAllCharactersFromBackground = useCallback(
    (backgroundFileName) => {
      const safeBg = sanitizeBackgroundFileName(backgroundFileName);
      if (!safeBg) return;
      updateConfig((prev) => {
        const nextBindings = { ...(prev.bgCharacterBindings || {}) };
        for (const [av, bound] of Object.entries(nextBindings)) {
          if (bound === safeBg) delete nextBindings[av];
        }
        return { bgCharacterBindings: nextBindings };
      });
    },
    [updateConfig],
  );

  return {
    config,
    hydrated,
    allPresets,
    customPresets,
    activeCustomPreset,
    isActiveCustomPresetDirty,
    backgrounds,
    uploadingBackgrounds,
    effectiveBackdropState,
    activePortraitUrl,
    activeCharacterAvatar,
    activeCharacter,
    availableCharacters,
    onSelectCharacter,
    matchedCharacterPreset,
    onClearCharacterTheme,
    derivedPalette,
    effectiveChatText,
    effectiveAmbientColors,
    updateConfig,
    applyPreset,
    handleExtractFromPortrait,
    handleExtractFromBackground,
    handleSavePreset,
    handleDeletePreset,
    handleUploadFont,
    handleRemoveFont,
    handleRemoveGoogleFont,
    handleUploadBackgrounds,
    refreshBackgrounds,
    reloadCustomization,
    handleRenameBackground,
    handleDeleteBackground,
    handleSetBackgroundFraming,
    handleBindBackgroundToCharacter,
    handleUnbindAllCharactersFromBackground,
    resetAppearanceToDefault,
    resetAllSettingsToDefault,
    handleImportBackup,
  };
}

