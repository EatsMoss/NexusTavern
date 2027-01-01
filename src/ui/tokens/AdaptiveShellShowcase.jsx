import React, { useState } from 'react';
import { useViewport } from '@core/hooks/useViewport.js';
import { resolveSurfaceBackdropFilter } from '@core/customization/customizationDom.js';
import {
  Badge,
  Button,
  FolderCard,
  KebabMenu,
  PopoverSheet,
  TagPicker,
  ToggleGroup,
  Slider,
  SettingsExpander,
  SettingsSubRow,
  Switch,
  BottomSheet,
  NavigationDrawer,
  NavigationRail,
  WorkspacePanel,
  AmbientSurfaceProvider,
  AmbientStageLights,
  TomeResizeCurtain,
  MobileTopAppBar,
} from '@ui/index.js';

const DEMO_DRAWER_SECTIONS = [
  {
    id: 'workspace',
    label: 'Workspace',
    items: [
      { id: 'chat', label: 'Active Chat', icon: 'comments', dot: true, dotTone: 'live' },
      { id: 'characters', label: 'Characters', icon: 'addressCard', badge: 24 },
      { id: 'chats', label: 'Chats & Branches', icon: 'timeline', badge: 5 },
      { id: 'card', label: 'Character Card', icon: 'bookOpen', dot: true, dotTone: 'warning' },
      { id: 'prompts', label: 'Prompts & Presets', icon: 'sliders' },
    ],
  },
  {
    id: 'tools',
    label: 'World & Plugins',
    items: [
      { id: 'worldinfo', label: 'Journal & Lorebooks', icon: 'bookAtlas' },
      { id: 'plugins', label: 'Plugins & Regex', icon: 'puzzle', badge: 3 },
      { id: 'settings', label: 'Settings & Themes', icon: 'settings' },
    ],
  },
];

const DEMO_BRANCHES = [
  { id: 'b1', name: 'Root Chat — Lantern Parapet', meta: '42 messages · 2m ago' },
  { id: 'b2', name: 'Branch #2 — The Archive Cipher', meta: '19 messages · Yesterday' },
  { id: 'b3', name: 'Branch #3 — Astral Negotiation', meta: '8 messages · Nov 14' },
];

export function AdaptiveShellShowcase() {
  const vp = useViewport();
  const [navTab, setNavTab] = useState('chat');
  const [railTab, setRailTab] = useState('characters');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [activeBranchId, setActiveBranchId] = useState('b1');
  const [viewLayout, setViewLayout] = useState('portrait');
  const [cardSize, setCardSize] = useState(144);
  const [splitPinned, setSplitPinned] = useState(false);
  const [frameOpacity, setFrameOpacity] = useState(100);
  const [windowOpacity, setWindowOpacity] = useState(67);
  const [separateChatOpacity, setSeparateChatOpacity] = useState(false);
  const [chatOpacity, setChatOpacity] = useState(67);
  const [windowBlur, setWindowBlur] = useState(0);
  const [splitHeight, setSplitHeight] = useState(160);
  const [demoPanelWidth, setDemoPanelWidth] = useState(240);
  const [demoOtherPanelWidth, setDemoOtherPanelWidth] = useState(240);
  const [demoLinkedWidths, setDemoLinkedWidths] = useState(true);
  const [demoTagState, setDemoTagState] = useState({ t1: 'and', t3: 'not' });

  const activeBranch = DEMO_BRANCHES.find((b) => b.id === activeBranchId) || DEMO_BRANCHES[0];

  return (
    <FolderCard
      title="Step A1 — Adaptive Viewport, M3 NavigationDrawer, BottomSheet & MobileTopAppBar"
      subtitle="Live Window Size Classes, visualViewport keyboard sensor, slide-out NavigationDrawer, drag-to-dismiss BottomSheet & adaptive KebabMenu/PopoverSheet"
      icon="window"
      defaultOpen
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <Slider
          variant="row"
          label="Workspace Frame Opacity"
          description="Theme-colored frame only; independent of window fills"
          min={0}
          max={100}
          defaultValue={100}
          unit="%"
          value={frameOpacity}
          onChange={setFrameOpacity}
        />
        <Slider
          variant="row"
          label="Workspace Window Opacity"
          description="Window fills only; text and controls remain opaque"
          min={0}
          max={100}
          defaultValue={67}
          unit="%"
          value={windowOpacity}
          onChange={setWindowOpacity}
        />
        <SettingsExpander
          title="Separate Chat Window Opacity"
          description="Chat can inherit the window fill or use a separate value"
          checked={separateChatOpacity}
          onToggle={setSeparateChatOpacity}
        >
          <SettingsSubRow>
            <Slider variant="row" label="Chat Window Opacity" value={chatOpacity} min={0} max={100} defaultValue={67} unit="%" onChange={setChatOpacity} />
          </SettingsSubRow>
        </SettingsExpander>
        <Slider variant="row" label="Workspace Window Backdrop Blur" value={windowBlur} min={0} max={32} defaultValue={0} unit="px" onChange={setWindowBlur} />
        <AmbientSurfaceProvider>
          <div style={{ position: 'relative', display: 'flex', gap: 8, minHeight: 160, isolation: 'isolate' }}>
            <AmbientStageLights enabled transparentBg intensity={0.8} style={{ opacity: 0 }} />
            {['Ambient over opaque fill', 'Content above shared lights'].map((label) => (
              <WorkspacePanel key={label} style={{ flex: 1, padding: 16, '--bb-workspace-panel-bg': 'var(--md-sys-color-background)' }}>
                <p>{label}</p>
                <Button onClick={() => setSheetOpen(true)}>Open unaffected sheet</Button>
              </WorkspacePanel>
            ))}
          </div>
        </AmbientSurfaceProvider>
        <div style={{ '--bb-workspace-window-bg': `color-mix(in srgb, var(--md-sys-color-background) ${windowOpacity}%, transparent)`, position: 'relative', display: 'flex', gap: 'var(--bb-workspace-panel-gap)', padding: 'var(--bb-workspace-panel-gap)', background: 'var(--md-sys-color-primary-container)', isolation: 'isolate' }}>
          <div aria-hidden="true" style={{ position: 'absolute', inset: 0, background: 'var(--bb-workspace-frame-bg)', opacity: frameOpacity / 100, pointerEvents: 'none', zIndex: -1 }} />
          {['Left Tome', 'Chat Workspace', 'Right Tome'].map((label) => (
            <WorkspacePanel key={label} style={{
              flex: 1, padding: 16, minHeight: 120,
              '--bb-workspace-panel-bg': `color-mix(in srgb, var(--md-sys-color-background) ${label === 'Chat Workspace' && separateChatOpacity ? chatOpacity : windowOpacity}%, transparent)`,
              backdropFilter: resolveSurfaceBackdropFilter({
                blurPx: windowBlur,
                opacityPct: label === 'Chat Workspace' && separateChatOpacity ? chatOpacity : windowOpacity,
              }).cssFilter,
            }}>
              {label}
            </WorkspacePanel>
          ))}
        </div>
        <div style={{ position: 'relative', isolation: 'isolate', display: 'flex', flexDirection: 'column', height: 360 }}>
          <div aria-hidden="true" style={{ position: 'absolute', inset: 0, background: 'var(--bb-workspace-frame-bg)', opacity: frameOpacity / 100, zIndex: -1 }} />
          <WorkspacePanel style={{ flex: '0 0 auto', height: splitHeight, padding: 16 }}>Pinned window</WorkspacePanel>
          <TomeResizeCurtain
            orientation="horizontal"
            placement="gutter"
            label="Pinned window"
            width={splitHeight}
            minWidth={80}
            maxWidth={272}
            defaultWidth={160}
            onChangeWidth={setSplitHeight}
          />
          <WorkspacePanel style={{ flex: 1, padding: 16 }}>All window · Drag, click to enter height, double-click to reset</WorkspacePanel>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
          <WorkspacePanel style={{ position: 'relative', width: demoPanelWidth, height: 120, padding: 16 }}>
            Click the right gutter · Link panel widths
            <TomeResizeCurtain
              side="left"
              placement="gutter"
              width={demoPanelWidth}
              minWidth={160}
              maxWidth={320}
              defaultWidth={240}
              linked={demoLinkedWidths}
              onToggleLinked={setDemoLinkedWidths}
              onChangeWidth={(width) => {
                setDemoPanelWidth(width);
                if (demoLinkedWidths) setDemoOtherPanelWidth(width);
              }}
            />
          </WorkspacePanel>
          <WorkspacePanel style={{ width: demoOtherPanelWidth, height: 120, padding: 16 }}>
            Linked preview · {demoOtherPanelWidth}px
          </WorkspacePanel>
        </div>
        <div style={{ display: 'flex', height: 480 }}>
          <NavigationRail
            activeId={railTab}
            onSelect={setRailTab}
            bottomItems={[
              { id: 'extensions', label: 'Plugins', icon: 'puzzle' },
              { id: 'usersettings', label: 'Settings', icon: 'settings' },
            ]}
            items={[
              { id: 'characters', label: 'Chars', icon: 'addressCard' },
              { id: 'chats', label: 'Chats', icon: 'comments' },
              { id: 'media', label: 'Media', icon: 'images' },
              { id: 'aiconfig', label: 'Prompts', icon: 'sliders' },
            ]}
          />
          <div style={{ padding: 16 }}>M3 Navigation Rail · Active page: {railTab}</div>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
          <Badge variant="tonal" mono>{`mode: ${vp.layoutMode}`}</Badge>
          <Badge variant="neutral" mono>{`${vp.width}×${vp.height}`}</Badge>
          <Badge variant="neutral" mono>{`visualH: ${vp.visualHeight}`}</Badge>
          <Badge variant={vp.isMobile ? 'tonal' : 'outlined'} mono>{`mobile: ${vp.isMobile}`}</Badge>
          <Badge variant={vp.isTablet ? 'tonal' : 'outlined'} mono>{`tablet: ${vp.isTablet}`}</Badge>
          <Badge variant={vp.isShortViewport ? 'tonal' : 'outlined'} mono>{`shortH: ${vp.isShortViewport}`}</Badge>
          <Badge variant={vp.isKeyboardOpen ? 'tonal' : 'outlined'} mono>{`kbd: ${vp.isKeyboardOpen}`}</Badge>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <Button variant="b1" size="sm" emphasis="filled" icon="bars" onClick={() => setDrawerOpen(true)}>
            Open M3 NavigationDrawer
          </Button>
          <Button variant="b2" size="sm" icon="window" onClick={() => setSheetOpen(true)}>
            Open BottomSheet
          </Button>

          <PopoverSheet icon="sliders" size="sm" label="View & Sort" title="View & Sort" activeIndicator={splitPinned}>
            <div className="bb-popover-sheet__section">
              <div className="bb-popover-sheet__label"><span>Layout</span></div>
              <ToggleGroup
                size="sm"
                value={viewLayout}
                onChange={setViewLayout}
                options={[
                  { value: 'portrait', icon: 'aspectPortrait', label: '2:3' },
                  { value: 'square', icon: 'aspectSquare', label: '1:1' },
                  { value: 'list', icon: 'bars', label: 'List' },
                ]}
              />
            </div>
            <div className="bb-popover-sheet__section">
              <div className="bb-popover-sheet__label"><span>Card Size</span><span>{cardSize}px</span></div>
              <Slider min={96} max={220} step={4} value={cardSize} onChange={setCardSize} />
            </div>
            <div className="bb-popover-sheet__section">
              <Switch size="sm" checked={splitPinned} onChange={setSplitPinned} label="Split Pinned / All" />
            </div>
          </PopoverSheet>

          <TagPicker
            compact
            tags={[
              { id: 't1', name: 'Fantasy', count: 42 },
              { id: 't2', name: 'Sci-Fi', count: 18 },
              { id: 't3', name: 'Spoiler', count: 7 },
            ]}
            chipState={demoTagState}
            onSelectMode={(id, mode) =>
              setDemoTagState((prev) => {
                const next = { ...prev };
                if (!mode) delete next[id];
                else next[id] = mode;
                return next;
              })
            }
            onClearAll={() => setDemoTagState({})}
          />

          <KebabMenu
            title="Character Actions"
            items={[
              { id: 'new', label: 'Start New Chat', icon: 'chatPlus', onClick: () => {} },
              { id: 'split', label: 'Split Pinned / All', icon: 'starFilled', active: splitPinned, onClick: () => setSplitPinned((v) => !v) },
              { divider: true },
              { id: 'export', label: 'Export PNG', icon: 'fileExport', onClick: () => {} },
              { divider: true },
              { id: 'delete', label: 'Delete Character', icon: 'trash', danger: true, onClick: () => {} },
            ]}
          />
        </div>

        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            width: '100%',
            maxWidth: 412,
            borderRadius: 'var(--md-sys-shape-corner-md, 16px)',
            border: '1px solid var(--bb-page-border-mid)',
            background: 'var(--md-sys-color-background)',
            overflow: 'hidden',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', flex: '1 1 auto', minWidth: 0 }}>
            <MobileTopAppBar
              leading={
                <Button
                  variant="b2"
                  size="sm"
                  icon="bars"
                  title="Open NavigationDrawer"
                  aria-label="Open NavigationDrawer"
                  onClick={() => setDrawerOpen(true)}
                />
              }
              avatarInitials="EV"
              title="Elowen Vane"
              subtitle={activeBranch.name}
              titleExpanded={sheetOpen}
              onTitleClick={() => setSheetOpen(true)}
              actions={
                <>
                  <Button variant="b2" size="sm" icon="timeline" title="Timelines" />
                  <Button variant="b2" size="sm" icon="chatPlus" title="New Chat" />
                </>
              }
            />
            <div style={{ padding: '14px 16px', flex: '1 1 auto', fontSize: 12, color: 'var(--bb-ink-muted)' }}>
              Active tab: <strong style={{ color: 'var(--bb-ink-heading)' }}>{navTab}</strong> — tap{' '}
              <code>☰</code> to open M3 NavigationDrawer, tap header to open branch BottomSheet, or
              resize window (&le; 767px) to test KebabMenu &amp; PopoverSheet sheet mode.
            </div>
          </div>
        </div>
      </div>

      <NavigationDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        activeId={navTab}
        onSelect={setNavTab}
        profile={{
          name: 'Alistair Sterling',
          subtitle: 'Active Persona · Tap to manage',
          avatarInitials: 'AS',
          secondaryLabel: 'OpenRouter · claude-sonnet-4',
          secondaryDotTone: 'ok',
        }}
        sections={DEMO_DRAWER_SECTIONS}
      />

      <BottomSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="Chats & Branches"
        subtitle="Drag handle downward or tap scrim to dismiss"
        icon="comments"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {DEMO_BRANCHES.map((branch) => {
            const selected = branch.id === activeBranchId;
            return (
              <button
                key={branch.id}
                type="button"
                onClick={() => {
                  setActiveBranchId(branch.id);
                  setSheetOpen(false);
                }}
                style={{
                  appearance: 'none',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 3,
                  padding: '10px 14px',
                  minHeight: 50,
                  borderRadius: 'var(--bb-control-radius, 8px)',
                  border: `1px solid ${selected ? 'var(--bb-accent-border)' : 'var(--bb-page-border)'}`,
                  background: selected ? 'var(--bb-sheet-item-selected)' : 'var(--bb-sheet-well-bg)',
                  color: 'var(--bb-ink-heading)',
                  textAlign: 'left',
                  cursor: 'pointer',
                }}
              >
                <span style={{ fontWeight: 600, fontSize: 14 }}>{branch.name}</span>
                <span style={{ fontSize: 12, color: 'var(--bb-ink-muted)' }}>{branch.meta}</span>
              </button>
            );
          })}
        </div>
      </BottomSheet>
    </FolderCard>
  );
}
