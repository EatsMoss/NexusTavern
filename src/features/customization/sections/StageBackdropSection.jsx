import React, { useState, useMemo, useRef } from 'react';
import { LowGpuWarningIcon } from './LowGpuWarningIcon.jsx';
import { getAuthorizedAssetUrl } from '@core/api/apiClient.js';
import {
  JRPG_BACKDROP_PATTERNS,
  buildJrpgPatternDataUri,
} from '@core/customization/jrpgPatterns.js';
import {
  BACKDROP_BLEND_MODE_OPTIONS,
  DEFAULT_BACKDROP_FRAMING,
  buildBackdropGradientCss,
  buildBackgroundPublicUrl,
  getBackdropFramingForFile,
  isDefaultBackdropFraming,
  isGifFileName,
  normalizeBackdropGradient,
} from '@core/customization/stageBackdropMath.js';
import {
  Icon,
  Button,
  Tooltip,
  Input,
  SearchInput,
  FilterChipStrip,
  Dropdown,
  Slider,
  SettingsGroup,
  SettingsCard,
  SettingsExpander,
  SettingsSubRow,
  ColorField,
  GradientStopsEditor,
  PatternTileCard,
  BackgroundTileCard,
  CharacterBindingBar,
  BackdropFramingModal,
  Modal,
  OverlayScrollArea,
} from '@ui/index.js';

const ACCEPT_BG_FILES = '.png,.jpg,.jpeg,.webp,.gif,.avif,image/png,image/jpeg,image/webp,image/gif,image/avif';
const EMPTY_BINDINGS = Object.freeze({});

function formatBytesShort(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}

export function StageBackdropSection({
  customization,
  forceOpen = false,
  visibleKeys = null,
}) {
  const {
    config,
    backgrounds = [],
    uploadingBackgrounds = false,
    effectiveBackdropState,
    activeCharacterAvatar = '',
    activeCharacter = null,
    availableCharacters = [],
    onSelectCharacter,
    derivedPalette,
    updateConfig,
    handleExtractFromBackground,
    handleUploadBackgrounds,
    handleRenameBackground,
    handleDeleteBackground,
    handleSetBackgroundFraming,
    handleBindBackgroundToCharacter,
    handleUnbindAllCharactersFromBackground,
  } = customization;

  const show = (key) => !visibleKeys || visibleKeys.has(key);
  const portraitSwatches = config.portraitPalette?.swatches || undefined;

  const [galleryQuery, setGalleryQuery] = useState('');
  const [galleryFilter, setGalleryFilter] = useState('all'); // 'all' | 'gif' | 'bound'
  const [dragOver, setDragOver] = useState(false);
  const [framingTargetFile, setFramingTargetFile] = useState('');
  const [renameModal, setRenameModal] = useState(null); // { fileName, draft }
  const [deleteTarget, setDeleteTarget] = useState(null); // bg item
  const uploadInputRef = useRef(null);

  const bindingsMap = config.bgCharacterBindings || EMPTY_BINDINGS;

  const charactersByAvatar = useMemo(() => {
    const map = new Map();
    for (const ch of availableCharacters) {
      const av = ch?.avatar || ch?.id;
      if (av) map.set(av, ch);
    }
    return map;
  }, [availableCharacters]);

  const boundAvatarsByBg = useMemo(() => {
    const map = new Map();
    for (const [av, bgFile] of Object.entries(bindingsMap)) {
      if (!bgFile) continue;
      if (!map.has(bgFile)) map.set(bgFile, []);
      map.get(bgFile).push(av);
    }
    return map;
  }, [bindingsMap]);

  const gifCount = useMemo(
    () => backgrounds.filter((b) => b.isGif).length,
    [backgrounds],
  );
  const boundBgCount = useMemo(
    () => backgrounds.filter((b) => (boundAvatarsByBg.get(b.fileName)?.length || 0) > 0).length,
    [backgrounds, boundAvatarsByBg],
  );

  const filteredBackgrounds = useMemo(() => {
    const q = galleryQuery.trim().toLowerCase();
    return backgrounds.filter((bg) => {
      if (galleryFilter === 'gif' && !bg.isGif) return false;
      if (galleryFilter === 'bound' && !(boundAvatarsByBg.get(bg.fileName)?.length > 0)) {
        return false;
      }
      if (q && !bg.title.toLowerCase().includes(q) && !bg.fileName.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [backgrounds, galleryFilter, galleryQuery, boundAvatarsByBg]);

  const selectedGalleryFile =
    config.backdropMode === 'image' && config.bgImageFile
      ? config.bgImageFile
      : effectiveBackdropState?.imageFile || '';

  const selectedGalleryItem = useMemo(
    () => backgrounds.find((b) => b.fileName === selectedGalleryFile) || null,
    [backgrounds, selectedGalleryFile],
  );

  const linkedCharactersForSelected = useMemo(() => {
    if (!selectedGalleryFile) return [];
    const avatars = boundAvatarsByBg.get(selectedGalleryFile) || [];
    return avatars.map(
      (av) =>
        charactersByAvatar.get(av) || {
          avatar: av,
          name: av.replace(/\.(png|json)$/i, ''),
        },
    );
  }, [selectedGalleryFile, boundAvatarsByBg, charactersByAvatar]);

  const activeBoundBgFile = activeCharacterAvatar ? bindingsMap[activeCharacterAvatar] || '' : '';
  const activeBoundBgTitle = useMemo(() => {
    if (!activeBoundBgFile) return '';
    return (
      backgrounds.find((b) => b.fileName === activeBoundBgFile)?.title || activeBoundBgFile
    );
  }, [activeBoundBgFile, backgrounds]);

  const handleDropFiles = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);
    const files = e.dataTransfer?.files;
    if (files && files.length > 0) {
      handleUploadBackgrounds?.(files);
    }
  };

  const handleConfirmRename = async () => {
    if (!renameModal?.fileName || !renameModal.draft.trim()) return;
    await handleRenameBackground?.(renameModal.fileName, renameModal.draft.trim());
    setRenameModal(null);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget?.fileName) return;
    await handleDeleteBackground?.(deleteTarget.fileName);
    setDeleteTarget(null);
  };

  const showAnyBackdropRow =
    show('stage-jrpg-pattern') ||
    show('stage-bg-framing') ||
    show('stage-bg-auto-palette') ||
    show('stage-bg-gif') ||
    show('stage-bg-blur') ||
    show('stage-bg-overlay') ||
    show('stage-bg-gradient') ||
    show('stage-screen-dim');

  if (!showAnyBackdropRow) {
    return null;
  }

  const lowGpu = Boolean(config.system?.lowGpu);
  const isImageMode = config.backdropMode === 'image';
  const effectiveImageFile = isImageMode
    ? effectiveBackdropState?.imageFile || selectedGalleryFile || ''
    : '';
  const hasActiveImage = isImageMode && Boolean(effectiveBackdropState?.imageFile);
  const effectiveImageFraming = getBackdropFramingForFile(config.bgFramingMap, effectiveImageFile);
  const hasEffectiveCustomFraming = !isDefaultBackdropFraming(effectiveImageFraming);
  const showImageControls = hasActiveImage;
  const showGifControl =
    hasActiveImage && (Boolean(effectiveBackdropState?.isGif) || gifCount > 0);
  const showScreenDimControl = config.backdropMode === 'jrpg-pattern' || hasActiveImage;

  return (
    <>
      <SettingsGroup title="Stage Backdrop & Wallpaper">
        {show('stage-jrpg-pattern') && isImageMode && activeBoundBgFile && (
          <SettingsCard>
            <div className="bb-cust-character-override">
              <div className="bb-cust-character-override__copy">
                <Icon name="link" size={14} />
                <span>
                  Bound to <strong>{activeCharacter?.name || activeCharacterAvatar}</strong>:{' '}
                  <strong>{activeBoundBgTitle}</strong>
                </span>
              </div>
              <div className="bb-cust-toolbar">
                <Button
                  variant="b2"
                  size="sm"
                  icon="crop"
                  onClick={() => setFramingTargetFile(activeBoundBgFile)}
                >
                  Frame
                </Button>
                <Button
                  variant="b2"
                  size="sm"
                  icon="unlink"
                  onClick={() => handleBindBackgroundToCharacter?.(activeCharacterAvatar, null)}
                >
                  Unbind
                </Button>
              </div>
            </div>
          </SettingsCard>
        )}

        {show('stage-jrpg-pattern') && (
          <SettingsCard
            icon="layers"
            title="Stage Backdrop Mode"
            description="Choose solid surface fill, geometric pattern, or background gallery"
          wrapNarrow
          control={
            <Dropdown
              searchable={false}
              allowStars={false}
              value={config.backdropMode}
              onChange={(backdropMode) => updateConfig({ backdropMode })}
              options={[
                { value: 'solid', label: 'Color Fill' },
                { value: 'jrpg-pattern', label: 'Pattern' },
                { value: 'image', label: 'Image' },
              ]}
            />
          }
        >
          {config.backdropMode === 'solid' && (
            <ColorField
              label="Stage Fill Color"
              description="Follows active M3 Deep Background or uses custom fill"
              value={config.bgSolidColor}
              autoValue={derivedPalette.slots.bgDeepHex}
              isAuto={config.bgSolidColorAuto}
              swatches={portraitSwatches}
              onToggleAuto={(bgSolidColorAuto) => updateConfig({ bgSolidColorAuto })}
              onChange={(bgSolidColor) =>
                updateConfig({ bgSolidColorAuto: false, bgSolidColor })
              }
            />
          )}

          {config.backdropMode === 'jrpg-pattern' && (
            <>
              <div
                className="bb-cust-patterns-grid"
                role="radiogroup"
                aria-label="JRPG backdrop patterns"
              >
                {JRPG_BACKDROP_PATTERNS.map((pat) => {
                  const preview = buildJrpgPatternDataUri(
                    pat.id,
                    derivedPalette.slots.inkMainHex,
                    derivedPalette.slots.accentHex,
                  );
                  const thumbW = Math.round(preview.baseWidth * 0.62);
                  const thumbH = Math.round(preview.baseHeight * 0.62);
                  return (
                    <PatternTileCard
                      key={pat.id}
                      name={pat.name}
                      patternDataUri={preview.dataUri}
                      patternSize={`${thumbW}px ${thumbH}px`}
                      surfaceBg={derivedPalette.slots.bgDeepHex}
                      active={config.bgPatternId === pat.id}
                      onSelect={() =>
                        updateConfig({ backdropMode: 'jrpg-pattern', bgPatternId: pat.id })
                      }
                    />
                  );
                })}
              </div>
              <Slider
                variant="flat"
                label="Pattern Opacity"
                value={config.bgPatternOpacity}
                min={0}
                max={100}
                defaultValue={8}
                unit="%"
                onChange={(bgPatternOpacity) => updateConfig({ bgPatternOpacity })}
              />
              <Slider
                variant="flat"
                label="Pattern Scale"
                value={config.bgPatternScale}
                min={50}
                max={300}
                defaultValue={278}
                unit="%"
                onChange={(bgPatternScale) => updateConfig({ bgPatternScale })}
              />
            </>
          )}

          {config.backdropMode === 'image' && (
            <div
              className={`bb-cust-bg-gallery-wrap ${dragOver ? 'is-drag-over' : ''}`.trim()}
              onDragEnter={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                if (!dragOver) setDragOver(true);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget)) setDragOver(false);
              }}
              onDrop={handleDropFiles}
            >
              {dragOver && (
                <div className="bb-cust-bg-drop-overlay" aria-hidden="true">
                  <Icon name="upload" size={22} />
                  <span>Drop images or animated GIFs to upload</span>
                </div>
              )}

              <div className="bb-cust-bg-topbar">
                <SearchInput
                  value={galleryQuery}
                  onChange={setGalleryQuery}
                  placeholder="Search backgrounds..."
                />
                <Button
                  variant="b1"
                  size="sm"
                  emphasis="tonal"
                  icon="upload"
                  disabled={uploadingBackgrounds}
                  title="Upload PNG, JPG, WebP, AVIF, or animated GIF"
                  onClick={() => uploadInputRef.current?.click()}
                >
                  {uploadingBackgrounds ? 'Uploading…' : 'Upload'}
                </Button>
                <input
                  ref={uploadInputRef}
                  type="file"
                  accept={ACCEPT_BG_FILES}
                  multiple
                  hidden
                  onChange={(e) => {
                    const files = e.target.files;
                    if (files && files.length > 0) handleUploadBackgrounds?.(files);
                    e.target.value = '';
                  }}
                />
              </div>

              <FilterChipStrip
                ariaLabel="Filter backgrounds"
                value={galleryFilter}
                onChange={setGalleryFilter}
                items={[
                  { id: 'all', label: 'All', count: backgrounds.length },
                  { id: 'gif', label: 'GIF', count: gifCount },
                  { id: 'bound', label: 'Linked', icon: 'link', count: boundBgCount },
                ]}
              />

              {filteredBackgrounds.length === 0 ? (
                <div className="bb-cust-bg-empty">
                  <Icon name="image" size={20} />
                  <span>
                    {backgrounds.length === 0
                      ? 'No backgrounds yet — click Upload or drag images & GIFs here.'
                      : 'No backgrounds match the current filter.'}
                  </span>
                </div>
              ) : (
                <OverlayScrollArea
                  className="bb-cust-bg-grid-scroll"
                  viewportClassName="bb-cust-bg-grid"
                  variant="compact"
                  watchValue={filteredBackgrounds.length}
                  role="radiogroup"
                  aria-label="Background gallery"
                >
                  {filteredBackgrounds.map((bg) => {
                    const framing = getBackdropFramingForFile(config.bgFramingMap, bg.fileName);
                    const hasCustomFraming = !isDefaultBackdropFraming(framing);
                    const boundList = boundAvatarsByBg.get(bg.fileName) || [];
                    const isBoundToCurrent = Boolean(
                      activeCharacterAvatar && bindingsMap[activeCharacterAvatar] === bg.fileName,
                    );
                    const menuItems = [
                      {
                        id: 'frame',
                        label: hasCustomFraming ? 'Re-frame Background' : 'Frame Background',
                        icon: 'crop',
                        onClick: () => setFramingTargetFile(bg.fileName),
                      },
                      activeCharacterAvatar && {
                        id: 'bind-current',
                        label: isBoundToCurrent
                          ? `Unbind from ${activeCharacter?.name || 'current character'}`
                          : `Bind to ${activeCharacter?.name || 'current character'}`,
                        icon: isBoundToCurrent ? 'unlink' : 'link',
                        onClick: () =>
                          handleBindBackgroundToCharacter?.(
                            activeCharacterAvatar,
                            isBoundToCurrent ? null : bg.fileName,
                          ),
                      },
                      {
                        id: 'rename',
                        label: 'Rename',
                        icon: 'edit',
                        onClick: () => setRenameModal({ fileName: bg.fileName, draft: bg.title }),
                      },
                      {
                        id: 'delete',
                        label: 'Delete Background',
                        icon: 'trash',
                        danger: true,
                        onClick: () => setDeleteTarget(bg),
                      },
                    ].filter(Boolean);

                    return (
                      <BackgroundTileCard
                        key={bg.fileName}
                        title={bg.title}
                        subtitle={`${bg.ext.toUpperCase()} · ${formatBytesShort(bg.size)}`}
                        imageUrl={getAuthorizedAssetUrl(bg.url)}
                        isGif={bg.isGif}
                        gifAnimated={config.bgGifAnimated !== false}
                        framing={framing}
                        hasCustomFraming={hasCustomFraming}
                        linkedCount={boundList.length}
                        isBoundToActive={isBoundToCurrent}
                        active={selectedGalleryFile === bg.fileName}
                        onSelect={() =>
                          updateConfig({ backdropMode: 'image', bgImageFile: bg.fileName })
                        }
                        onOpenFraming={() => setFramingTargetFile(bg.fileName)}
                        menuItems={menuItems}
                      />
                    );
                  })}
                </OverlayScrollArea>
              )}
            </div>
          )}
          </SettingsCard>
        )}

        {show('stage-jrpg-pattern') && config.backdropMode === 'image' && selectedGalleryItem && (
          <CharacterBindingBar
            entityName={selectedGalleryItem.title}
            linkedCharacters={linkedCharactersForSelected}
            availableCharacters={availableCharacters}
            activeCharacter={activeCharacter}
            activeCharacterBoundOther={
              activeBoundBgFile && activeBoundBgFile !== selectedGalleryItem.fileName
                ? activeBoundBgTitle
                : ''
            }
            onBindCharacter={(av) =>
              handleBindBackgroundToCharacter?.(av, selectedGalleryItem.fileName)
            }
            onUnbindCharacter={(av) => handleBindBackgroundToCharacter?.(av, null)}
            onUnbindAll={() =>
              handleUnbindAllCharactersFromBackground?.(selectedGalleryItem.fileName)
            }
            onSelectCharacter={onSelectCharacter}
          />
        )}

        {showImageControls && show('stage-bg-framing') && (
          <SettingsCard
            icon="crop"
            title="Background Framing"
            description={
              effectiveImageFile
                ? hasEffectiveCustomFraming
                  ? `Zoom ${effectiveImageFraming.zoom.toFixed(2)}× · Repositioned non-destructively`
                  : 'Centered 1.00× fit · Original image & GIF preserved'
                : 'Select a background image above to adjust framing'
            }
            control={
              <div className="bb-cust-toolbar">
                {effectiveImageFile && hasEffectiveCustomFraming && (
                  <Button
                    variant="b2"
                    size="sm"
                    icon="refresh"
                    title="Reset framing to centered 1× fit"
                    onClick={() =>
                      handleSetBackgroundFraming?.(effectiveImageFile, DEFAULT_BACKDROP_FRAMING)
                    }
                  >
                    Reset
                  </Button>
                )}
                <Button
                  variant="b1"
                  size="sm"
                  emphasis="tonal"
                  icon="crop"
                  disabled={!effectiveImageFile}
                  onClick={() => setFramingTargetFile(effectiveImageFile)}
                >
                  {hasEffectiveCustomFraming ? 'Re-frame' : 'Frame'}
                </Button>
              </div>
            }
          />
        )}

        {showImageControls && show('stage-bg-auto-palette') && (
          <SettingsCard
            icon="sparkles"
            title="Auto Theme from Background"
            description="Automatically match Material You surfaces & RP text colors to the wallpaper (click again to cycle variants)"
            wrapNarrow
            control={
              <Button
                variant="b1"
                size="sm"
                emphasis="tonal"
                icon="sparkles"
                disabled={!effectiveImageFile && !config.bgImageFile}
                onClick={handleExtractFromBackground}
              >
                Auto Theme
              </Button>
            }
          >
            {config.portraitPalette?.sourceKind === 'background' &&
              portraitSwatches?.length > 0 && (
                <div className="bb-cust-portrait-bar">
                  <span className="bb-caption-text">Backdrop Clusters (click to apply):</span>
                  <div className="bb-cust-portrait-swatches">
                    {portraitSwatches.map((hex) => (
                      <Tooltip key={hex} content={`Apply ${hex} as accent seed`} mono>
                        <button
                          type="button"
                          className="bb-cust-portrait-dot"
                          style={{ backgroundColor: hex }}
                          onClick={() =>
                            updateConfig({ accentColor: hex, activePresetId: 'custom' })
                          }
                        />
                      </Tooltip>
                    ))}
                  </div>
                </div>
              )}
          </SettingsCard>
        )}
        {showGifControl && show('stage-bg-gif') && (
          <SettingsCard
            title="Animate GIF Backgrounds"
            description="Play animated GIF wallpapers smoothly or hold on the first still frame"
            checked={config.bgGifAnimated !== false}
            onToggle={(bgGifAnimated) => updateConfig({ bgGifAnimated })}
          />
        )}

        {showImageControls && show('stage-bg-blur') && (
          <Slider
            variant="row"
            label="Backdrop Blur"
            description="Soften background artwork behind chat cards & side tomes"
            value={lowGpu && !config.system?.lowGpuOverrides?.bgBlur ? 0 : config.bgBlur}
            min={0}
            max={40}
            defaultValue={1}
            unit="px"
            controlsPrefix={<LowGpuWarningIcon visible={lowGpu} />}
            onChange={(bgBlur) => {
              if (!lowGpu) {
                updateConfig({ bgBlur });
                return;
              }
              const nextOverrides = { ...(config.system?.lowGpuOverrides || {}) };
              if (bgBlur > 0) nextOverrides.bgBlur = true;
              else delete nextOverrides.bgBlur;
              updateConfig({
                bgBlur,
                system: { ...config.system, lowGpuOverrides: nextOverrides },
              });
            }}
          />
        )}

        {showImageControls && show('stage-bg-overlay') && (
          <SettingsExpander
            title="Color Overlay"
            description={
              config.bgOverlayOpacity > 0
                ? `${config.bgOverlayOpacity}% · ${
                    BACKDROP_BLEND_MODE_OPTIONS.find((o) => o.value === config.bgOverlayBlendMode)
                      ?.label || 'Normal'
                  }`
                : 'Tint or color-grade the background with M3 palette harmony & blend modes'
            }
            checked={config.bgOverlayOpacity > 0}
            onToggle={(on) =>
              updateConfig({
                bgOverlayOpacity: on ? Math.max(28, config.bgOverlayOpacity || 28) : 0,
              })
            }
            defaultOpen={config.bgOverlayOpacity > 0}
            forceOpen={forceOpen}
          >
            <SettingsSubRow>
              <ColorField
                label="Overlay Color"
                description="Follows active M3 Accent automatically or uses custom tint"
                value={config.bgOverlayColor}
                autoValue={derivedPalette.slots.accentHex}
                isAuto={config.bgOverlayColorAuto}
                swatches={portraitSwatches}
                onToggleAuto={(bgOverlayColorAuto) => updateConfig({ bgOverlayColorAuto })}
                onChange={(bgOverlayColor) =>
                  updateConfig({ bgOverlayColorAuto: false, bgOverlayColor })
                }
              />
              <Slider
                variant="flat"
                label="Overlay Strength"
                value={config.bgOverlayOpacity}
                min={0}
                max={100}
                defaultValue={0}
                unit="%"
                onChange={(bgOverlayOpacity) => updateConfig({ bgOverlayOpacity })}
              />
            </SettingsSubRow>
            <SettingsSubRow
              title="Blend Mode"
              description="Optical compositing mode over the background image"
              control={
                <Dropdown
                  options={BACKDROP_BLEND_MODE_OPTIONS}
                  value={config.bgOverlayBlendMode || 'normal'}
                  onChange={(bgOverlayBlendMode) => updateConfig({ bgOverlayBlendMode })}
                  allowStars={false}
                  searchable={false}
                />
              }
            />
          </SettingsExpander>
        )}

        {showImageControls && show('stage-bg-gradient') && (
          <SettingsExpander
            title="Gradient Overlay"
            description={
              config.bgGradient?.enabled
                ? `${config.bgGradient.stops?.length || 2} stops · ${
                    config.bgGradient.shape === 'radial'
                      ? 'Radial'
                      : `${config.bgGradient.angle}°`
                  } · ${config.bgGradient.opacity}% · ${
                    BACKDROP_BLEND_MODE_OPTIONS.find(
                      (o) => o.value === config.bgGradient.blendMode,
                    )?.label || 'Normal'
                  }`
                : 'Add multi-stop directional or edge vignette fade over the wallpaper'
            }
            checked={Boolean(config.bgGradient?.enabled)}
            onToggle={(enabled) =>
              updateConfig({
                bgGradient: normalizeBackdropGradient({
                  ...(config.bgGradient || {}),
                  enabled,
                }),
              })
            }
            defaultOpen={Boolean(config.bgGradient?.enabled)}
            forceOpen={forceOpen}
            paddedContent
          >
            <GradientStopsEditor
              value={config.bgGradient}
              fallbackColor={derivedPalette.slots.bgDeepHex}
              swatches={portraitSwatches}
              onChange={(bgGradient) =>
                updateConfig({
                  bgGradient: normalizeBackdropGradient({
                    ...bgGradient,
                    enabled: true,
                  }),
                })
              }
            />
          </SettingsExpander>
        )}

        {showScreenDimControl && show('stage-screen-dim') && (
          <Slider
            variant="row"
            label="Stage Dimming"
            description="Final dark veil across the stage to keep chat prose crisp"
            value={config.screenDimOpacity}
            min={0}
            max={90}
            defaultValue={0}
            unit="%"
            onChange={(screenDimOpacity) => updateConfig({ screenDimOpacity })}
          />
        )}
      </SettingsGroup>

      <BackdropFramingModal
        open={Boolean(framingTargetFile)}
        imageTitle={
          backgrounds.find((b) => b.fileName === framingTargetFile)?.title || framingTargetFile
        }
        isGif={isGifFileName(framingTargetFile)}
        gifAnimated={config.bgGifAnimated !== false}
        imageSrc={
          framingTargetFile ? getAuthorizedAssetUrl(buildBackgroundPublicUrl(framingTargetFile)) : ''
        }
        initialFraming={getBackdropFramingForFile(config.bgFramingMap, framingTargetFile)}
        previewEffects={{
          blurPx: config.bgBlur,
          overlayColor: config.bgOverlayColorAuto
            ? derivedPalette.slots.accentHex
            : config.bgOverlayColor,
          overlayOpacity: config.bgOverlayOpacity,
          overlayBlendMode: config.bgOverlayBlendMode,
          gradientCss:
            config.bgGradient?.enabled && config.bgGradient?.opacity > 0
              ? buildBackdropGradientCss(config.bgGradient)
              : 'none',
          gradientOpacity: config.bgGradient?.enabled ? config.bgGradient.opacity : 0,
          gradientBlendMode: config.bgGradient?.blendMode || 'normal',
          dimOpacity: config.screenDimOpacity,
        }}
        onCancel={() => setFramingTargetFile('')}
        onApply={(nextFraming) => {
          handleSetBackgroundFraming?.(framingTargetFile, nextFraming);
          setFramingTargetFile('');
        }}
      />

      <Modal
        open={Boolean(renameModal)}
        onClose={() => setRenameModal(null)}
        title="Rename Background"
        subtitle="Updates filename in backgrounds/ and keeps all character bindings intact"
        icon="edit"
        width={420}
        footer={
          <>
            <Button variant="b2" onClick={() => setRenameModal(null)}>
              Cancel
            </Button>
            <Button
              variant="b1"
              emphasis="filled"
              disabled={!renameModal?.draft?.trim()}
              onClick={handleConfirmRename}
            >
              Rename
            </Button>
          </>
        }
      >
        <Input
          label="Background Name"
          value={renameModal?.draft || ''}
          autoFocus
          onChange={(e) =>
            setRenameModal((prev) => (prev ? { ...prev, draft: e.target.value } : null))
          }
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleConfirmRename();
          }}
        />
      </Modal>

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete Background?"
        subtitle={deleteTarget?.fileName || ''}
        icon="trash"
        width={420}
        footer={
          <>
            <Button variant="b2" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button variant="b4" icon="trash" onClick={handleConfirmDelete}>
              Delete
            </Button>
          </>
        }
      >
        <div className="bb-modal-message">
          Permanently remove <strong>{deleteTarget?.title}</strong> from{' '}
          <code>data/default-user/backgrounds/</code>? Any characters bound to it will smoothly
          revert to your global stage backdrop.
        </div>
      </Modal>
    </>
  );
}




