import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Icon,
  Button,
  SearchInput,
  ModuleNavCard,
  PanelScreenHeader,
  OverlayScrollArea,
  ViewTransitionStage,
} from '@ui/index.js';
import {
  SETTINGS_SCREEN_META,
  getSettingsKeysForScreen,
  matchSettingsQuery,
} from './settingsNavigationMeta.js';
import { SettingsHubView } from './SettingsHubView.jsx';
import { ThemePresetsSection } from './sections/ThemePresetsSection.jsx';
import { ColorSchemeSection } from './sections/ColorSchemeSection.jsx';
import { LayoutAndSurfacesSection } from './sections/LayoutAndSurfacesSection.jsx';
import { TypographyAndCssSection } from './sections/TypographyAndCssSection.jsx';
import { ChatAndAiSection } from './sections/ChatAndAiSection.jsx';
import { SystemSection } from './sections/SystemSection.jsx';
import './SettingsTomePanel.css';

export function SettingsTomePanel({
  customization,
  loreSettingsContent = null,
  onNotify,
  serverStatus = null,
  tunnelBusy = false,
  onToggleTunnelWithToast,
  onRefreshStatus,
  onOpenQrModal,
  onOpenWelcomeGuide,
}) {
  const [activeScreenId, setActiveScreenId] = useState(null);
  const [query, setQuery] = useState('');
  const scrollRef = useRef(null);

  const trimmedQuery = query.trim().toLowerCase();
  const isSearching = trimmedQuery.length > 0;

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
  }, [activeScreenId, isSearching]);

  const searchResult = useMemo(() => matchSettingsQuery(trimmedQuery), [trimmedQuery]);
  const matchedKeys = searchResult.keys;
  const matchedScreens = searchResult.screenIds;

  const activeMeta = activeScreenId ? SETTINGS_SCREEN_META[activeScreenId] : null;
  const activeScreenKeys = useMemo(
    () => (activeScreenId ? getSettingsKeysForScreen(activeScreenId) : null),
    [activeScreenId],
  );

  return (
    <div className="bb-settings-tome">
      <div className="bb-settings-tome__top">
        {!isSearching && activeMeta && (
          <PanelScreenHeader
            title={activeMeta.title}
            subtitle={activeMeta.subtitle}
            icon={activeMeta.icon}
            backLabel="Back to Settings"
            onBack={() => setActiveScreenId(null)}
          />
        )}

        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder="Search settings, themes, lore, caching, LAN..."
        />

        {isSearching && (
          <div className="bb-settings-tome__search-banner">
            <span>
              Showing <strong>{searchResult.count}</strong> matching setting
              {searchResult.count === 1 ? '' : 's'}
            </span>
            <Button variant="b2" size="sm" onClick={() => setQuery('')}>
              Clear
            </Button>
          </div>
        )}
      </div>

      <OverlayScrollArea
        scrollRef={scrollRef}
        className="bb-settings-tome__scroll-wrap"
        viewportClassName="bb-settings-tome__scroll"
        watchValue={`${activeScreenId || 'hub'}:${trimmedQuery}`}
      >
        <ViewTransitionStage
          viewKey={isSearching ? 'search' : activeScreenId || 'hub'}
          depth={isSearching ? 0 : activeScreenId ? 1 : 0}
          className="bb-settings-tome__stage"
        >
        {isSearching ? (
          <>
            {searchResult.count === 0 && (
              <div className="bb-settings-tome__empty">
                <Icon name="search" size={22} />
                <span>No settings match &ldquo;{query.trim()}&rdquo;</span>
              </div>
            )}

            {matchedScreens.has('themes-palette') && (
              <>
                {matchedKeys.has('theme-presets') && (
                  <ThemePresetsSection customization={customization} onNotify={onNotify} />
                )}
                <ColorSchemeSection
                  customization={customization}
                  forceOpen
                  visibleKeys={matchedKeys}
                />
              </>
            )}

            {matchedScreens.has('stage-layout-fonts') && (
              <>
                <LayoutAndSurfacesSection
                  customization={customization}
                  forceOpen
                  visibleKeys={matchedKeys}
                />
                <TypographyAndCssSection
                  customization={customization}
                  forceOpen
                  visibleKeys={matchedKeys}
                  onNotify={onNotify}
                />
              </>
            )}

            {(matchedScreens.has('chat-experience') ||
              matchedScreens.has('ai-context-reasoning')) && (
              <ChatAndAiSection
                customization={customization}
                forceOpen
                visibleKeys={matchedKeys}
              />
            )}

            {matchedScreens.has('system-network-backup') && (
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
            {matchedScreens.has('lore-scan-budget') && loreSettingsContent && (
              <ModuleNavCard icon="bookAtlas" title="Scan & Budget Rules"
                subtitle="Lore retrieval, scanning, budget, providers & Lore Inspector"
                onClick={() => { setQuery(''); setActiveScreenId('lore-scan-budget'); }} />
            )}
          </>
        ) : !activeScreenId ? (
          <SettingsHubView
            customization={customization}
            hasLoreSettings={Boolean(loreSettingsContent)}
            serverStatus={serverStatus}
            onSelectScreen={setActiveScreenId}
          />
        ) : (
          <>
            {activeScreenId === 'lore-scan-budget' && loreSettingsContent}
            {activeScreenId === 'themes-palette' && (
              <>
                <ThemePresetsSection customization={customization} onNotify={onNotify} />
                <ColorSchemeSection
                  customization={customization}
                  visibleKeys={activeScreenKeys}
                />
              </>
            )}

            {activeScreenId === 'stage-layout-fonts' && (
              <>
                <LayoutAndSurfacesSection
                  customization={customization}
                  visibleKeys={activeScreenKeys}
                />
                <TypographyAndCssSection
                  customization={customization}
                  visibleKeys={activeScreenKeys}
                  onNotify={onNotify}
                />
              </>
            )}

            {(activeScreenId === 'chat-experience' ||
              activeScreenId === 'ai-context-reasoning') && (
              <ChatAndAiSection
                customization={customization}
                visibleKeys={activeScreenKeys}
              />
            )}

            {activeScreenId === 'system-network-backup' && (
              <SystemSection
                customization={customization}
                visibleKeys={activeScreenKeys}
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
        </ViewTransitionStage>
      </OverlayScrollArea>
    </div>
  );
}

