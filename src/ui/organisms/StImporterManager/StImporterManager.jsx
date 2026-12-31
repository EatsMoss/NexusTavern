import React, { useMemo, useState } from 'react';
import { DirectoryPicker } from '../DirectoryPicker/DirectoryPicker.jsx';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { Badge } from '../../atoms/Badge/Badge.jsx';
import { Button } from '../../atoms/Button/Button.jsx';
import { Tooltip } from '../../atoms/Tooltip/Tooltip.jsx';
import { Input } from '../../atoms/Input/Input.jsx';
import { Checkbox } from '../../atoms/Checkbox/Checkbox.jsx';
import { ProgressIndicator } from '../../atoms/ProgressIndicator/ProgressIndicator.jsx';
import { Dropdown } from '../../molecules/Dropdown/Dropdown.jsx';
import { ToggleGroup } from '../../molecules/ToggleGroup/ToggleGroup.jsx';
import { KebabMenu } from '../../molecules/KebabMenu/KebabMenu.jsx';
import { PanelScreenHeader } from '../../molecules/PanelScreenHeader/PanelScreenHeader.jsx';
import { SettingsGroup, SettingsCard } from '../../molecules/SettingsCard/SettingsCard.jsx';
import './StImporterManager.css';

const EMPTY_ARRAY = Object.freeze([]);

export const ST_IMPORT_CATEGORIES = [
  {
    id: 'backgrounds',
    label: 'Backgrounds',
    icon: 'images',
    defaultHint: 'Scene wallpapers & animated loops (backgrounds/)',
  },
  {
    id: 'presets',
    label: 'Presets',
    icon: 'sliders',
    defaultHint: 'OpenAI, TextGen, Kobold, Novel, Instruct, Context, Sysprompt & Reasoning',
  },
  {
    id: 'characters',
    label: 'Characters',
    icon: 'addressCard',
    defaultHint: 'Character cards, tags, tag bindings & groups',
  },
  {
    id: 'personas',
    label: 'Personas',
    icon: 'user',
    defaultHint: 'User avatars, descriptions & character bindings',
  },
  {
    id: 'worlds',
    label: 'Lorebooks',
    icon: 'bookAtlas',
    defaultHint: 'World Info .json books, global triggers & character bindings (worlds/)',
  },
  {
    id: 'regex',
    label: 'Regex',
    icon: 'regex',
    defaultHint: 'Global regex rules (card rules import with cards)',
  },
  {
    id: 'chats',
    label: 'Chats',
    icon: 'comments',
    defaultHint: '1-on-1 & group .jsonl chats + media attachments',
  },
];

const CONFLICT_MODE_OPTIONS = [
  { value: 'skip', label: 'Skip Existing' },
  { value: 'overwrite', label: 'Overwrite' },
];

const PRESET_CATEGORY_SHORT_LABELS = [
  ['openai', 'Chat'],
  ['textgen', 'TextGen'],
  ['instruct', 'Instruct'],
  ['context', 'Context'],
  ['sysprompt', 'Sysprompt'],
  ['reasoning', 'Reasoning'],
  ['kobold', 'Kobold'],
  ['novel', 'Novel'],
];

function formatNum(value) {
  const num = Number(value || 0);
  return Number.isFinite(num) ? num.toLocaleString('en-US') : '0';
}

function buildCategorySubtitle(catId, counts, defaultHint) {
  if (!counts) return defaultHint;
  const entry = counts[catId];
  if (!entry) return defaultHint;

  if (catId === 'backgrounds') {
    return `${formatNum(entry.total)} background file${entry.total === 1 ? '' : 's'} ready`;
  }
  if (catId === 'presets') {
    const byCat = entry.byCategory && typeof entry.byCategory === 'object' ? entry.byCategory : {};
    const parts = PRESET_CATEGORY_SHORT_LABELS
      .filter(([key]) => Number(byCat[key] || 0) > 0)
      .map(([key, label]) => `${formatNum(byCat[key])} ${label}`);
    return parts.length > 0
      ? parts.join(' · ')
      : `${formatNum(entry.total)} preset file${entry.total === 1 ? '' : 's'} ready`;
  }
  if (catId === 'characters') {
    const parts = [`${formatNum(entry.cards ?? entry.total)} cards`];
    if (entry.tags > 0) parts.push(`${formatNum(entry.tags)} tags`);
    if (entry.groups > 0) parts.push(`${formatNum(entry.groups)} groups`);
    return parts.join(' · ');
  }
  if (catId === 'personas') {
    return `${formatNum(entry.total)} personas (${formatNum(entry.avatars)} image avatars)`;
  }
  if (catId === 'worlds') {
    return `${formatNum(entry.total)} lorebook${entry.total === 1 ? '' : 's'} in worlds/`;
  }
  if (catId === 'regex') {
    return `${formatNum(entry.total)} global script${entry.total === 1 ? '' : 's'} in settings.json`;
  }
  if (catId === 'chats') {
    const parts = [`${formatNum(entry.characterChats ?? entry.total)} chats`];
    if (entry.groupChats > 0) parts.push(`${formatNum(entry.groupChats)} group`);
    if (entry.attachments > 0) parts.push(`${formatNum(entry.attachments)} attachments`);
    return parts.join(' · ');
  }
  return defaultHint;
}


/**
 * StImporterManager — Pure M3 Solid Sheet plugin card for importing
 * Backgrounds, Characters (+ tags/groups), Personas, Regex, and Chats (+ attachments)
 * directly from a SillyTavern root directory.
 */
export function StImporterManager({
  isLocalHost = true,
  canBrowseNative = true,
  canBrowseDirectory = false,
  loadDirectory,
  rootPath = '',
  onChangeRootPath,
  onBrowseDirectory,
  onScanDirectory,
  onClearSavedState,
  browsing = false,
  scanning = false,
  scanSummary = null,
  scanError = '',
  selectedProfile = 'default-user',
  onSelectProfile,
  categories = {
    backgrounds: true,
    presets: true,
    characters: true,
    personas: true,
    worlds: true,
    regex: true,
    chats: true,
  },
  onToggleCategory,
  onSetAllCategories,
  conflictMode = 'skip',
  onChangeConflictMode,
  job = null,
  onStartImport,
  onCancelImport,
  lastReport = null,
  onDismissReport,
  onBack = null,
  hideBackButton = false,
  backLabel = 'Back to Plugins',
  className = '',
}) {
  const [directoryPickerOpen, setDirectoryPickerOpen] = useState(false);
  const isRunning = Boolean(job?.running);
  const busy = scanning || isRunning;

  const counts = scanSummary?.counts || null;
  const profiles = Array.isArray(scanSummary?.profiles) ? scanSummary.profiles : EMPTY_ARRAY;

  const profileOptions = useMemo(
    () => profiles.map((p) => ({ value: p.id, label: p.label || p.id })),
    [profiles],
  );

  const selectedCount = useMemo(
    () => ST_IMPORT_CATEGORIES.filter((c) => Boolean(categories?.[c.id])).length,
    [categories],
  );

  const totalDiscoveredItems = useMemo(() => {
    if (!counts) return null;
    return ST_IMPORT_CATEGORIES.reduce(
      (sum, cat) => sum + Number(counts?.[cat.id]?.total || 0),
      0,
    );
  }, [counts]);

  const selectedDiscoveredItems = useMemo(() => {
    if (!counts) return null;
    return ST_IMPORT_CATEGORIES.reduce((sum, cat) => {
      if (!categories?.[cat.id]) return sum;
      return sum + Number(counts?.[cat.id]?.total || 0);
    }, 0);
  }, [counts, categories]);

  const allSelected = selectedCount === ST_IMPORT_CATEGORIES.length;
  const canSubmitImport =
    isLocalHost &&
    !busy &&
    Boolean(String(rootPath || '').trim()) &&
    selectedCount > 0;

  const handleScanSubmit = (e) => {
    if (e) e.preventDefault();
    if (!isLocalHost || busy || !String(rootPath || '').trim()) return;
    onScanDirectory?.(rootPath, selectedProfile);
  };

  const menuItems = [
    {
      label: 'Rescan Directory',
      icon: 'refresh',
      disabled: !isLocalHost || busy || !String(rootPath || '').trim(),
      onClick: () => onScanDirectory?.(rootPath, selectedProfile),
    },
    {
      label: allSelected ? 'Deselect All Categories' : 'Select All Categories',
      icon: 'selectAll',
      disabled: !isLocalHost || isRunning,
      onClick: () => onSetAllCategories?.(!allSelected),
    },
    ...(rootPath || scanSummary || lastReport
      ? [
          {
            label: 'Clear Saved Directory',
            icon: 'trash',
            danger: true,
            disabled: !isLocalHost || isRunning,
            onClick: () => onClearSavedState?.(),
          },
        ]
      : []),
  ];

  const headerBadgeText = isRunning
    ? `${Math.round(job?.percent || 0)}%`
    : totalDiscoveredItems !== null
      ? formatNum(totalDiscoveredItems)
      : `${selectedCount}/${ST_IMPORT_CATEGORIES.length}`;

  return (
    <section
      className={[
        'bb-sti-sheet',
        onBack ? 'is-subscreen' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <PanelScreenHeader
        title="SillyTavern Importer"
        subtitle="Import cards, presets, chats, personas, backgrounds & regex"
        icon="fileImport"
        backLabel={backLabel}
        onBack={onBack}
        hideBackButton={hideBackButton}
        badge={
          <Badge counter
            variant={isRunning || totalDiscoveredItems !== null ? 'tonal' : 'neutral'}
            size="sm"
            mono
          >
            {headerBadgeText}
          </Badge>
        }
        actions={<KebabMenu items={menuItems} size="sm" title="SillyTavern Importer options" />}
      />

      <div className="bb-sti-sheet__body">
        {!isLocalHost ? (
          <div className="bb-sti-alert bb-sti-alert--info">
            <Icon name="info" size={16} />
            <span>
              Local directory import is available directly on the host PC where
              NexusTavern Server is running.
            </span>
          </div>
        ) : (
          <>
            <SettingsGroup
              title="SillyTavern Root Directory"
        icon="folder"
              padded
              actions={
                scanSummary?.activeProfile && profiles.length <= 1 ? (
                  <Badge variant="neutral" size="sm" mono>
                    {scanSummary.activeProfile}
                  </Badge>
                ) : null
              }
            >
              <form className="bb-sti-path-group" onSubmit={handleScanSubmit}>
                <div className="bb-sti-path-row">
                  <div className="bb-sti-path-input-wrap">
                    <Input
                      type="text"
                      icon="folder"
                      pill
                      placeholder="C:\SillyTavern"
                      value={rootPath}
                      disabled={isRunning}
                      onChange={(e) => onChangeRootPath?.(e.target.value)}
                      onClear={!busy ? () => onChangeRootPath?.('') : null}
                      clearTitle="Clear path"
                      aria-label="SillyTavern Root Directory"
                    />
                  </div>

                    {(canBrowseNative || canBrowseDirectory) && (
                      <Button
                        variant={browsing ? 'b4' : 'b2'}
                        size="sm"
                        icon={browsing ? <ProgressIndicator size="xs" /> : 'folder'}
                        disabled={busy}
                        title={
                          browsing
                            ? 'Cancel folder picker (or check your taskbar if dialog opened in background)'
                            : 'Browse folders on this device'
                        }
                        onClick={() => canBrowseNative
                          ? onBrowseDirectory?.()
                          : setDirectoryPickerOpen(true)}
                      >
                        {browsing ? 'Cancel' : 'Browse'}
                      </Button>
                    )}

                    <Button
                      type="submit"
                      variant="b1"
                      emphasis="tonal"
                      size="sm"
                      icon={scanning ? <ProgressIndicator size="xs" /> : 'search'}
                      disabled={busy || !String(rootPath || '').trim()}
                      title="Scan SillyTavern directory"
                    >
                      Scan
                    </Button>
                  </div>
                </form>

                {profiles.length > 1 && (
                  <Dropdown
                    label="SillyTavern User Profile"
                    options={profileOptions}
                    value={selectedProfile}
                    disabled={busy}
                    onChange={(val) => onSelectProfile?.(val)}
                  />
                )}

                {scanError && (
                  <div className="bb-sti-alert" role="alert">
                    <Icon name="errorCircle" size={16} />
                    <span>{scanError}</span>
                  </div>
                )}

                {scanSummary && !scanError && (
                  <div className="bb-sti-scan-status">
                    <Tooltip content={scanSummary.profilePath} mono>
                      <span className="bb-sti-scan-status__main">
                        <span className="bb-sti-scan-status__dot" />
                        <span>{scanSummary.resolvedRoot}</span>
                      </span>
                    </Tooltip>
                    <Badge counter variant="neutral" size="sm" mono>
                      {formatNum(totalDiscoveredItems)} items
                    </Badge>
                  </div>
                )}
              </SettingsGroup>

              <SettingsGroup
                title={`Categories (${selectedCount}/${ST_IMPORT_CATEGORIES.length})`}
        icon="database"
                actions={
                  <Button
                    variant="b2"
                    size="sm"
                    disabled={isRunning}
                    onClick={() => onSetAllCategories?.(!allSelected)}
                  >
                    {allSelected ? 'Deselect All' : 'Select All'}
                  </Button>
                }
              >
                {ST_IMPORT_CATEGORIES.map((cat) => {
                  const checked = Boolean(categories?.[cat.id]);
                  const catCount = counts ? Number(counts?.[cat.id]?.total ?? 0) : null;
                  const subtitle = buildCategorySubtitle(cat.id, counts, cat.defaultHint);

                  return (
                    <div
                      key={cat.id}
                      role="checkbox"
                      aria-checked={checked}
                      aria-disabled={isRunning || undefined}
                      tabIndex={isRunning ? -1 : 0}
                      className={[
                        'bb-sti-cat-row',
                        checked ? 'is-selected' : '',
                        isRunning ? 'is-disabled' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      onClick={() => {
                        if (!isRunning) onToggleCategory?.(cat.id, !checked);
                      }}
                      onKeyDown={(e) => {
                        if (isRunning) return;
                        if (e.key === ' ' || e.key === 'Enter') {
                          e.preventDefault();
                          onToggleCategory?.(cat.id, !checked);
                        }
                      }}
                    >
                      <Checkbox checked={checked} disabled={isRunning} interactive={false} />
                      <span className="bb-sti-cat-icon" aria-hidden="true">
                        <Icon name={cat.icon} size={16} />
                      </span>
                      <div className="bb-sti-cat-text">
                        <span className="bb-sti-cat-title">{cat.label}</span>
                        <Tooltip content={subtitle}>
                          <span className="bb-sti-cat-sub">
                            {subtitle}
                          </span>
                        </Tooltip>
                      </div>
                      <Badge counter
                        variant="neutral"
                        size="xs"
                        mono
                        muted={catCount === null || catCount === 0}
                      >
                        {catCount !== null ? formatNum(catCount) : '—'}
                      </Badge>
                    </div>
                  );
                })}
              </SettingsGroup>

      <SettingsGroup title="Conflict Policy" icon="sliders">
                <SettingsCard
                  title="Duplicate Handling"
                  description={
                    conflictMode === 'overwrite'
                      ? 'Replaces matching files, tags & rules'
                      : 'Safely keeps existing NexusTavern items'
                  }
                  wrapNarrow
                  control={
                    <ToggleGroup
                      size="sm"
                      options={CONFLICT_MODE_OPTIONS.map((opt) => ({
                        ...opt,
                        disabled: isRunning,
                      }))}
                      value={conflictMode}
                      onChange={(mode) => onChangeConflictMode?.(mode)}
                    />
                  }
                />
              </SettingsGroup>

              {isRunning ? (
                <div className="bb-sti-progress-card">
                  <ProgressIndicator
                    variant="linear"
                    size="md"
                    value={typeof job?.percent === 'number' ? job.percent : null}
                    label={job?.label || 'Importing SillyTavern data...'}
                    showValue
                  />
                  <div className="bb-sti-progress-foot">
                    <span>
                      {formatNum(job?.processed)} / {formatNum(job?.total)} operations
                    </span>
                    <Button
                      variant="b4"
                      size="sm"
                      pill
                      icon="close"
                      onClick={() => onCancelImport?.()}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <Button
                  variant="b1"
                  emphasis="filled"
                  size="md"
                  pill
                  fullWidth
                  icon="fileImport"
                  disabled={!canSubmitImport}
                  onClick={() => onStartImport?.()}
                >
                  {selectedDiscoveredItems !== null
                    ? `Import Selected (${formatNum(selectedDiscoveredItems)})`
                    : 'Import Selected from SillyTavern'}
                </Button>
              )}

              {!isRunning && job?.error && (
                <div className="bb-sti-alert" role="alert">
                  <Icon name="errorCircle" size={16} />
                  <span>{job.error}</span>
                </div>
              )}

              {!isRunning && lastReport && (
                <div className="bb-sti-report">
                  <div className="bb-sti-report__head">
                    <span className="bb-sti-report__title">
                      <Icon
                        name={lastReport.canceled ? 'warning' : 'check'}
                        size={15}
                      />
                      <span>
                        {lastReport.canceled ? 'Import Canceled' : 'Last Import Summary'}
                      </span>
                    </span>
                    {onDismissReport && (
                      <Button
                        variant="b2"
                        size="sm"
                        icon="close"
                        title="Hide summary"
                        onClick={() => onDismissReport?.()}
                      />
                    )}
                  </div>

                  <div className="bb-sti-report__metrics">
                    <Badge counter variant="saved" size="sm" mono>
                      Imported: {formatNum(lastReport.totals?.imported)}
                    </Badge>
                    <Badge counter variant="neutral" size="sm" mono>
                      Skipped: {formatNum(lastReport.totals?.skipped)}
                    </Badge>
                    {Number(lastReport.totals?.errors) > 0 && (
                      <Badge counter variant="danger" size="sm" mono>
                        Errors: {formatNum(lastReport.totals?.errors)}
                      </Badge>
                    )}
                  </div>

                  <div className="bb-sti-report__breakdown">
                    {ST_IMPORT_CATEGORIES.map((cat) => {
                      const b = lastReport.categories?.[cat.id];
                      if (!b || (b.imported === 0 && b.skipped === 0 && b.errors === 0)) {
                        return null;
                      }
                      return (
                        <span key={cat.id}>
                          {cat.label}: +{formatNum(b.imported)}
                          {b.skipped > 0 ? ` (${formatNum(b.skipped)} skipped)` : ''}
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      <DirectoryPicker
        open={directoryPickerOpen && isLocalHost && !busy}
        initialPath={rootPath}
        loadDirectory={loadDirectory}
        onClose={() => setDirectoryPickerOpen(false)}
        onSelect={(nextPath) => {
          setDirectoryPickerOpen(false);
          onChangeRootPath?.(nextPath);
          onScanDirectory?.(nextPath, selectedProfile);
        }}
      />
    </section>
  );
}

