import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeWorkspacePages, resolveWorkspaceWidth, resolveLeftPageOpen, WORKSPACE_PANEL_GAP } from '../src/core/session/workspaceNavigation.js';
import { sanitizeUiState } from '../src/core/session/sessionApi.js';
import { resolveLayoutMode } from '../src/core/hooks/viewportMath.js';
import { computeAdaptiveTomeGeometry } from '../src/core/hooks/adaptivePanesMath.js';

describe('workspace navigation', () => {
  it('places the right toggle at the workspace edge with accurate open and close descriptions', () => {
    const topBar = readFileSync(new URL('../src/ui/organisms/TopBar/TopBar.jsx', import.meta.url), 'utf8');
    const layout = readFileSync(new URL('../src/ui/layouts/WorkspaceLayout/WorkspaceLayout.jsx', import.meta.url), 'utf8');
    const css = readFileSync(new URL('../src/ui/layouts/WorkspaceLayout/WorkspaceLayout.css', import.meta.url), 'utf8');
    assert.match(topBar, /rightOpen \? 'Close' : 'Open'/);
    assert.match(topBar, /Character Definitions & Advanced Settings/);
    assert.match(topBar, /title=\{rightToggleLabel\}/);
    assert.match(topBar, /aria-label=\{rightToggleLabel\}/);
    assert.doesNotMatch(topBar, /Selected Character, Prompts, Media & Plugins Tome/);
    assert.match(topBar, /createPortal\(rightToggle, headerActionsTarget\)/);
    assert.match(layout, /className="bb-workspace-header-actions" ref=\{setHeaderActionsTarget\}/);
    assert.match(css, /\.bb-workspace-header-actions\s*\{[^}]*right: calc\(var\(--bb-chat-right-inset\) \+ 8px\);/);
  });

  it('centers the chat in the application with symmetric space for docked panels and the rail', () => {
    const layout = readFileSync(new URL('../src/ui/layouts/WorkspaceLayout/WorkspaceLayout.jsx', import.meta.url), 'utf8');
    const css = readFileSync(new URL('../src/ui/layouts/WorkspaceLayout/WorkspaceLayout.css', import.meta.url), 'utf8');
    assert.match(layout, /'--bb-docked-left-inset': !isModalDrawer && leftOpen/);
    assert.match(layout, /'--bb-docked-right-inset': !isModalDrawer && rightOpen/);
    assert.match(css, /--bb-center-inset: max\(/);
    assert.match(css, /--bb-center-inset: max\(var\(--bb-chat-left-inset\), var\(--bb-chat-right-inset\)\)/);
    assert.match(css, /\.bb-chat-window-surface\s*\{[^}]*inset: var\(--bb-workspace-panel-gap\) var\(--bb-chat-right-inset\) var\(--bb-workspace-panel-gap\) var\(--bb-chat-left-inset\);/);
    assert.match(layout, /<div className="bb-chat-window-surface" aria-hidden="true"><AmbientSurfaceLight \/><\/div>/);
    assert.match(css, /calc\(var\(--bb-workspace-panel-gap\) \+ var\(--bb-navigation-inset\) \+ var\(--bb-docked-left-inset, 0px\) - var\(--bb-unified-panel-inset\)\)/);
    assert.match(css, /calc\(var\(--bb-workspace-panel-gap\) \+ var\(--bb-docked-right-inset, 0px\)\)/);
    assert.match(css, /\.bb-app-shell:not\(\.bb-app-shell--compact\) \.bb-center-column\s*\{\s*position: absolute;\s*inset: var\(--bb-workspace-panel-gap\) var\(--bb-center-inset\);\s*height: auto;/);
    assert.match(css, /\.bb-app-shell--expanded-dual \.bb-tome--right\.bb-workspace-panel\s*\{\s*margin-left: auto;/);
    for (const viewport of [768, 1280, 1800, 1920, 2560]) {
      for (const rail of [0, 64]) {
        for (const left of [0, 400, 550]) {
          for (const right of [0, 400, 550]) {
            const docked = viewport >= 1800;
            const leftInset = 8 + (rail ? rail + 8 : 0) + (docked && left ? left + (rail ? 0 : 8) : 0);
            const rightInset = 8 + (docked && right ? right + 8 : 0);
            const inset = Math.max(leftInset, rightInset);
            const chatWidth = viewport - 2 * inset;
            assert.equal(inset + chatWidth / 2, viewport / 2);
            assert.ok(chatWidth > 0);
            assert.ok(inset >= leftInset && inset >= rightInset);
            const surfaceWidth = viewport - leftInset - rightInset;
            assert.ok(surfaceWidth >= chatWidth);
            if (docked && left && !right) {
              assert.equal(viewport - rightInset, viewport - WORKSPACE_PANEL_GAP);
              assert.ok(surfaceWidth > chatWidth);
            }
          }
        }
      }
    }
  });

  it('uses the shared character information icon for the right tome and its sandbox preview', () => {
    const icons = readFileSync(new URL('../src/ui/atoms/Icon/Icon.jsx', import.meta.url), 'utf8');
    const topBar = readFileSync(new URL('../src/ui/organisms/TopBar/TopBar.jsx', import.meta.url), 'utf8');
    const showcase = readFileSync(new URL('../src/ui/tokens/OrganismsShowcase.jsx', import.meta.url), 'utf8');
    assert.match(icons, /characterInfo:\s*\([\s\S]*?<circle cx="9" cy="7" r="4"\s*\/>[\s\S]*?fillRule="evenodd"/);
    assert.match(topBar, /icon=\{<Icon name="characterInfo" size=\{21\} className="bb-topbar__book-icon"\s*\/>\}/);
    assert.match(topBar, /onClick=\{onToggleRight\}/);
    assert.match(showcase, /<TopBar/);
  });

  it('toggles the current left page and opens a different page for every menu destination', () => {
    const pageIds = ['characters', 'chats', 'worldinfo', 'media', 'extensions', 'aiconfig', 'usersettings'];
    for (const currentPageId of pageIds) {
      assert.equal(resolveLeftPageOpen(currentPageId, currentPageId, true), false);
      assert.equal(resolveLeftPageOpen(currentPageId, currentPageId, false), true);
      for (const selectedPageId of pageIds.filter((id) => id !== currentPageId)) {
        assert.equal(resolveLeftPageOpen(currentPageId, selectedPageId, true), true);
        assert.equal(resolveLeftPageOpen(currentPageId, selectedPageId, false), true);
      }
    }
  });

  it('routes repeated menu selection through the existing adaptive left pane setter', () => {
    const shell = readFileSync(new URL('../src/app/AppShell/AppShell.jsx', import.meta.url), 'utf8');
    const handler = shell.slice(shell.indexOf('const handleSelectLeftPage'), shell.indexOf('const [aiSubTab'));
    assert.match(handler, /setLeftOpen\(\(isOpen\) => resolveLeftPageOpen\(leftTab, id, isOpen\)\)/);
    assert.match(handler, /setLeftTab\(id\)/);
    assert.match(handler, /\[leftTab, setLeftOpen, layoutMode\]/);
    assert.match(handler, /id === 'usersettings' && layoutMode !== 'compact'/);
    assert.match(shell, /onSelect=\{handleSelectLeftPage\}/);
  });

  it('removes the redundant left tome toggle while retaining chat history and the right tome toggle', () => {
    const topBar = readFileSync(new URL('../src/ui/organisms/TopBar/TopBar.jsx', import.meta.url), 'utf8');
    const css = readFileSync(new URL('../src/ui/organisms/TopBar/TopBar.css', import.meta.url), 'utf8');
    const shell = readFileSync(new URL('../src/app/AppShell/AppShell.jsx', import.meta.url), 'utf8');
    const showcase = readFileSync(new URL('../src/ui/tokens/OrganismsShowcase.jsx', import.meta.url), 'utf8');
    assert.doesNotMatch(topBar, /onToggleLeft|leftOpen|leftTomeInset|bb-topbar__drawer-slot--left/);
    assert.doesNotMatch(css, /bb-topbar__drawer-slot--left|--bb-topbar-left-inset/);
    assert.doesNotMatch(shell, /onToggleLeft=/);
    assert.doesNotMatch(showcase, /onToggleLeft=/);
    assert.match(topBar, /onClick=\{onToggleRight\}/);
    assert.match(topBar, /onToggleChatList/);
    assert.match(shell, /onToggleChatList=\{chat.handleToggleChatList\}/);
  });

  it('joins the rail and open left tome in desktop layouts without changing compact rendering', () => {
    const layout = readFileSync(new URL('../src/ui/layouts/WorkspaceLayout/WorkspaceLayout.jsx', import.meta.url), 'utf8');
    const css = readFileSync(new URL('../src/ui/layouts/WorkspaceLayout/WorkspaceLayout.css', import.meta.url), 'utf8');
    assert.match(layout, /navigationRail && leftOpen \? ' has-unified-left-panel' : ''/);
    const compactReturn = layout.slice(layout.indexOf('if (isCompact)'), layout.indexOf('className={`bb-app-shell'));
    assert.doesNotMatch(compactReturn, /has-unified-left-panel/);
    assert.match(css, /\.bb-app-shell:not\(\.bb-app-shell--compact\)\.has-unified-left-panel \.bb-navigation-rail\s*\{[^}]*background:\s*var\(--bb-tome-surface-bg, var\(--bb-page-bg\)\);[^}]*border-top-right-radius:\s*0;[^}]*border-bottom-right-radius:\s*0;/);
    assert.match(css, /\.bb-app-shell:not\(\.bb-app-shell--compact\)\.has-unified-left-panel \.bb-tome--left\.bb-workspace-panel\s*\{[^}]*border-left:\s*1px solid var\(--md-sys-color-outline-variant\);[^}]*border-top-left-radius:\s*0;[^}]*border-bottom-left-radius:\s*0;/);
    assert.match(css, /\.bb-app-shell--expanded-dual\.has-unified-left-panel \.bb-tome--left\.bb-workspace-panel\s*\{\s*margin-left:\s*calc\(-1 \* var\(--bb-workspace-panel-gap\)\);/);
  });

  it('joins the medium overlay to the rail with desktop surfaces and no seam shadow', () => {
    const layout = readFileSync(new URL('../src/ui/layouts/WorkspaceLayout/WorkspaceLayout.jsx', import.meta.url), 'utf8');
    const css = readFileSync(new URL('../src/ui/layouts/WorkspaceLayout/WorkspaceLayout.css', import.meta.url), 'utf8');
    assert.match(css, /\.bb-app-shell--medium\.has-unified-left-panel \.bb-tome--left\.bb-workspace-panel\s*\{\s*left:\s*calc\(var\(--bb-workspace-nav-rail-width\) \+ var\(--bb-workspace-panel-gap\)\);\s*box-shadow:\s*none;/);
    assert.match(css, /\.bb-app-shell--medium \.bb-tome\.bb-workspace-panel\s*\{\s*background:\s*var\(--bb-tome-surface-bg, var\(--bb-page-bg\)\);/);
    assert.match(layout, /const showDrawerScrim = Boolean\(isModalDrawer && \(leftOpen \|\| rightOpen\)\)/);
    assert.match(layout, /onClick=\{onCloseDrawers\}/);
  });

  it('shares desktop tome color tokens with mobile pages without adaptive card recoloring', () => {
    const css = readFileSync(new URL('../src/ui/layouts/WorkspaceLayout/WorkspaceLayout.css', import.meta.url), 'utf8');
    const mobileCss = readFileSync(new URL('../src/app/AppShell/MobileCompactStage.css', import.meta.url), 'utf8');
    assert.match(css, /\.bb-tome__body,\s*\.bb-app-shell--compact \.bb-mobile-pane,\s*\.bb-app-shell--compact \.bb-mobile-scroll\s*\{[^}]*--bb-list-card-bg:\s*var\(--bb-tome-card-bg/);
    assert.equal((css.match(/--bb-list-card-bg:/g) || []).length, 1);
    assert.doesNotMatch(css, /\.bb-tl-leaf-item/);
    assert.match(mobileCss, /\.bb-mobile-pane\s*\{[^}]*background:\s*var\(--bb-tome-surface-bg, var\(--bb-page-bg\)\);/);
    assert.match(mobileCss, /\.bb-mobile-scroll-wrap\s*\{[^}]*background:\s*var\(--bb-tome-surface-bg, var\(--bb-page-bg\)\);/);
  });

  it('routes Advanced as a nested character screen in every layout', () => {
    const router = readFileSync(new URL('../src/app/AppShell/RightTomeContent.jsx', import.meta.url), 'utf8');
    const sheet = readFileSync(new URL('../src/features/characters/CharacterSheet/CharacterSheet.jsx', import.meta.url), 'utf8');
    const props = readFileSync(new URL('../src/app/AppShell/buildCharacterSheetSharedProps.js', import.meta.url), 'utf8');
    assert.doesNotMatch(router, /rightTab === 'advanced'|LazyAdvancedDefinitionsPanel/);
    assert.doesNotMatch(router, /sheetExpanded/);
    assert.match(sheet, /onOpenAdvanced=\{\(\) => setSheetScreen\('advanced'\)\}/);
    assert.match(sheet, /onBack=\{\(\) => setSheetScreen\('definitions'\)\}/);
    assert.match(sheet, /onToggleExpand=\{onToggleExpand\}/);
    assert.match(props, /activeScreen: activeSheetScreen/);
    assert.match(props, /onChangeScreen: setActiveSheetScreen/);
    assert.doesNotMatch(props, /setRightTab\('advanced'\)/);
  });
  it('shows Worlds in the left navigation without a Definitions / Advanced switcher', () => {
    const shell = readFileSync(new URL('../src/app/AppShell/AppShell.jsx', import.meta.url), 'utf8');
    const leftTabs = shell.slice(shell.indexOf('const LEFT_TABS'), shell.indexOf('const TOME_WIDTH_STORAGE_KEY'));
    assert.match(leftTabs, /id: 'worldinfo', label: 'Worlds'/);
    assert.doesNotMatch(shell, /RIGHT_TABS|rightTabs=|onChangeRightTab=/);
    const layout = readFileSync(new URL('../src/ui/layouts/WorkspaceLayout/WorkspaceLayout.jsx', import.meta.url), 'utf8');
    assert.match(layout, /rightTabs.length > 1 && \(\s*<BookmarkRibbons/);
  });
  it('groups Plugins and Settings below the primary destinations', () => {
    const shell = readFileSync(new URL('../src/app/AppShell/AppShell.jsx', import.meta.url), 'utf8');
    assert.match(shell, /items=\{LEFT_TABS\.filter\(\(item\) => item\.id !== 'extensions' && item\.id !== 'usersettings'\)\}/);
    assert.match(shell, /bottomItems=\{LEFT_TABS\.filter\(\(item\) => item\.id === 'extensions' \|\| item\.id === 'usersettings'\)\}/);
  });

  it('keeps Prompts on the left page instead of opening the removed workspace modal', () => {
    const shell = readFileSync(new URL('../src/app/AppShell/AppShell.jsx', import.meta.url), 'utf8');
    const handler = shell.slice(shell.indexOf('const handleSelectLeftPage'), shell.indexOf('const handleSelectRightPage'));
    assert.doesNotMatch(shell, /PromptsWorkspace|promptsOpen|setPromptsOpen/);
    assert.doesNotMatch(handler, /id === 'aiconfig'/);
    assert.match(handler, /setLeftTab\(id\)/);
    assert.match(shell, /\['assistant', 'usersettings', 'extensions', 'media'\]\.includes\(initialUi.leftTab\)/);
    assert.match(shell, /\n\s*resolvedEditingPrompt,/);
  });

  it('marks Settings active while its modal is open, otherwise only an open left destination', () => {
    const shell = readFileSync(new URL('../src/app/AppShell/AppShell.jsx', import.meta.url), 'utf8');
    const rail = readFileSync(new URL('../src/ui/organisms/NavigationRail/NavigationRail.jsx', import.meta.url), 'utf8');
    assert.match(shell, /activeId=\{settingsOpen \? 'usersettings' : leftOpen && leftTab !== 'assistant' \? leftTab : ''\}/);
    assert.match(shell, /brandActive=\{assistantMode\}/);
    assert.match(rail, /item\.id === activeId \? ' is-active' : ''/);
    assert.match(rail, /aria-current=\{item\.id === activeId \? 'page' : undefined\}/);
    assert.match(shell, /onSelect=\{handleSelectLeftPage\}/);
  });

  it('keeps compact utility destinations named and reachable with 48px targets', () => {
    const rail = readFileSync(new URL('../src/ui/organisms/NavigationRail/NavigationRail.jsx', import.meta.url), 'utf8');
    const css = readFileSync(new URL('../src/ui/organisms/NavigationRail/NavigationRail.css', import.meta.url), 'utf8');
    assert.match(rail, /aria-label=\{compact \? item\.label : undefined\}/);
    assert.match(rail, /content=\{compact \? item\.label : null\}/);
    assert.match(rail, /size=\{compact \? 20 : 24\}/);
    assert.match(rail, /\{!compact && <span className="bb-navigation-rail__label">/);
    assert.match(rail, /bottomItems\.map\(\(item\) => renderItem\(item, true\)\)/);
    assert.match(css, /\.bb-navigation-rail__item--compact\s*\{\s*min-height:\s*48px;/);
  });

  it('accepts all seven left destinations and the definitions destination on the right', () => {
    for (const leftTab of ['characters', 'chats', 'worldinfo', 'media', 'extensions', 'aiconfig', 'usersettings']) {
      assert.deepEqual(normalizeWorkspacePages({ leftTab, rightTab: 'selected' }), { leftTab, rightTab: 'selected' });
      assert.equal(sanitizeUiState({ leftTab }).leftTab, leftTab);
    }
    assert.equal(sanitizeUiState({ rightTab: 'advanced' }).rightTab, 'selected');
    assert.deepEqual(normalizeWorkspacePages({ leftTab: 'invalid', rightTab: 'invalid' }), {
      leftTab: 'chats', rightTab: 'selected',
    });
  });

  it('migrates previously selected Media, Plugins and Prompts pages to the left tome', () => {
    for (const rightTab of ['worldinfo', 'media', 'extensions', 'aiconfig']) {
      assert.deepEqual(normalizeWorkspacePages({ leftTab: 'chats', rightTab }), {
        leftTab: rightTab, rightTab: 'selected',
      });
    }
  });

  it('reserves rail space before calculating docked tome widths', () => {
    const viewportWidth = resolveWorkspaceWidth(1920);
    assert.equal(viewportWidth, 1816);
    assert.equal(resolveLayoutMode(resolveWorkspaceWidth(1680)), 'medium');
    assert.equal(resolveLayoutMode(resolveWorkspaceWidth(1800)), 'expanded-dual');
    const geometry = computeAdaptiveTomeGeometry({ layoutMode: 'expanded-dual', viewportWidth });
    assert.ok(geometry.effectiveLeftWidth * 2 + 360 + 36 + 32 + 128 <= viewportWidth);
  });

  it('keeps rail sizing consistent with the UI token', () => {
    const tokens = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8');
    assert.match(tokens, /--bb-workspace-nav-rail-width:\s*64px/);
    assert.match(tokens, /--bb-workspace-panel-gap:\s*8px/);
    assert.match(tokens, /--bb-workspace-frame-bg:\s*color-mix\(in srgb, var\(--md-sys-color-background\) 80%, #000000 20%\)/);
    assert.match(tokens, /--bb-workspace-frame-opacity:\s*1;/);
    assert.match(tokens, /--bb-workspace-panel-radius:\s*var\(--md-sys-shape-corner-md\)/);
    assert.equal(WORKSPACE_PANEL_GAP, 8);
  });

  it('uses the deep theme background for the frame before customization is applied', () => {
    const tokens = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8');
    const railCss = readFileSync(new URL('../src/ui/organisms/NavigationRail/NavigationRail.css', import.meta.url), 'utf8');
    const frameToken = tokens.match(/--bb-workspace-frame-bg:[^;]+;/)?.[0];
    assert.match(railCss, /background:\s*var\(--bb-workspace-window-bg, var\(--md-sys-color-surface-container-low\)\)/);
    assert.match(tokens, /--bb-workspace-window-bg:\s*var\(--md-sys-color-background\)/);
    assert.match(frameToken, /var\(--md-sys-color-background\)/);
    assert.doesNotMatch(frameToken, /surface-container-lowest/);
    assert.match(frameToken, /80%, #000000 20%/);
  });

  it('layers the translucent desktop frame above backdrop effects without affecting the compact shell', () => {
    const layout = readFileSync(new URL('../src/ui/layouts/WorkspaceLayout/WorkspaceLayout.jsx', import.meta.url), 'utf8');
    const css = readFileSync(new URL('../src/ui/layouts/WorkspaceLayout/WorkspaceLayout.css', import.meta.url), 'utf8');
    const compactReturn = layout.slice(layout.indexOf('if (isCompact)'), layout.indexOf('className={`bb-app-shell'));
    assert.doesNotMatch(compactReturn, /bb-workspace-frame/);
    assert.match(layout, /className="bb-workspace-frame" aria-hidden="true"/);
    assert.match(css, /\.bb-workspace-frame\s*\{[^}]*z-index:\s*1;[^}]*background-color:\s*var\(--bb-workspace-frame-bg\);[^}]*opacity:\s*var\(--bb-workspace-frame-opacity\)/);
    assert.match(css, /\.bb-app-shell:not\(\.bb-app-shell--compact\)::after\s*\{\s*z-index:\s*0;/);
  });

  it('fits three editor windows and their gutters beside the navigation rail', () => {
    for (const width of [1800, 1920, 2560]) {
      const availableWidth = resolveWorkspaceWidth(width);
      const geometry = computeAdaptiveTomeGeometry({
        layoutMode: 'expanded-dual', viewportWidth: availableWidth,
        leftWidth: 2400, rightWidth: 2400,
      });
      const centerWidth = availableWidth - geometry.effectiveLeftWidth - geometry.effectiveRightWidth;
      assert.ok(centerWidth >= 360 + 36);
      assert.equal(availableWidth + 64 + 5 * WORKSPACE_PANEL_GAP, width);
    }
  });

  it('keeps Worlds on the left and migrates previous right-side selections', () => {
    assert.deepEqual(normalizeWorkspacePages({ leftTab: 'worldinfo', rightTab: 'aiconfig' }), {
      leftTab: 'aiconfig', rightTab: 'selected',
    });
    assert.deepEqual(normalizeWorkspacePages({ leftTab: 'worldinfo', rightTab: 'selected' }), {
      leftTab: 'worldinfo', rightTab: 'selected',
    });
    assert.deepEqual(normalizeWorkspacePages({ leftTab: 'chats', rightTab: 'worldinfo' }), {
      leftTab: 'worldinfo', rightTab: 'selected',
    });
  });

  it('places resize handles entirely inside the 8px inter-panel gutter', () => {
    const css = readFileSync(new URL('../src/ui/molecules/TomeResizeCurtain/TomeResizeCurtain.css', import.meta.url), 'utf8');
    assert.match(css, /\.bb-tome-curtain--gutter\s*\{\s*width:\s*var\(--bb-workspace-panel-gap\)/);
    assert.match(css, /\.bb-tome-curtain--gutter\.bb-tome-curtain--right\s*\{\s*right:\s*calc\(-1 \* var\(--bb-workspace-panel-gap\)\)/);
    assert.match(css, /\.bb-tome-curtain--gutter\.bb-tome-curtain--left\s*\{\s*left:\s*calc\(-1 \* var\(--bb-workspace-panel-gap\)\)/);
  });
});