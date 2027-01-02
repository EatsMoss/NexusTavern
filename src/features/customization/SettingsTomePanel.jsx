import React, { useState, useMemo, useRef, useEffect, cloneElement, isValidElement } from 'react';
import { Icon, Button, SearchInput, ViewTransitionStage, CategoryWorkspace, CategoryWorkspaceSidebar,
  CategoryWorkspaceTitle, CategoryWorkspaceItem, CategoryWorkspaceMain, CategoryWorkspacePath,
  CategoryWorkspaceHeader, CategoryWorkspaceScroll, CategoryWorkspaceDestination as SettingsDestination } from '@ui/index.js';
import { SETTINGS_CATEGORY_ORDER, SETTINGS_CATEGORY_META, SETTINGS_CATEGORY_SECTIONS, findSettingsDestinations, getRelatedSettingsDestinations } from './settingsNavigationMeta.js';
import { ThemePresetsSection } from './sections/ThemePresetsSection.jsx';
import { ColorSchemeSection } from './sections/ColorSchemeSection.jsx';
import { LayoutAndSurfacesSection } from './sections/LayoutAndSurfacesSection.jsx';
import { TypographyAndCssSection } from './sections/TypographyAndCssSection.jsx';
import { ChatAndAiSection } from './sections/ChatAndAiSection.jsx';
import { SystemSection } from './sections/SystemSection.jsx';
import { useViewport } from '@core/hooks/useViewport.js';
import { useMobileBackIntercept } from '@core/hooks/backNavigationStack.js';
import './SettingsTomePanel.css';

export function SettingsTomePanel({ customization, loreSettingsContent = null, promptsSettingsContent = null, onNotify, onClose,
  serverStatus = null, tunnelBusy = false, onToggleTunnelWithToast, onRefreshStatus, onOpenQrModal, onOpenWelcomeGuide }) {
  const [categoryId, setCategoryId] = useState('personalization');
  const [sectionId, setSectionId] = useState(null);
  const [query, setQuery] = useState('');
  const [mobileCategories, setMobileCategories] = useState(true);
  const [expandedCategoryId, setExpandedCategoryId] = useState('personalization');
  const { isMobile } = useViewport();
  const scrollRef = useRef(null);
  const titleRef = useRef(null);
  const isSearching = Boolean(query.trim());
  const categories = SETTINGS_CATEGORY_ORDER.filter((id) => (id !== 'lorebooks' || loreSettingsContent) && (id !== 'prompts' || promptsSettingsContent));
  const category = SETTINGS_CATEGORY_META[categoryId];
  const subsection = SETTINGS_CATEGORY_SECTIONS[categoryId].find((item) => item.id === sectionId);
  const visibleKeys = useMemo(() => subsection ? new Set(subsection.keys) : null, [subsection]);
  const results = useMemo(() => findSettingsDestinations(query, Boolean(loreSettingsContent), Boolean(promptsSettingsContent)), [query, loreSettingsContent, promptsSettingsContent]);
  const related = subsection ? getRelatedSettingsDestinations(categoryId, sectionId, Boolean(loreSettingsContent), Boolean(promptsSettingsContent)) : [];
  const showCategories = isMobile && mobileCategories && !isSearching;
  const goBack = () => {
    if (isSearching) setQuery('');
    else if (sectionId) setSectionId(null);
    else setMobileCategories(true);
  };
  useMobileBackIntercept(Boolean(isMobile && (sectionId || isSearching || !mobileCategories)), goBack);
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    if (!showCategories && !isSearching) titleRef.current?.focus({ preventScroll: true });
  }, [categoryId, sectionId, isSearching, showCategories]);
  const openCategory = (id) => {
    const isSameOverview = !isSearching && categoryId === id && !sectionId;
    setQuery(''); setCategoryId(id); setSectionId(id === 'prompts' ? 'configuration' : null); setMobileCategories(false);
    setExpandedCategoryId((previous) => (isSameOverview && previous === id) ? null : id);
  };
  const openSubcategory = (id, destination) => {
    setQuery(''); setCategoryId(id); setSectionId(destination); setMobileCategories(false);
    setExpandedCategoryId(id);
  };
  return <CategoryWorkspace className={`bb-settings-tome ${showCategories ? 'is-category-list' : ''}`}>
    <CategoryWorkspaceSidebar className="bb-settings-tome__sidebar" aria-label="Settings navigation">
      <CategoryWorkspaceTitle className="bb-settings-tome__title" icon="settings" actions={isMobile && onClose && <Button variant="b2" size="sm" icon="close" aria-label="Close settings" onClick={onClose} />}>Settings</CategoryWorkspaceTitle>
      <div className="bb-settings-tome__search" onKeyDown={(e) => {
        if (e.key === 'Escape' && query) { e.preventDefault(); e.stopPropagation(); setQuery(''); }
      }}><SearchInput value={query} onChange={setQuery} placeholder="Search settings..." /></div>
      <nav className="bb-settings-tome__categories bb-category-workspace__items" aria-label="Settings categories">
        {categories.map((id) => <div key={id} className="bb-settings-tome__category-group">
          <CategoryWorkspaceItem active={!isSearching && id === categoryId} aria-current={!isSearching && id === categoryId ? 'page' : undefined}
          aria-expanded={!isMobile && expandedCategoryId === id} aria-controls={`settings-sections-${id}`}
          className={`bb-settings-tome__category ${!isSearching && id === categoryId ? 'is-active' : ''}`}
          onClick={() => openCategory(id)}>
          <Icon name={SETTINGS_CATEGORY_META[id].icon} />
          <span><span>{SETTINGS_CATEGORY_META[id].title}</span><small>{SETTINGS_CATEGORY_META[id].description}</small></span>
          <Icon name={!isMobile && expandedCategoryId === id ? 'chevronDown' : 'chevronRight'} />
        </CategoryWorkspaceItem>
          <div id={`settings-sections-${id}`} className="bb-settings-tome__subcategories bb-category-workspace__subitems" hidden={isMobile || expandedCategoryId !== id}>
            {SETTINGS_CATEGORY_SECTIONS[id].map((item) => <button type="button" key={item.id}
              className="bb-settings-tome__subcategory bb-category-workspace__subitem" aria-current={!isSearching && categoryId === id && sectionId === item.id ? 'page' : undefined}
              onClick={() => openSubcategory(id, item.id)}><Icon name={item.icon} /><span>{item.title}</span></button>)}
          </div>
        </div>)}
      </nav>
    </CategoryWorkspaceSidebar>
    <CategoryWorkspaceMain className="bb-settings-tome__main" aria-label="Settings content">
      <CategoryWorkspacePath className="bb-settings-tome__path">
          {(subsection || isSearching || isMobile) && <Button variant="b2" size="sm" icon="arrowLeft"
            aria-label={isSearching ? 'Back from search' : subsection ? `Back to ${category.title}` : 'Back to Settings'} onClick={goBack} />}
          <nav className="bb-category-workspace__crumbs" aria-label="Settings path">
            {isSearching ? <>
              <button type="button" className="bb-category-workspace__crumb" onClick={() => setQuery('')}>Settings</button>
              <span className="bb-category-workspace__crumb-sep" aria-hidden="true">/</span>
              <span className="bb-category-workspace__crumb-current" aria-current="page">Search</span>
            </> : subsection ? <>
              {isMobile ? <button type="button" className="bb-category-workspace__crumb" onClick={() => { setSectionId(null); setMobileCategories(true); }}>Settings</button>
                : <span className="bb-category-workspace__crumb-label">Settings</span>}
              <span className="bb-category-workspace__crumb-sep" aria-hidden="true">/</span>
              <button type="button" className="bb-category-workspace__crumb" onClick={() => setSectionId(null)}>{category.title}</button>
              <span className="bb-category-workspace__crumb-sep" aria-hidden="true">/</span>
              <span className="bb-category-workspace__crumb-current" aria-current="page">{subsection.title}</span>
            </> : <>
              {isMobile ? <button type="button" className="bb-category-workspace__crumb" onClick={() => setMobileCategories(true)}>Settings</button>
                : <span className="bb-category-workspace__crumb-label">Settings</span>}
              <span className="bb-category-workspace__crumb-sep" aria-hidden="true">/</span>
              <span className="bb-category-workspace__crumb-current" aria-current="page">{category.title}</span>
            </>}
          </nav>
          {onClose && <Button className="bb-settings-tome__close" variant="b2" size="sm" icon="close" aria-label="Close settings" onClick={onClose} />}
      </CategoryWorkspacePath>
      <CategoryWorkspaceHeader className="bb-settings-tome__header" titleRef={titleRef}
        title={isSearching ? 'Search Results' : subsection?.title || category.title}
        description={isSearching ? `${results.length} matching section${results.length === 1 ? '' : 's'}` : subsection?.description || category.description} />
      <CategoryWorkspaceScroll scrollRef={scrollRef} className="bb-settings-tome__scroll-wrap"
        viewportClassName="bb-settings-tome__scroll" watchValue={`${categoryId}:${sectionId}:${query}`}>
        <ViewTransitionStage viewKey={isSearching ? 'search' : `${categoryId}:${sectionId || 'category'}`}
          depth={subsection ? 1 : 0} className="bb-settings-tome__stage bb-category-workspace__stage">
          {isSearching ? <div className="bb-settings-destinations bb-category-workspace__destinations">
            {results.length === 0 && <div className="bb-settings-tome__empty"><Icon name="search" size={28} /><strong>No settings found</strong><span>Try a different name or keyword.</span><Button variant="b2" size="sm" onClick={() => setQuery('')}>Clear search</Button></div>}
            {results.map((item) => <SettingsDestination className="bb-settings-destination" key={`${item.categoryId}:${item.id}`} item={item}
              trail={item.categoryTitle} onClick={() => openSubcategory(item.categoryId, item.id)} />)}
          </div> : !subsection ? <div className="bb-settings-destinations bb-category-workspace__destinations">
            {SETTINGS_CATEGORY_SECTIONS[categoryId].map((item) => <SettingsDestination className="bb-settings-destination" key={item.id} item={item}
              onClick={() => openSubcategory(categoryId, item.id)} />)}
          </div> : <div className="bb-settings-controls">
            {categoryId === 'personalization' && <>
              {subsection.keys.includes('theme-presets') && <ThemePresetsSection customization={customization} onNotify={onNotify} />}
                {subsection.keys.some((key) => key.startsWith('theme-')) && <ColorSchemeSection customization={customization} forceOpen visibleKeys={visibleKeys} />}
                {subsection.keys.some((key) => key.startsWith('stage-')) && <>
                  <LayoutAndSurfacesSection customization={customization} forceOpen visibleKeys={visibleKeys} />
                  <TypographyAndCssSection customization={customization} forceOpen visibleKeys={visibleKeys} onNotify={onNotify} />
                </>}
            </>}
            {(categoryId === 'chat' || categoryId === 'ai' || categoryId === 'groups') && <ChatAndAiSection customization={customization} forceOpen visibleKeys={visibleKeys} />}
            {categoryId === 'prompts' && promptsSettingsContent}
            {categoryId === 'lorebooks' && (isValidElement(loreSettingsContent) ? cloneElement(loreSettingsContent, { settingsSection: subsection.id }) : loreSettingsContent)}
            {(categoryId === 'network' || categoryId === 'system') && <SystemSection customization={customization} forceOpen visibleKeys={visibleKeys}
              onNotify={onNotify} serverStatus={serverStatus} tunnelBusy={tunnelBusy} onToggleTunnelWithToast={onToggleTunnelWithToast}
              onRefreshStatus={onRefreshStatus} onOpenQrModal={onOpenQrModal} onOpenWelcomeGuide={onOpenWelcomeGuide} />}
            {related.length > 0 && <nav className="bb-settings-related" aria-label="Related settings">
              <h3>Related settings</h3>
              <div className="bb-settings-destinations bb-category-workspace__destinations">
                {related.map((item) => <SettingsDestination className="bb-settings-destination" key={`${item.categoryId}:${item.id}`} item={item}
                  trail={item.categoryTitle} onClick={() => openSubcategory(item.categoryId, item.id)} />)}
              </div>
            </nav>}
          </div>}
        </ViewTransitionStage>
      </CategoryWorkspaceScroll>
    </CategoryWorkspaceMain>
  </CategoryWorkspace>;
}