import React, { useState, useMemo, useRef } from 'react';
import {
  CURATED_FONT_OPTIONS,
  parseGoogleFontUrl,
} from '@core/customization/customizationDefaults.js';
import {
  Icon,
  Badge,
  Button,
  Input,
  Textarea,
  Slider,
  Dropdown,
  SettingsGroup,
  SettingsCard,
  SettingsExpander,
  SettingsSubRow,
} from '@ui/index.js';

function mergeFontOptions(baseList, googleFonts = [], importedFonts = []) {
  const map = new Map();
  for (const opt of baseList) {
    map.set(opt.value, opt);
  }
  for (const g of googleFonts) {
    if (!map.has(g.family)) {
      map.set(g.family, { value: g.family, label: `${g.family} (Google)` });
    }
  }
  for (const imp of importedFonts) {
    if (!map.has(imp.family)) {
      map.set(imp.family, { value: imp.family, label: `${imp.family} (Local)` });
    }
  }
  return Array.from(map.values());
}

export function TypographyAndCssSection({
  customization,
  forceOpen = false,
  visibleKeys = null,
  subView = 'all', // 'all' | 'typography' | 'custom-css'
  onNotify,
}) {
  const { config, updateConfig, handleUploadFont, handleRemoveFont } = customization;
  const [googleUrlDraft, setGoogleUrlDraft] = useState('');
  const [uploadingFont, setUploadingFont] = useState(false);
  const fontFileInputRef = useRef(null);

  const show = (key) => !visibleKeys || visibleKeys.has(key);

  const headingOptions = useMemo(
    () => mergeFontOptions(CURATED_FONT_OPTIONS.heading, config.googleFonts, config.importedFonts),
    [config.googleFonts, config.importedFonts],
  );
  const bodyOptions = useMemo(
    () => mergeFontOptions(CURATED_FONT_OPTIONS.body, config.googleFonts, config.importedFonts),
    [config.googleFonts, config.importedFonts],
  );
  const monoOptions = useMemo(
    () => mergeFontOptions(CURATED_FONT_OPTIONS.mono, config.googleFonts, config.importedFonts),
    [config.googleFonts, config.importedFonts],
  );

  const handleAddGoogleFont = () => {
    const parsed = parseGoogleFontUrl(googleUrlDraft);
    if (!parsed) {
      onNotify?.(
        'Paste a valid https://fonts.googleapis.com/css2?family=... stylesheet URL.',
        'error',
      );
      return;
    }
    const existing = config.googleFonts || [];
    const additions = parsed.families
      .filter((fam) => !existing.some((e) => e.family.toLowerCase() === fam.toLowerCase()))
      .map((fam) => ({
        id: `gf-${fam.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        family: fam,
        url: parsed.url,
      }));
    if (additions.length === 0) {
      onNotify?.('This Google Font family is already added.', 'info');
      setGoogleUrlDraft('');
      return;
    }
    updateConfig({
      googleFonts: [...existing, ...additions],
      fontBody: additions[0].family,
    });
    setGoogleUrlDraft('');
    onNotify?.(`Added Google Font "${additions[0].family}"`, 'success');
  };

  const handleFontFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingFont(true);
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read font file.'));
        reader.readAsDataURL(file);
      });
      const font = await handleUploadFont({ fileName: file.name, dataUrl });
      if (font) {
        updateConfig({ fontBody: font.family });
      }
    } catch (err) {
      onNotify?.(err.message || 'Font upload failed', 'error');
    } finally {
      setUploadingFont(false);
    }
  };

  const showTypography = subView === 'all' || subView === 'typography';
  const showCustomCss = subView === 'all' || subView === 'custom-css';
  const customFontCount =
    (config.googleFonts?.length || 0) + (config.importedFonts?.length || 0);

  return (
    <>
      {showTypography && show('appearance-typography') && (
        <>
          <SettingsGroup title="Scale & Font Families" icon="font">
            <SettingsCard
              icon="sliders"
              title="UI & Chat Font Scale"
              description="Scales all 6 typography steps proportionally across the app"
            >
              <Slider
                label="Global Font Scale"
                value={config.fontScale}
                min={75}
                max={135}
                defaultValue={100}
                unit="%"
                onChange={(fontScale) => updateConfig({ fontScale })}
              />
            </SettingsCard>

            <SettingsCard
              icon="font"
              title="Font Roles"
              description="Assign curated, Google, or local fonts to headings, narrative prose, and code"
            >
              <Dropdown
                label="Heading Font"
                searchable={false}
                allowStars={false}
                options={headingOptions}
                value={config.fontHeading}
                onChange={(fontHeading) => updateConfig({ fontHeading })}
              />
              <Dropdown
                label="Body & Narrative Font"
                searchable={false}
                allowStars={false}
                options={bodyOptions}
                value={config.fontBody}
                onChange={(fontBody) => updateConfig({ fontBody })}
              />
              <Dropdown
                label="Monospace & Code Font"
                searchable={false}
                allowStars={false}
                options={monoOptions}
                value={config.fontMono}
                onChange={(fontMono) => updateConfig({ fontMono })}
              />
            </SettingsCard>
          </SettingsGroup>

          <SettingsGroup title="Custom Fonts & Accessibility" icon="upload">
            <SettingsExpander
              icon="globe"
              title="Google Fonts & Local Font Files"
              description="Attach Google Fonts CSS2 stylesheets or upload .woff2 / .ttf / .otf files"
              defaultOpen={customFontCount > 0}
              forceOpen={forceOpen}
              badge={
                customFontCount > 0 ? (
                  <Badge variant="tonal" size="sm" mono>
                    {customFontCount} added
                  </Badge>
                ) : null
              }
            >
              <SettingsSubRow
                icon="globe"
                title="Add Google Font URL"
                description="Paste a https://fonts.googleapis.com/css2?family=... link"
              >
                <div className="bb-cust-font-add-row">
                  <Input
                    placeholder="https://fonts.googleapis.com/css2?family=..."
                    value={googleUrlDraft}
                    onChange={(e) => setGoogleUrlDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleAddGoogleFont();
                    }}
                  />
                  <Button
                    variant="b1"
                    size="sm"
                    emphasis="filled"
                    icon="plus"
                    disabled={!googleUrlDraft.trim()}
                    onClick={handleAddGoogleFont}
                  >
                    Add
                  </Button>
                </div>
                {(config.googleFonts || []).length > 0 && (
                  <div className="bb-cust-font-tags">
                    {config.googleFonts.map((gf) => (
                      <span key={gf.id} className="bb-cust-font-tag">
                        <span>{gf.family}</span>
                        <button
                          type="button"
                          className="bb-cust-font-tag__del"
                          title={`Remove ${gf.family}`}
                          onClick={() =>
                            updateConfig({
                              googleFonts: config.googleFonts.filter((x) => x.id !== gf.id),
                            })
                          }
                        >
                          <Icon name="close" size={12} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </SettingsSubRow>

              <SettingsSubRow
                icon="upload"
                title="Local Font Files (.woff2 / .ttf / .otf)"
                description="Stored in .nexustavern/fonts/ for offline use"
                control={
                  <>
                    <Button
                      variant="b2"
                      size="sm"
                      icon="upload"
                      disabled={uploadingFont}
                      onClick={() => fontFileInputRef.current?.click()}
                    >
                      {uploadingFont ? 'Uploading...' : 'Upload Font'}
                    </Button>
                    <input
                      ref={fontFileInputRef}
                      type="file"
                      accept=".woff2,.woff,.ttf,.otf"
                      hidden
                      onChange={handleFontFileChange}
                    />
                  </>
                }
              >
                {(config.importedFonts || []).length > 0 && (
                  <div className="bb-cust-font-tags">
                    {config.importedFonts.map((imp) => (
                      <span key={imp.id} className="bb-cust-font-tag">
                        <span>{imp.family}</span>
                        <button
                          type="button"
                          className="bb-cust-font-tag__del"
                          title={`Delete ${imp.family}`}
                          onClick={() => handleRemoveFont(imp.id)}
                        >
                          <Icon name="close" size={12} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </SettingsSubRow>
            </SettingsExpander>

            <SettingsCard
              icon="eye"
              title="Reduced Motion"
              description="Disable non-essential UI transitions and floating avatar motion"
              checked={Boolean(config.reducedMotion)}
              onToggle={(reducedMotion) => updateConfig({ reducedMotion })}
            />
          </SettingsGroup>
        </>
      )}

      {showCustomCss && show('appearance-custom-css') && (
        <SettingsGroup title="User Stylesheet" icon="fileCode">
          <SettingsCard
            icon="fileCode"
            title="Enable Custom CSS"
            description="Toggle off anytime to troubleshoot layout without losing your code"
            checked={Boolean(config.customCssEnabled)}
            onToggle={(customCssEnabled) => updateConfig({ customCssEnabled })}
          >
            <Textarea
              monospace
              rows={9}
              placeholder="/* Example: .bb-decorator-body { line-height: 1.65; } */"
              value={config.customCss}
              onChange={(e) => updateConfig({ customCss: e.target.value })}
            />
          </SettingsCard>
        </SettingsGroup>
      )}
    </>
  );
}

