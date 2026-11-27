import React, { useState, useMemo } from 'react';
import {
  Icon,
  Button,
  SearchInput,
  BookmarkRibbons,
  PanelScreenHeader,
  OverlayScrollArea,
} from '@ui/index.js';
import {
  SETTINGS_SCREEN_META,
  SETTINGS_SEARCH_INDEX,
} from './settingsNavigationMeta.js';
import { SettingsHubView } from './SettingsHubView.jsx';
import { ThemePresetsSection } from './sections/ThemePresetsSection.jsx';
import { ColorSchemeSection } from './sections/ColorSchemeSection.jsx';
import { ChatTextColorsSection } from './sections/ChatTextColorsSection.jsx';
import { LayoutAndSurfacesSection } from './sections/LayoutAndSurfacesSection.jsx';
import { TypographyAndCssSection } from './sections/TypographyAndCssSection.jsx';
import { ChatAndAiSection } from './sections/ChatAndAiSection.jsx';
import { SystemSection } from './sections/SystemSection.jsx';
import './SettingsTomePanel.css';

export function SettingsTomePanel({
  customization,
  onNotify,
  serverStatus = null,
  tunnelBusy = false,
  onToggleTunnelWithToast,
  onRefreshStatus,
  onOpenQrModal,
  onOpenWelcomeGuide,
  onBackToWorkspace = null,
}) {
  const [activeScreenId, setActiveScreenId] = useState(null);
  const [innerTabByScreen, setInnerTabByScreen] = useState({
    'themes-palette': 'presets',
    'surfaces-shader': 'chat-shader',
    'typography-prose': 'typography',
  });
  const [query, setQuery] = useState('');

  const trimmedQuery = query.trim().toLowerCase();
  const isSearching = trimmedQuery.length > 0;

  const matchedKeys = useMemo(() => {
    if (!isSearching) return null;
    const tokens = trimmedQuery.split(/\s+/).filter(Boolean);
    const set = new Set();
    for (const item of SETTINGS_SEARCH_INDEX) {
      if (tokens.every((tok) => item.keywords.includes(tok))) {
        set.add(item.key);
      }
    }
    return set;
  }, [isSearching, trimmedQuery]);

  const activeMeta = activeScreenId ? SETTINGS_SCREEN_META[activeScreenId] : null;
  const activeInnerTab =
    activeScreenId && activeMeta?.tabs
      ? innerTabByScreen[activeScreenId] || activeMeta.tabs[0].id
      : null;

  const handleSelectInnerTab = (nextTabId) => {
    if (!activeScreenId) return;
    setInnerTabByScreen((prev) => ({ ...prev, [activeScreenId]: nextTabId }));
  };

  const singleKeySet = useMemo(
    () => (activeMeta?.visibleKey ? new Set([activeMeta.visibleKey]) : null),
    [activeMeta?.visibleKey],
  );

  return (
    <div className="bb-settings-tome">
      <div className="bb-settings-tome__top">
        {!isSearching && activeMeta ? (
          <>
            <PanelScreenHeader
              title={activeMeta.title}
              subtitle={activeMeta.subtitle}
              icon={activeMeta.icon}
              backLabel="Back to Settings"
              onBack={() => setActiveScreenId(null)}
            />
            {activeMeta.tabs && (
              <BookmarkRibbons
                variant="secondary"
                tabs={activeMeta.tabs}
                activeId={activeInnerTab}
                onChange={handleSelectInnerTab}
              />
            )}
          </>
        ) : (
          <>
            {!isSearching && onBackToWorkspace && (
              <PanelScreenHeader
                title="Settings & Themes"
                subtitle="Personalization, Chat & AI, Network & Backup"
                icon="settings"
                backLabel="Back to Workspace"
                onBack={onBackToWorkspace}
              />
            )}
            <SearchInput
              value={query}
              onChange={setQuery}
              placeholder="Search settings, themes, colors, caching, LAN..."
            />
          </>
        )}

        {isSearching && (
          <div className="bb-settings-tome__search-banner">
            <span>
              Showing <strong>{matchedKeys.size}</strong> matching section
              {matchedKeys.size === 1 ? '' : 's'} across all categories
            </span>
            <Button variant="b2" size="sm" onClick={() => setQuery('')}>
              Clear
            </Button>
          </div>
        )}
      </div>

      <OverlayScrollArea
        className="bb-settings-tome__scroll-wrap"
        viewportClassName="bb-settings-tome__scroll"
        watchValue={`${activeScreenId || 'hub'}:${activeInnerTab || ''}:${trimmedQuery}`}
      >
        {isSearching ? (
          <>
            {matchedKeys.size === 0 && (
              <div className="bb-settings-tome__empty">
                <Icon name="search" size={22} />
                <span>No settings match &ldquo;{query.trim()}&rdquo;</span>
              </div>
            )}

            {matchedKeys.has('appearance-presets') && (
              <ThemePresetsSection customization={customization} forceOpen onNotify={onNotify} />
            )}
            {matchedKeys.has('appearance-scheme') && (
              <ColorSchemeSection customization={customization} forceOpen />
            )}
            {matchedKeys.has('appearance-chat-text') && (
              <ChatTextColorsSection customization={customization} forceOpen />
            )}
            {(matchedKeys.has('appearance-column') ||
              matchedKeys.has('appearance-shader') ||
              matchedKeys.has('appearance-ambient-lights') ||
              matchedKeys.has('appearance-tomes-backdrop')) && (
              <LayoutAndSurfacesSection
                customization={customization}
                forceOpen
                visibleKeys={matchedKeys}
              />
            )}
            {(matchedKeys.has('appearance-typography') ||
              matchedKeys.has('appearance-custom-css')) && (
              <TypographyAndCssSection
                customization={customization}
                forceOpen
                visibleKeys={matchedKeys}
                onNotify={onNotify}
              />
            )}
            {(matchedKeys.has('chatai-input') ||
              matchedKeys.has('chatai-badges') ||
              matchedKeys.has('chatai-formatting') ||
              matchedKeys.has('chatai-caching')) && (
              <ChatAndAiSection
                customization={customization}
                forceOpen
                visibleKeys={matchedKeys}
              />
            )}
            {(matchedKeys.has('system-network') ||
              matchedKeys.has('system-performance') ||
              matchedKeys.has('system-backup')) && (
              <SystemSection
                customization={customization}
                forceOpen
                visibleKeys={matchedKeys}
                onNotify={onNotify}
                serverStatus={serverStatus}
                tunnelBusy={tunnelBusy}
                onToggleTunnelWithToast={onToggleTunnelWithToast}
                onRefreshStatus={onRefreshStatus}
                onOpenQrModal={onOpenQrModal}
                onOpenWelcomeGuide={onOpenWelcomeGuide}
              />
            )}
          </>
        ) : !activeScreenId ? (
          <SettingsHubView
            customization={customization}
            serverStatus={serverStatus}
            onSelectScreen={setActiveScreenId}
          />
        ) : (
          <>
            {activeScreenId === 'themes-palette' &&
              (activeInnerTab === 'palette' ? (
                <ColorSchemeSection customization={customization} />
              ) : (
                <ThemePresetsSection customization={customization} onNotify={onNotify} />
              ))}

            {activeScreenId === 'surfaces-shader' && (
              <LayoutAndSurfacesSection
                customization={customization}
                subView={activeInnerTab || 'chat-shader'}
              />
            )}

            {activeScreenId === 'typography-prose' &&
              (activeInnerTab === 'prose-colors' ? (
                <ChatTextColorsSection customization={customization} />
              ) : (
                <TypographyAndCssSection
                  customization={customization}
                  subView="typography"
                  onNotify={onNotify}
                />
              ))}

            {activeScreenId === 'custom-css' && (
              <TypographyAndCssSection
                customization={customization}
                subView="custom-css"
                onNotify={onNotify}
              />
            )}

            {(activeScreenId === 'composer-streaming' ||
              activeScreenId === 'message-badges' ||
              activeScreenId === 'hygiene-reasoning' ||
              activeScreenId === 'context-caching') && (
              <ChatAndAiSection
                customization={customization}
                forceOpen
                visibleKeys={singleKeySet}
              />
            )}

            {(activeScreenId === 'network-remote' ||
              activeScreenId === 'performance-gpu' ||
              activeScreenId === 'backup-reset') && (
              <SystemSection
                customization={customization}
                forceOpen
                visibleKeys={singleKeySet}
                onNotify={onNotify}
                serverStatus={serverStatus}
                tunnelBusy={tunnelBusy}
                onToggleTunnelWithToast={onToggleTunnelWithToast}
                onRefreshStatus={onRefreshStatus}
                onOpenQrModal={onOpenQrModal}
                onOpenWelcomeGuide={onOpenWelcomeGuide}
              />
            )}
          </>
        )}
      </OverlayScrollArea>
    </div>
  );
}

