import React, { useState } from 'react';
import { WorkspaceHeaderContext } from './workspaceHeaderContext.js';
import { StageBackdrop } from '../../atoms/StageBackdrop/StageBackdrop.jsx';
import { AmbientStageLights } from '../../atoms/AmbientStageLights/AmbientStageLights.jsx';
import { AmbientSurfaceProvider } from '../../atoms/AmbientStageLights/AmbientSurfaceProvider.jsx';
import { AmbientSurfaceLight } from '../../atoms/AmbientStageLights/AmbientSurfaceLight.jsx';
import { OverlayScrollArea } from '../../atoms/OverlayScrollArea/OverlayScrollArea.jsx';
import { BookmarkRibbons } from '../../molecules/BookmarkRibbons/BookmarkRibbons.jsx';
import { TomeResizeCurtain } from '../../molecules/TomeResizeCurtain/TomeResizeCurtain.jsx';
import { WorkspacePanel } from '../../molecules/WorkspacePanel/WorkspacePanel.jsx';
import { getLinkedPaneResizeBounds, resolveLinkedPaneWidths } from './linkedPaneResizeMath.js';
import './WorkspaceLayout.css';

/**
 * Pure M3 Adaptive Workspace Layout (UI-Kit Layout Primitive).
 * Supports 3 canonical M3 Window Size Classes (`expanded-dual` 3-column desktop,
 * `medium` centered stage + M3 Modal Overlay Drawers with Scrim, and `compact` mobile shell)
 * with zero `@features/*` or `@core/*` imports.
 */
export function WorkspaceLayout(props) {
  return <AmbientSurfaceProvider><WorkspaceLayoutContent {...props} /></AmbientSurfaceProvider>;
}

function WorkspaceLayoutContent({
  layoutMode = 'expanded-dual',
  idleFade = false,
  allowResize = true,
  minTomeWidth = 380,
  maxTomeWidth = 760,
  maxLeftTomeWidth = maxTomeWidth,
  maxRightTomeWidth = maxTomeWidth,
  defaultTomeWidth = 550,
  linkedPaneWidths = true,
  onToggleLinkedPaneWidths,
  leftOpen = false,
  leftWidth = 550,
  onChangeLeftWidth,
  leftTabs = [],
  leftTab = '',
  onChangeLeftTab,
  leftScrollDisabled = false,
  leftContent = null,
  leftPanelFrameless = false,
  navigationRail = null,
  navigationRailWidth = 64,
  rightOpen = false,
  rightWidth = 550,
  onChangeRightWidth,
  rightTabs = [],
  rightTab = '',
  onChangeRightTab,
  rightScrollDisabled = false,
  rightContent = null,
  onCloseDrawers,
  mobileTopBar = null,
  mobileDrawer = null,
  overlays = null,
  children,
}) {
  const [headerActionsTarget, setHeaderActionsTarget] = useState(null);
  const isCompact = layoutMode === 'compact';
  const isModalDrawer = layoutMode === 'medium';
  const showIdleFade = Boolean(idleFade && !isModalDrawer && layoutMode === 'expanded-dual');
  const showResizeCurtain = Boolean(allowResize && !isCompact);
  const leftWidthOffset = navigationRail ? navigationRailWidth : 0;
  const linkedBounds = getLinkedPaneResizeBounds({
    minWidth: minTomeWidth,
    maxLeftWidth: maxLeftTomeWidth,
    maxRightWidth: maxRightTomeWidth,
    leftWidthOffset,
  });
  const canLinkWidths = Boolean(onChangeLeftWidth && onChangeRightWidth && onToggleLinkedPaneWidths);
  const resizeLinked = linkedPaneWidths && canLinkWidths;
  const applyLinkedWidth = (totalWidth) => {
    const next = resolveLinkedPaneWidths(totalWidth, linkedBounds, leftWidthOffset);
    onChangeLeftWidth(next.leftWidth);
    onChangeRightWidth(next.rightWidth);
  };
  const showDrawerScrim = Boolean(isModalDrawer && (leftOpen || rightOpen));

  if (isCompact) {
    return (
      <div
        className={[
          'bb-app-shell',
          'bb-app-shell--compact',
          mobileTopBar ? 'has-mobile-topbar' : 'no-mobile-topbar',
        ]
          .filter(Boolean)
          .join(' ')}
        data-shell-mode="compact"
      >
        <StageBackdrop className="bb-app-shell__backdrop" />
        <AmbientStageLights transparentBg className="bb-app-shell__ambient" />
        <div className="bb-compact-main">
          {mobileTopBar}
          <main className="bb-compact-stage">{children}</main>
        </div>

        {mobileDrawer}
        {overlays}
      </div>
    );
  }

  return (
    <div
      className={`bb-app-shell bb-app-shell--${layoutMode}${navigationRail ? ' has-navigation-rail' : ''}${navigationRail && leftOpen ? ' has-unified-left-panel' : ''}`}
      data-shell-mode={layoutMode}
      style={{
        '--bb-docked-left-inset': !isModalDrawer && leftOpen ? `calc(${leftWidth}px + var(--bb-workspace-panel-gap))` : '0px',
        '--bb-docked-right-inset': !isModalDrawer && rightOpen ? `calc(${rightWidth}px + var(--bb-workspace-panel-gap))` : '0px',
      }}
    >
      <StageBackdrop className="bb-app-shell__backdrop" />
      <AmbientStageLights transparentBg className="bb-app-shell__ambient" />

      <div className="bb-workspace-frame" aria-hidden="true" />
      <div className="bb-workspace-atmosphere"><AmbientSurfaceLight /></div>

      {navigationRail && <div className="bb-workspace-navigation">{navigationRail}</div>}

      {showDrawerScrim && (
        <div
          className="bb-tome-scrim"
          aria-hidden="true"
          onClick={onCloseDrawers}
        />
      )}

      {leftOpen && (
        <WorkspacePanel
          as="aside"
          id="left-nav-panel"
          ambient={!leftPanelFrameless}
          aria-label="Left workspace navigation tome"
          className={[
            'bb-tome',
            'bb-tome--left',
            leftPanelFrameless ? 'bb-tome--frameless' : '',
            isModalDrawer ? 'bb-tome--modal-drawer' : '',
            showIdleFade ? 'bb-tome--idle-fade' : '',
          ]
            .filter(Boolean)
            .join(' ')}
          style={{ width: leftWidth }}
        >
          {!navigationRail && (
            <BookmarkRibbons
              tabs={leftTabs}
              activeId={leftTab}
              onChange={onChangeLeftTab}
            />
          )}

          <OverlayScrollArea
            className="bb-tome__body-wrap"
            viewportClassName="bb-tome__body"
            disabled={leftScrollDisabled}
          >
            {leftContent}
          </OverlayScrollArea>

          {showResizeCurtain && (
            <TomeResizeCurtain
              side="left"
              placement="gutter"
              width={leftWidth + leftWidthOffset}
              minWidth={resizeLinked ? linkedBounds.minWidth : minTomeWidth + leftWidthOffset}
              maxWidth={resizeLinked ? linkedBounds.maxWidth : maxLeftTomeWidth + leftWidthOffset}
              defaultWidth={defaultTomeWidth + leftWidthOffset}
              onChangeWidth={resizeLinked ? applyLinkedWidth : onChangeLeftWidth ? (width) => onChangeLeftWidth(width - leftWidthOffset) : undefined}
              linked={resizeLinked}
              onToggleLinked={canLinkWidths ? onToggleLinkedPaneWidths : undefined}
            />
          )}
        </WorkspacePanel>
      )}

      <div className="bb-chat-window-surface" aria-hidden="true"><AmbientSurfaceLight /></div>
      <div className="bb-workspace-header-actions" ref={setHeaderActionsTarget} />
      <WorkspacePanel as="main" ambient={false} className="bb-center-column">
        <WorkspaceHeaderContext.Provider value={headerActionsTarget}>
          {children}
        </WorkspaceHeaderContext.Provider>
      </WorkspacePanel>

      {rightOpen && (
        <WorkspacePanel
          as="aside"
          id="right-nav-panel"
          aria-label="Character Definitions & Advanced Settings"
          className={[
            'bb-tome',
            'bb-tome--right',
            isModalDrawer ? 'bb-tome--modal-drawer' : '',
            showIdleFade ? 'bb-tome--idle-fade' : '',
          ]
            .filter(Boolean)
            .join(' ')}
          style={{ width: rightWidth }}
        >
          {showResizeCurtain && (
            <TomeResizeCurtain
              side="right"
              placement="gutter"
              width={rightWidth}
              minWidth={resizeLinked ? linkedBounds.minWidth : minTomeWidth}
              maxWidth={resizeLinked ? linkedBounds.maxWidth : maxRightTomeWidth}
              defaultWidth={resizeLinked ? defaultTomeWidth + leftWidthOffset : defaultTomeWidth}
              onChangeWidth={resizeLinked ? applyLinkedWidth : onChangeRightWidth}
              linked={resizeLinked}
              onToggleLinked={canLinkWidths ? onToggleLinkedPaneWidths : undefined}
            />
          )}

          {rightTabs.length > 1 && (
            <BookmarkRibbons
              tabs={rightTabs}
              activeId={rightTab}
              onChange={onChangeRightTab}
            />
          )}

          <OverlayScrollArea
            className="bb-tome__body-wrap"
            viewportClassName="bb-tome__body"
            disabled={rightScrollDisabled}
          >
            {rightContent}
          </OverlayScrollArea>
        </WorkspacePanel>
      )}

      {overlays}
    </div>
  );
}

