import React, { useState, useRef, useEffect } from 'react';
import { nextWebSearchMode } from '@core/tools/webMode.js';
import { MacroAutocompleteShowcase } from './MacroAutocompleteShowcase.jsx';
import { VirtualTreeShowcase } from './VirtualTreeShowcase.jsx';
import {
  DEFAULT_BACKDROP_GRADIENT,
  buildBackdropGradientCss,
} from '@core/customization/stageBackdropMath.js';
import {
  Badge,
  Divider,
  LibraryViewToolbar,
  SortDisplayToolbar,
  Icon,
  RuleBindingIndicators,
  TokenCountChip,
  CharacterCountChip,
  Button,
  SegmentedGroup,
  Input,
  SearchInput,
  Textarea,
  Switch,
  Checkbox,
  Slider,
  BookmarkRibbons,
  FolderCard,
  OverlayScrollArea,
  TagChip,
  ToggleGroup,
  Dropdown,
  IconToggleButton,
  PrivacyModeButton,
  IconToggleGroup,
  FilterChipStrip,
  ChipScrollStrip,
  TagPicker,
  CharacterCardTile,
  FolderTile,
  EmptyState,
  UnsavedChangesBar,
  CharacterCardRow,
  InlineEditableTitle,
  IntroCard,
  SortableStack,
  ConnectionModelPicker,
  PersonaChip,
  AvatarStack,
  CharacterLinkActionButton,
  CharacterBindingBar,
  Tooltip,
  HelpTooltip,
  ModelIcon,
  ToastStack,
  useToastQueue,
  BrandLogo,
  CornerResizeHandle,
  ProgressIndicator,
  TypingDots,
  Skeleton,
  SkeletonMessage,
  SkeletonListRow,
  SkeletonTimelineGroup,
  SplashScreen,
  AmbientStageLights,
  AMBIENT_RESOLUTION_OPTIONS,
  StageBackdrop,
  RegexPatternInput,
  KeywordChipInput,
  LoreEntryRow,
  LoreRetrievalPreview,
  LorebookRow,
  CollapsibleTreeGroup,
  YamlCodeField,
  EmojiPicker,
  AttachmentTray,
  createAttachmentDraft,
  FloatingPalette,
  FloatingPaletteButton,
  FloatingPaletteDivider,
  FloatingPaletteReadout,
  MessageRecapBox,
  ColorField,
  PaletteStrip,
  GradientStopsEditor,
  TextColorCard,
  PatternTileCard,
  BackgroundTileCard,
  ThemePresetCard,
  PanelScreenHeader,
  ModuleNavCard,
  SettingsGroup,
  SettingsCard,
  SettingsExpander,
  SettingsSubRow,
  PopoverSheet,
  ViewTransitionStage,
  FloatingPortraitCard,
} from '@ui/index.js';

const LEFT_TOME_TABS = [
  { id: 'characters', label: 'Characters', icon: 'addressCard' },
  { id: 'chats', label: 'Chats', icon: 'comments' },
  { id: 'worldinfo', label: 'Journal', icon: 'bookAtlas' },
  { id: 'usersettings', label: 'Settings', icon: 'settings' },
];

const RIGHT_TOME_TABS = [
  { id: 'selected', label: 'Selected', icon: 'bookOpen' },
  { id: 'aiconfig', label: 'Prompts', icon: 'sliders' },
  { id: 'media', label: 'Media', icon: 'images' },
  { id: 'extensions', label: 'Plugins', icon: 'puzzle' },
];

const PANEL_SUB_TABS = [
  { id: 'prompts', label: 'Prompts' },
  { id: 'samplers', label: 'Samplers' },
];

export function AtomsMoleculesShowcase() {
  const [demoLibrarySize, setDemoLibrarySize] = useState('medium');
  const [demoLibrarySplit, setDemoLibrarySplit] = useState(true);
  const [demoLibraryMultiSelect, setDemoLibraryMultiSelect] = useState(false);
  const [demoLibraryLayout, setDemoLibraryLayout] = useState('grid');
  const [demoSortCriterion, setDemoSortCriterion] = useState('messages');
  const demoLibrarySortOptions = [
    {
      id: 'messages', label: 'Recent',
      icon: demoSortCriterion === 'messages-asc' ? 'arrowUp' : 'arrowDown',
      active: demoSortCriterion === 'messages' || demoSortCriterion === 'messages-asc',
      onClick: () => setDemoSortCriterion((prev) => prev === 'messages' ? 'messages-asc' : 'messages'),
    },
    {
      id: 'added', label: 'Addition',
      icon: demoSortCriterion === 'added-asc' ? 'arrowUp' : 'arrowDown',
      active: demoSortCriterion === 'added' || demoSortCriterion === 'added-asc',
      onClick: () => setDemoSortCriterion((prev) => prev === 'added' ? 'added-asc' : 'added'),
    },
    {
      id: 'alphabetical', label: demoSortCriterion === 'za' ? 'Z–A' : 'A–Z',
      active: demoSortCriterion === 'az' || demoSortCriterion === 'za',
      onClick: () => setDemoSortCriterion((prev) => prev === 'az' ? 'za' : 'az'),
    },
  ];
  const [demoPrivacyMode, setDemoPrivacyMode] = useState('off');
  const [leftTab, setLeftTab] = useState('chats');
  const [rightTab, setRightTab] = useState('selected');
  const [panelSubTab, setPanelSubTab] = useState('prompts');
  const [demoDrillScreen, setDemoDrillScreen] = useState(null);
  const [viewMode, setViewMode] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [charName, setCharName] = useState('Elowen Vane');
  const [scenarioPrompt, setScenarioPrompt] = useState(
    'An ancient observatory suspended above a sea of resonant clouds.',
  );
  const [streamingEnabled, setStreamingEnabled] = useState(true);
  const [promptCacheEnabled, setPromptCacheEnabled] = useState(true);
  const [demoPresetQuickFlags, setDemoPresetQuickFlags] = useState({
    webSearch: 'off',
    reasoning: true,
    inlineMedia: true,
    streaming: true,
  });
  const [temperature, setTemperature] = useState(1.05);
  const [minP, setMinP] = useState(0.08);
  const [contextTokens, setContextTokens] = useState(16384);
  const [favPinned, setFavPinned] = useState(true);
  const [demoCornerBox, setDemoCornerBox] = useState({ width: 224, height: 112 });
  const [demoFloatingPortraitOpen, setDemoFloatingPortraitOpen] = useState(false);
  const [demoLoreKeywords, setDemoLoreKeywords] = useState([
    'observatory',
    'astral compass',
    '/\\bspire\\s+\\d{1,2}\\b/i',
  ]);
  const [demoEditingLoreId, setDemoEditingLoreId] = useState('le-1');
  const [demoLoreEntries, setDemoLoreEntries] = useState([
    {
      id: 'le-1',
      title: 'The Resonant Spire',
      strategy: 'keyword',
      enabled: true,
      keys: ['observatory', 'spire', '/\\bward(s)?\\b/i', 'brass astrolabe'],
      secondaryCount: 1,
      secondaryLogicLabel: 'AND',
      placementLabel: 'Before Char',
      tokens: 142,
      matchInfo: { matchedKey: 'observatory', recursionStep: 0 },
    },
    {
      id: 'le-2',
      title: 'World Laws & Calendar',
      strategy: 'constant',
      enabled: true,
      keys: [],
      placementLabel: '@D4 · sys',
      tokens: 96,
      advancedBadge: 'Sticky 3',
      matchInfo: null,
    },
    {
      id: 'le-3',
      title: '',
      strategy: 'keyword',
      enabled: false,
      keys: ['crimson seal', 'vault'],
      placementLabel: 'After Char',
      tokens: 68,
      matchInfo: null,
    },
  ]);
  const [demoSelectedBgTile, setDemoSelectedBgTile] = useState('tavern');
  const [demoDisclosureVariant, setDemoDisclosureVariant] = useState('reading');
  const [demoDisclosureWidth, setDemoDisclosureWidth] = useState('fit-content');
  const [demoBgGradient, setDemoBgGradient] = useState(() => ({
    ...DEFAULT_BACKDROP_GRADIENT,
    enabled: true,
  }));
  const scrollDemoRef = useRef(null);

  // Step 4.2.2 — character gallery kit demo state
  const [chipStates, setChipStates] = useState({
    yaoi: 'or',
    hide: 'not',
    fantasy: 'and',
  });
  const [activeTagIds, setActiveTagIds] = useState(['t1']);
  const [galleryCols, setGalleryCols] = useState('4');
  const [demoCardSize, setDemoCardSize] = useState(120);
  const [galleryAspect, setGalleryAspect] = useState('portrait');
  const [entityFilter, setEntityFilter] = useState('characters');
  const [gallerySort, setGallerySort] = useState('messages');
  const [multiSelectActive, setMultiSelectActive] = useState(true);
  const [tileChecked, setTileChecked] = useState(true);
  const [demoRegexPattern, setDemoRegexPattern] = useState('/<status>([\\s\\S]*?)<\\/status>/gi');
  const [demoRecapText, setDemoRecapText] = useState(
    'Elowen met the archivist in the rain-streaked observatory, lowered her lantern, and asked: "Did you bring the cipher_key or only excuses?"',
  );
  const [demoThinkText, setDemoThinkText] = useState('Consider the scene and keep the character voice consistent.');
  const [demoYamlInclude, setDemoYamlInclude] = useState(
    'top_k: 40\nprovider:\n  allow_fallbacks: false',
  );
  const [demoPrimaryColor, setDemoPrimaryColor] = useState('#6D6D83');
  const [demoQuoteColor, setDemoQuoteColor] = useState('#DCE2FF');
  const [demoQuoteAuto, setDemoQuoteAuto] = useState(true);
  const [demoCodeBgColor, setDemoCodeBgColor] = useState('#2B3354');
  const [demoCodeBgAlpha, setDemoCodeBgAlpha] = useState(0.65);
  const [demoActivePresetId, setDemoActivePresetId] = useState('indigo-slate');
  const [demoStripOverrides, setDemoStripOverrides] = useState({});
  const [demoPatternId, setDemoPatternId] = useState('astral-stars');
  const [multiSelectedIds, setMultiSelectedIds] = useState(['demo-2']);
  const [pickedTileId, setPickedTileId] = useState('demo-1');
  const [demoModelSel, setDemoModelSel] = useState({
    providerId: 'openrouter',
    modelId: 'anthropic/claude-3.7-sonnet',
  });
  const [selectedDemoIntroIdx, setSelectedDemoIntroIdx] = useState(0);
  const [demoProgress, setDemoProgress] = useState(64);
  const [splashOverlayPreview, setSplashOverlayPreview] = useState(false);
  const [sandboxEmoji, setSandboxEmoji] = useState('✨');
  const [sandboxEmojiPopoverOpen, setSandboxEmojiPopoverOpen] = useState(false);
  const sandboxEmojiBtnRef = useRef(null);
  const sandboxFileInputRef = useRef(null);
  const INITIAL_DEMO_ATTACHMENTS = [
    {
      id: 'demo-att-img',
      name: 'Observatory_Concept_Art.svg',
      size: 48200,
      ext: 'svg',
      kind: 'image',
      url: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="640" height="380"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="%23232946"/><stop offset="100%" stop-color="%23533a71"/></linearGradient></defs><rect width="100%" height="100%" fill="url(%23g)"/><circle cx="490" cy="96" r="46" fill="%23eebbc3" opacity="0.85"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="%23fffffe" font-family="Georgia" font-size="26">Observatory Above the Clouds</text></svg>',
      previewUrl:
        'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="640" height="380"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="%23232946"/><stop offset="100%" stop-color="%23533a71"/></linearGradient></defs><rect width="100%" height="100%" fill="url(%23g)"/><circle cx="490" cy="96" r="46" fill="%23eebbc3" opacity="0.85"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="%23fffffe" font-family="Georgia" font-size="26">Observatory Above the Clouds</text></svg>',
    },
    {
      id: 'demo-att-md',
      name: 'lore_notes_chapter_1.md',
      size: 2840,
      ext: 'md',
      kind: 'text',
      url: '',
      textContent:
        '# Chapter I — The Resonant Spire\n\n- Altitude: 4,200 meters above the cloud sea\n- Keeper: Elowen Vane\n- Active wards: Astral Compass, Brass Astrolabe\n',
    },
  ];
  const [sandboxAttachments, setSandboxAttachments] = useState(INITIAL_DEMO_ATTACHMENTS);
  const demoBindCharacters = [
    {
      avatar: 'elowen.png',
      name: 'Elowen Vane',
      initials: 'EV',
      avatarUrl:
        'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="80" height="120"><rect width="80" height="120" fill="%2336426e"/><circle cx="40" cy="38" r="16" fill="%23e5e9ff"/><path d="M16 98c4-22 14-34 24-34s20 12 24 34" fill="%23e5e9ff"/></svg>',
    },
    {
      avatar: 'seraphina.png',
      name: 'Seraphina',
      initials: 'SR',
      avatarUrl:
        'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="80" height="120"><rect width="80" height="120" fill="%236a3c58"/><circle cx="40" cy="38" r="16" fill="%23ffe4f2"/><path d="M16 98c4-22 14-34 24-34s20 12 24 34" fill="%23ffe4f2"/></svg>',
    },
    {
      avatar: 'alden.png',
      name: 'Alden Thorne',
      initials: 'AT',
      avatarUrl:
        'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="80" height="120"><rect width="80" height="120" fill="%237a5240"/><circle cx="40" cy="38" r="16" fill="%23ffe7d6"/><path d="M16 98c4-22 14-34 24-34s20 12 24 34" fill="%23ffe7d6"/></svg>',
    },
  ];
  const [demoBoundAvatars, setDemoBoundAvatars] = useState(['elowen.png', 'seraphina.png']);
  const [personaDemoStep, setPersonaDemoStep] = useState({
    idx: 0,
    key: 0,
    active: false,
  });
  const personaDemoTimerRef = useRef(null);
  useEffect(
    () => () => {
      if (personaDemoTimerRef.current) clearTimeout(personaDemoTimerRef.current);
    },
    [],
  );
  const triggerPersonaDemoSwitch = () => {
    if (personaDemoTimerRef.current) clearTimeout(personaDemoTimerRef.current);
    setPersonaDemoStep((prev) => ({
      idx: prev.idx === 0 ? 1 : 0,
      key: prev.key + 1,
      active: true,
    }));
    personaDemoTimerRef.current = setTimeout(() => {
      setPersonaDemoStep((prev) => ({ ...prev, active: false }));
    }, 300);
  };
  const {
    toasts: sandboxToasts,
    pushToast: pushSandboxToast,
    dismissToast: dismissSandboxToast,
  } = useToastQueue();
  const [demoAmbientStyle, setDemoAmbientStyle] = useState('aura');
  const [demoAmbientResolution, setDemoAmbientResolution] = useState('low');
  const [demoAmbientIntensity, setDemoAmbientIntensity] = useState(42);
  const [demoAmbientSpeed, setDemoAmbientSpeed] = useState(55);
  const [demoAmbientScale, setDemoAmbientScale] = useState(100);
  const [demoIntros, setDemoIntros] = useState([
    {
      id: 'i1',
      title: 'Rain over the Observatory',
      text: 'The brass astrolabe hums softly as rain streaks down the domed glass. Elowen glances over her shoulder, lowering her lantern. "You actually made the climb before midnight."',
      portraitUrl: null,
    },
    {
      id: 'i2',
      title: 'Lower Archive Ambush',
      text: 'Dust motes scatter in the beam of a cracked rune-lamp while distant footsteps echo along the iron catwalk. "Quiet," she whispers, drawing thebolt back.',
      portraitUrl: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="80" height="120"><rect width="100%" height="100%" fill="%232b3354"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="%23dce2ff" font-family="Georgia" font-size="22">EV</text></svg>',
    },
  ]);

  const demoTags = [
    { id: 't1', name: 'Yaoi', count: 2 },
    { id: 't2', name: 'hide', count: 0 },
    { id: 't3', name: 'fantasy', count: 7 },
    { id: 't4', name: 'sci-fi', count: 3 },
  ];

  const demoTiles = [
    {
      id: 'demo-1',
      name: 'Elowen Vane',
      subtitle: 'Archivist',
      chatsCount: 12,
      latestChatMessageCount: 48,
      latestChatLastMessageAt: '2026-11-27T01:40:00.000Z',
      latestChatPreview: 'Elowen lowers her quill, her gaze lingering on the engraved rings of the astrolabe. "You actually found it in the sunken observatory?"',
      initials: 'EV',
      pinned: true,
      tags: ['fantasy'],
    },
    {
      id: 'demo-2',
      name: 'Seraphina',
      subtitle: 'High Cleric',
      chatsCount: 3,
      latestChatMessageCount: 14,
      latestChatLastMessageAt: '2026-11-25T21:15:00.000Z',
      latestChatPreview: 'Silver incense curls beneath the vaulted ribs of the cathedral as she turns toward {{user}}.',
      initials: 'SR',
      tags: ['fantasy', 'yaoi'],
    },
    {
      id: 'demo-3',
      name: 'Vespera IX',
      subtitle: 'Ship AI',
      chatsCount: 0,
      firstMesPreview: 'Orbital telemetry stabilized. Hull integrity at 98%. Good morning, {{user}} — awaiting your coordinates.',
      initials: 'VX',
      tags: ['sci-fi'],
    },
    {
      id: 'demo-4',
      name: 'Cassian',
      subtitle: '',
      chatsCount: 1,
      latestChatMessageCount: 1,
      latestChatLastMessageAt: '2026-11-19T18:05:00.000Z',
      latestChatPreview: 'Neon reflections ripple across the wet asphalt outside the late-night diner.',
      initials: 'CS',
      tags: ['modern'],
    },
  ];

  const cycleChip = (key) => {
    setChipStates((prev) => {
      const order = ['or', 'and', 'not'];
      const next = order[(order.indexOf(prev[key]) + 1) % order.length];
      return { ...prev, [key]: next };
    });
  };

  return (
    <section className="bb-sandbox-section">
      <div className="bb-sandbox-section-head">
        <div>
          <h2 className="bb-t1-heading">
            Atoms &amp; Molecules
          </h2>
          <p className="bb-caption-text">
            Tome tabs, buttons B1–B4, inputs, search, switches, checkboxes, sliders, tag chips and collapsible folder cards.
          </p>
        </div>
      </div>

      <div className="bb-grid">
        <MacroAutocompleteShowcase />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--bb-space-2)' }}>
          <span className="bb-t3-heading">Left Tome Navigation (M3 Bottom Underline Tabs)</span>
          <BookmarkRibbons tabs={LEFT_TOME_TABS} activeId={leftTab} onChange={setLeftTab} />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--bb-space-2)' }}>
          <span className="bb-t3-heading">Right Tome Navigation (M3 Bottom Underline Tabs)</span>
          <BookmarkRibbons tabs={RIGHT_TOME_TABS} activeId={rightTab} onChange={setRightTab} />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--bb-space-2)' }}>
          <span className="bb-t3-heading">Secondary Sheet / Preset Sub-Tabs</span>
          <BookmarkRibbons
            variant="secondary"
            tabs={PANEL_SUB_TABS}
            activeId={panelSubTab}
            onChange={setPanelSubTab}
          />
          <BookmarkRibbons
            variant="secondary"
            ariaLabel="Library tabs demo"
            hideOverflowCounts
            tabs={[
              { id: 'characters', label: 'All', icon: 'gridView', count: 128 },
              { id: 'pinned', label: 'Starred', icon: 'star', count: 12, highlighted: true },
              { id: 'groups', label: 'Groups', icon: 'users', count: 4 },
              { id: 'tags', label: 'Tags', icon: 'tags', count: 8, trailingAction: <Button variant="b2" size="sm" icon="close" title="Remove demo filter" onClick={() => setViewMode('characters')} /> },
            ]}
            activeId={viewMode}
            onChange={setViewMode}
          />
        </div>
      </div>
      <div className="bb-grid">
        <FolderCard
          title="Buttons (B1–B4) & Segmented Controls"
          subtitle="M3 state layers (8% hover / 12% press), no label wrapping"
          icon="sparkles"
          actions={
            <Button
              variant="b2"
              size="sm"
              icon="star"
              active={favPinned}
              title="Toggle favorite state"
              onClick={() => setFavPinned((v) => !v)}
            />
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--bb-space-3)' }}>
            <div>
              <div className="bb-caption-text" style={{ marginBottom: 6 }}>
                B1 — Primary &amp; Tonal Action Buttons:
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--bb-space-2)' }}>
                <Button variant="b1" emphasis="filled" icon="plus">
                  New Character
                </Button>
                <Button variant="b1" emphasis="tonal" icon="edit">
                  Edit Sheet
                </Button>
                <Button variant="b1" emphasis="outlined" icon="folder">
                  Import PNG
                </Button>
                <Button variant="b1" emphasis="tonal" size="sm" pill icon="sparkles">
                  Compact Pill
                </Button>
              </div>
            </div>

            <div>
              <div className="bb-caption-text" style={{ marginBottom: 6 }}>
                B2 (Ghost Icon) &amp; B4 (Danger Tonal):
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 'var(--bb-space-2)' }}>
                <Button variant="b2" icon="search" title="Search" />
                <Button variant="b2" icon="sliders" active title="Active Filter" />
                <Button variant="b2" icon="expand" title="Expand Panel" />
                <Button variant="b2" icon="refresh" title="Reset" />
                <IconToggleButton
                  variant="ghost"
                  size="sm"
                  icon={<Icon name="keyRotation" size={16} />}
                  active={favPinned}
                  label="Auto Switch Keys"
                  onToggle={setFavPinned}
                />
                <Button variant="b2" size="lg" borderless icon="send" title="Large Borderless Send Icon (38x38)" />
                <Button variant="b4" icon="trash">
                  Delete Card
                </Button>
                <Button variant="b4" size="sm" icon="trash">
                  Purge
                </Button>
              </div>
            </div>

            <div>
              <div className="bb-caption-text" style={{ marginBottom: 6 }}>
                B3 — Segmented View Switcher:
              </div>
              <SegmentedGroup
                fullWidth
                value={viewMode}
                onChange={setViewMode}
                options={[
                  { value: 'all', label: 'All Cards (42)', icon: 'users' },
                  { value: 'pinned', label: 'Pinned Favorites (8)', icon: 'star' },
                  { value: 'folders', label: 'Tag Folders (5)', icon: 'folder' },
                ]}
              />
            </div>

            <div>
              <div className="bb-caption-text" style={{ marginBottom: 6 }}>
                Divider &amp; FilterChipStrip (Full-Width M3 Chips + Trailing Split Toggle):
              </div>
              <Divider />
              <FilterChipStrip
                ariaLabel="Library category demo"
                value={viewMode}
                onChange={setViewMode}
                items={[
                  { id: 'all', label: 'All', count: 42 },
                  { id: 'groups', label: 'Groups', count: 3 },
                  { id: 'folders', label: 'Tags', count: 12 },
                  !favPinned && { id: 'pinned', label: 'Pinned', icon: 'starFilled', count: 8 },
                ].filter(Boolean)}
                trailing={
                  <IconToggleButton
                    size="sm"
                    icon="splitRows"
                    active={favPinned}
                    label="Split Pinned / All"
                    onToggle={setFavPinned}
                  />
                }
              />
            </div>
            <div>
              <div className="bb-caption-text" style={{ marginBottom: 6 }}>
                OverlayScrollArea &amp; ScrollIndicator (no layout shift, hover or scroll):
              </div>
              <OverlayScrollArea
                ref={scrollDemoRef}
                variant="compact"
                style={{
                  borderRadius: 'var(--bb-shape-radius-9)',
                  border: '1px solid var(--bb-page-border-mid)',
                  background: 'var(--bb-page-input-bg)',
                }}
                viewportStyle={{
                  maxHeight: 132,
                  padding: '8px 10px',
                  fontFamily: 'var(--bb-font-mono)',
                  fontSize: 11.5,
                  lineHeight: 1.7,
                  color: 'var(--bb-ink-muted)',
                }}
              >
                {[
                  'Chat line 01 — archive restored',
                  'Chat line 02 — swipe variants loaded',
                  'Chat line 03 — reasoning collapsed',
                  'Chat line 04 — branch truncated',
                  'Chat line 05 — model telemetry synced',
                  'Chat line 06 — lorebook injected',
                  'Chat line 07 — persona binding applied',
                  'Chat line 08 — token budget balanced',
                  'Chat line 09 — end of demo stream',
                ].map((line) => (
                  <div key={line}>{line}</div>
                ))}
              </OverlayScrollArea>
            </div>
          </div>
        </FolderCard>

        <FolderCard
          title="M3 Sliders & Toggles (Sampler Controls)"
          subtitle="Live numeric input + reset to default button"
          icon="sliders"
        >
          <Slider
            label="Temperature"
            hint="Controls randomness of token sampling"
            value={temperature}
            min={0}
            max={2}
            step={0.01}
            defaultValue={1.0}
            onChange={setTemperature}
          />
          <Slider
            label="Min-P Sampling"
            hint="Minimum probability threshold relative to top token"
            value={minP}
            min={0}
            max={1}
            step={0.01}
            defaultValue={0.05}
            onChange={setMinP}
          />
          <Slider
            label="Context Window"
            hint="Maximum tokens sent from Tail-First JSONL history"
            value={contextTokens}
            min={2048}
            max={65536}
            step={512}
            defaultValue={16384}
            unit="tok"
            onChange={setContextTokens}
          />
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="bb-caption-text">Inline Toolbar Slider:</span>
            <div style={{ flex: '1 1 auto', maxWidth: 260, display: 'flex' }}>
              <Slider
                variant="inline"
                icon="gridView"
                min={72}
                max={200}
                step={2}
                value={demoCardSize}
                defaultValue={120}
                unit="px"
                ariaLabel="Card size preview"
                title="Compact inline toolbar slider (double-click to reset)"
                onChange={setDemoCardSize}
                className="bb-char-gallery__size-control"
              />
            </div>
          </div>
        </FolderCard>
      </div>

      <FolderCard
        title="Selection Indicators (Checkbox)"
        subtitle="One indicator for bulk-select lists, card tiles and chat history rows"
        icon="check"
      >
        <div className="bb-grid">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--bb-space-3)' }}>
            <span className="bb-t3-heading">Plain — inline lists and menus</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 'var(--bb-space-4)' }}>
              <Checkbox checked onChange={() => {}} size="sm" label="Small 16px" />
              <Checkbox checked onChange={() => {}} size="md" label="Medium 20px" />
              <Checkbox checked={false} onChange={() => {}} label="Unchecked" />
              <Checkbox checked disabled onChange={() => {}} label="Disabled" />
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--bb-space-3)' }}>
            <span className="bb-t3-heading">Overlay — raised badge over imagery</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 'var(--bb-space-4)' }}>
              <Checkbox variant="overlay" checked={tileChecked} onChange={setTileChecked} />
              <Checkbox variant="overlay" checked={false} onChange={() => {}} />
              <span className="bb-caption-text">
                Used by CharacterCardTile and the chat history list, where the row
                underneath owns the click.
              </span>
            </div>
          </div>
        </div>
      </FolderCard>

      <FolderCard
        title="Inputs, Pill Search & M3 Switches"
        subtitle="Recessed M3 lowest-container fields with Indigo focus ring"
        icon="book"
      >
        <div className="bb-grid">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--bb-space-3)' }}>
            <div>
              <div className="bb-caption-text" style={{ marginBottom: 4 }}>
                InlineEditableTitle — click-to-edit M3 heading:
              </div>
              <InlineEditableTitle
                value={charName}
                onChange={setCharName}
                placeholder="Untitled Character"
                size="lg"
                editTooltip="Click to rename character"
              />
            </div>
            <SearchInput
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder="Search characters, tags, or lorebooks..."
            />
            <Input
              id="demo-char-name"
              label="Character Name (T3 Label)"
              hint="Synced with Character Card v2/v3 metadata"
              value={charName}
              onChange={(e) => setCharName(e.target.value)}
            />
            <Input
              id="demo-input-action"
              label="Input with trailing action"
              placeholder="Enter a value..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              trailing={<Button variant="b2" size="sm" icon="plus" iconSize={18} title="Apply value" onClick={() => setSearchQuery('')} />}
            />
            <Textarea
              id="demo-scenario"
              label="Scenario / Opening Context"
              value={scenarioPrompt}
              onChange={(e) => setScenarioPrompt(e.target.value)}
            />
            <RegexPatternInput
              label="RegexPatternInput (M3 Flag Chips + Expert Mode + ReDoS Guard)"
              allowExpertToggle
              value={demoRegexPattern}
              onChange={setDemoRegexPattern}
            />
            <YamlCodeField
              label="YamlCodeField (Live YAML / JSON Validator)"
              mode="object"
              rows={3}
              value={demoYamlInclude}
              onChange={setDemoYamlInclude}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 'var(--bb-space-2)' }}>
            <Switch
              checked={streamingEnabled}
              onChange={setStreamingEnabled}
              label="SSE Token Streaming"
              description="Stream AI responses token-by-token with zero layout shift"
            />
            <Switch
              checked={promptCacheEnabled}
              onChange={setPromptCacheEnabled}
              label="Server-Side Prompt Caching"
              description="Keep character cards & lorebooks warm in memory for instant generation"
            />
            <Switch
              checked
              busy
              label="Saving switch state"
              description="Blocks repeated toggles without dimming the control"
            />
            <Switch
              checked={false}
              disabled
              label="Legacy jQuery Compatibility (Disabled)"
              description="Pure React + M3 architecture requires zero legacy scripts"
            />
            <div style={{ display: 'flex', alignItems: 'center', gap: 16, paddingTop: 4 }}>
              <Switch
                bare
                size="sm"
                inlineLabel="All"
                checked={streamingEnabled}
                onChange={setStreamingEnabled}
              />
              <Switch
                bare
                size="sm"
                checked={promptCacheEnabled}
                onChange={setPromptCacheEnabled}
              />
            </div>
          </div>
        </div>
      </FolderCard>

      <FolderCard
        title="Character Gallery Kit"
        subtitle="Tag chips with OR/AND/NOT filters, compact segmented switchers, tag picker and gallery tiles"
        icon="addressCard"
        defaultOpen
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--bb-space-3)' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--bb-space-2)' }}>
            <span className="bb-t3-heading">TagChip — click a chip to cycle OR → AND → NOT</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              <TagChip
                label="Yaoi"
                state={chipStates.yaoi}
                count={2}
                onCycle={() => cycleChip('yaoi')}
                onRemove={() => setChipStates((p) => ({ ...p, yaoi: 'or' }))}
              />
              <TagChip
                label="hide"
                state={chipStates.hide}
                onCycle={() => cycleChip('hide')}
                onRemove={() => setChipStates((p) => ({ ...p, hide: 'or' }))}
              />
              <TagChip
                label="fantasy"
                state={chipStates.fantasy}
                count={7}
                onCycle={() => cycleChip('fantasy')}
                onRemove={() => setChipStates((p) => ({ ...p, fantasy: 'or' }))}
              />
              <TagChip
                variant="pill"
                label="dark-romance"
                onRemove={() => {}}
              />
              <TagChip
                variant="pill"
                icon="bookAtlas"
                label="Eldoria Lorebook"
                onRemove={() => {}}
              />
              <TagChip
                variant="embedded"
                label="ccv3-embedded"
              />
              <TagChip
                variant="suggestion"
                label="slow-burn"
                onClick={() => {}}
              />
            </div>
          </div>

          <div
            style={{
              position: 'relative',
              minHeight: 54,
              maxWidth: 460,
              borderRadius: 'var(--md-sys-shape-corner-sm)',
              background: 'var(--md-sys-color-surface-container-low)',
            }}
          >
            <UnsavedChangesBar
              onDiscard={() => {}}
              onSave={() => {}}
            />
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--bb-space-2)', alignItems: 'center' }}>
            <div style={{ width: '100%' }}>
              <LibraryViewToolbar
                navigation={
                  <BookmarkRibbons
                    variant="secondary"
                    compact
                    scrollable
                    hideOverflowCounts
                    ariaLabel="Inline library tabs demo"
                    fadeBg="var(--bb-sheet-bg)"
                    tabs={[
                      { id: 'characters', label: 'All', icon: 'gridView' },
                      { id: 'pinned', label: 'Starred', icon: 'star', count: 12 },
                      { id: 'groups', label: 'Groups', icon: 'users', count: 4 },
                      { id: 'tags', label: 'Tags', icon: 'tags', count: 8 },
                    ]}
                    activeId={viewMode}
                    onChange={setViewMode}
                  />
                }
                cardSizePreset={demoLibrarySize}
                onCardSizeChange={setDemoLibrarySize}
                privacyMode={demoPrivacyMode}
                onPrivacyChange={setDemoPrivacyMode}
                splitView={demoLibrarySplit}
                onSplitViewChange={setDemoLibrarySplit}
                canSplitView
                layoutMode={demoLibraryLayout}
                onLayoutChange={setDemoLibraryLayout}
                sortOptions={demoLibrarySortOptions}
                multiSelectActive={demoLibraryMultiSelect}
                onMultiSelectChange={setDemoLibraryMultiSelect}
              />
              <p className="bb-caption-text">Library view stays icon-only; tabs collapse when labels cannot fit. Open the sheet to preview settings rows and controls.</p>
              <SortDisplayToolbar
                layoutMode={demoLibraryLayout}
                onLayoutChange={setDemoLibraryLayout}
                options={demoLibrarySortOptions}
              />
            </div>
            <span className="bb-t3-heading">ToggleGroup</span>
            <ToggleGroup
              value={galleryCols}
              onChange={setGalleryCols}
              title="Columns"
              options={[
                { value: '4', label: '4' },
                { value: '5', label: '5' },
                { value: '6', label: '6' },
              ]}
            />
            <ToggleGroup
              value={galleryAspect}
              onChange={setGalleryAspect}
              title="Card aspect ratio"
              options={[
                { value: 'square', icon: 'aspectSquare', title: 'Square 1:1' },
                { value: 'portrait', icon: 'aspectPortrait', title: 'Portrait 2:3' },
              ]}
            />
            <ToggleGroup
              size="sm"
              value={entityFilter}
              onChange={setEntityFilter}
              title="Entity type"
              options={[
                { value: 'characters', icon: 'addressCard', title: 'Characters' },
                { value: 'groups', icon: 'users', title: 'Groups' },
                { value: 'tags', icon: 'tags', title: 'Tags' },
              ]}
            />
            <ToggleGroup
              size="sm"
              columns={2}
              style={{ maxWidth: 264 }}
              value={gallerySort}
              onChange={setGallerySort}
              title="Sort order"
              options={[
                { value: 'messages', label: 'Latest Messages', title: 'Sort by latest messages' },
                { value: 'added', label: 'Recently Added', title: 'Sort by date added' },
                { value: 'az', label: 'A–Z', title: 'Sort alphabetically (A–Z)' },
                { value: 'za', label: 'Z–A', title: 'Sort alphabetically (Z–A)' },
              ]}
            />
          </div>

          <div style={{ maxWidth: 340 }}>
            <TagPicker
              tags={demoTags}
              selectedIds={activeTagIds}
              onToggleTag={(id) =>
                setActiveTagIds((prev) =>
                  prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
                )
              }
              onCreateTag={(name) => {
                setActiveTagIds((prev) => [...prev, name]);
              }}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--bb-space-2)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span className="bb-t3-heading">CharacterCardTile</span>
              <IconToggleButton
                variant="ghost"
                size="sm"
                icon="selectAll"
                active={multiSelectActive}
                label={multiSelectActive ? 'Exit multi-select' : 'Select multiple'}
                tooltip={
                  multiSelectActive
                    ? 'Exit multi-select mode'
                    : 'Select multiple cards'
                }
                onToggle={setMultiSelectActive}
              />
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                gap: 8,
                maxWidth: 420,
                '--bb-char-aspect': galleryAspect === 'square' ? '1 / 1' : '2 / 3',
              }}
            >
              {demoTiles.map((tile) => (
                <CharacterCardTile
                  key={tile.id}
                  item={tile}
                  selected={pickedTileId === tile.id}
                  multiSelectActive={multiSelectActive}
                  multiSelected={multiSelectedIds.includes(tile.id)}
                  onSelect={setPickedTileId}
                  onToggleMultiSelect={(id) =>
                    setMultiSelectedIds((prev) =>
                      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
                    )
                  }
                  kebabItems={[
                    { id: 'open', label: 'Open sheet', icon: 'bookOpen' },
                    {
                      id: 'select',
                      label: 'Select',
                      icon: 'selectAll',
                      onClick: () => {
                        setMultiSelectActive(true);
                        setMultiSelectedIds([tile.id]);
                      },
                    },
                    { id: 'dupe', label: 'Duplicate', icon: 'copy' },
                    { id: 'del', label: 'Delete', icon: 'trash', danger: true },
                  ]}
                />
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--bb-space-2)' }}>
            <span className="bb-t3-heading">CharacterCardRow (M3 Horizontal List Card)</span>
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                maxWidth: 460,
                padding: 8,
                borderRadius: 'var(--bb-control-radius, 8px)',
                background: 'var(--bb-sheet-bg, var(--bb-page-card-bg))',
                border: '1px solid var(--bb-page-border)',
              }}
            >
              {demoTiles.map((tile) => (
                <CharacterCardRow
                  key={tile.id}
                  item={tile}
                  userName="Wanderer"
                  selected={pickedTileId === tile.id}
                  multiSelectActive={multiSelectActive}
                  multiSelected={multiSelectedIds.includes(tile.id)}
                  onSelect={setPickedTileId}
                  onToggleMultiSelect={(id) =>
                    setMultiSelectedIds((prev) =>
                      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
                    )
                  }
                  kebabItems={[
                    { id: 'open', label: 'Open sheet', icon: 'bookOpen' },
                    {
                      id: 'select',
                      label: 'Select',
                      icon: 'selectAll',
                      onClick: () => {
                        setMultiSelectActive(true);
                        setMultiSelectedIds([tile.id]);
                      },
                    },
                    { id: 'dupe', label: 'Duplicate', icon: 'copy' },
                    { id: 'del', label: 'Delete', icon: 'trash', danger: true },
                  ]}
                />
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--bb-space-2)' }}>
            <span className="bb-t3-heading">FolderTile &amp; EmptyState (Concentric M3 Shapes)</span>
            <div style={{ display: 'grid', gridTemplateColumns: '104px 104px minmax(0, 1fr)', gap: 10, alignItems: 'start', maxWidth: 520 }}>
              <FolderTile
                name="Favorites"
                icon="folder"
                items={demoTiles}
                count={demoTiles.length}
                kebabItems={[{ id: 'ren', label: 'Rename', icon: 'edit' }]}
              />
              <FolderTile
                name="Fantasy"
                icon="tags"
                items={demoTiles.slice(0, 2)}
                count={14}
                open
              />
              <EmptyState
                icon="search"
                title="No matching characters"
                description="Clear search or reset active tag filters."
                actions={<Button variant="b2" size="sm" icon="close">Reset</Button>}
              />
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--bb-space-2)' }}>
            <span className="bb-t3-heading">
              LorebookRow (1:1 Cover + Bound AvatarStack + Link) &amp; CollapsibleTreeGroup (PromptManager L1 / L2)
            </span>
            <div style={{ maxWidth: 520, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <CollapsibleTreeGroup
                variant="section"
                level={1}
                draggable
                icon="bookmark"
                title="Chapter I · Dramatis Personae"
                count={3}
                metaLabel="~3.4k tok"
                open
                enabled
                onToggleEnabled={() => {}}
              >
                <CollapsibleTreeGroup
                  variant="folder"
                  level={2}
                  draggable
                  icon="folder"
                  title="Main Heroes"
                  count={1}
                  open
                >
                  <LorebookRow
                    draggable
                    book={{
                      name: 'Eldoria Codex',
                      entriesCount: 24,
                      totalTokens: 3420,
                      isGlobal: true,
                    }}
                    linkedCharacters={demoBindCharacters}
                    activeCharacter={demoBindCharacters[0]}
                    onToggleBindActiveCharacter={() => {}}
                    onToggleGlobal={() => {}}
                    kebabItems={[{ id: 'open', label: 'Open Entries', icon: 'bookOpen' }]}
                  />
                </CollapsibleTreeGroup>
              </CollapsibleTreeGroup>
            </div>
          </div>
        </div>
      </FolderCard>

      <FolderCard
        title="Character Intro Cards (IntroCard + SortableStack)"
        subtitle="Smooth pointer-driven M3 greeting cards with slot displacement, floating ghost, 2:3 portrait picker & inline title"
        icon="bookOpen"
        defaultOpen
      >
        <div style={{ maxWidth: 460 }}>
          <SortableStack
            items={demoIntros}
            getKey={(intro) => intro.id}
            onReorder={(fromIdx, toIdx) =>
              setDemoIntros((prev) => {
                const next = [...prev];
                const [moved] = next.splice(fromIdx, 1);
                next.splice(toIdx, 0, moved);
                return next;
              })
            }
            renderItem={(intro, idx, { isGhost }) => (
              <IntroCard
                index={idx}
                title={intro.title}
                text={intro.text}
                portraitUrl={intro.portraitUrl}
                fallbackInitials="EV"
                selected={selectedDemoIntroIdx === idx}
                draggable={demoIntros.length > 1}
                isGhost={isGhost}
                canDelete={demoIntros.length > 1}
                portraitGallery={[
                  {
                    id: 'g1',
                    label: 'Indigo Coat',
                    url: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="80" height="120"><rect width="100%" height="100%" fill="%232b3354"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="%23dce2ff" font-family="Georgia" font-size="22">EV</text></svg>',
                  },
                  {
                    id: 'g2',
                    label: 'Crimson Lantern',
                    url: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="80" height="120"><rect width="100%" height="100%" fill="%235c2b38"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="%23ffd9e2" font-family="Georgia" font-size="22">EV</text></svg>',
                  },
                ]}
                onSelect={() => setSelectedDemoIntroIdx(idx)}
                onRenameTitle={(nextTitle) =>
                  setDemoIntros((prev) =>
                    prev.map((it, i) => (i === idx ? { ...it, title: nextTitle } : it)),
                  )
                }
                onSelectPortraitUrl={(_raw, nextUrl) =>
                  setDemoIntros((prev) =>
                    prev.map((it, i) => (i === idx ? { ...it, portraitUrl: nextUrl } : it)),
                  )
                }
                onEdit={() => setSelectedDemoIntroIdx(idx)}
                onDuplicate={() =>
                  setDemoIntros((prev) => [
                    ...prev.slice(0, idx + 1),
                    { ...intro, id: `i_${Date.now()}`, title: `${intro.title} (Copy)` },
                    ...prev.slice(idx + 1),
                  ])
                }
                onSetAsFirst={() =>
                  setDemoIntros((prev) => {
                    const next = [...prev];
                    const [moved] = next.splice(idx, 1);
                    next.unshift(moved);
                    return next;
                  })
                }
                onDelete={() =>
                  setDemoIntros((prev) =>
                    prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev,
                  )
                }
              />
            )}
          />
        </div>
      </FolderCard>

      <FolderCard
        title="MessageRecapBox (M3 Think & Scene Recap)"
        subtitle="Think and Scene Recap share collapsed widths and expand to full width; image prompts keep their boxed defaults"
        icon="scissors"
        defaultOpen
      >
        <ToggleGroup title="Disclosure presentation" value={demoDisclosureVariant} onChange={setDemoDisclosureVariant}
          options={[{ value: 'reading', label: 'Reading' }, { value: 'boxed', label: 'Boxed' }]} />
        <ToggleGroup title="Reasoning and recap width" value={demoDisclosureWidth} onChange={setDemoDisclosureWidth}
          options={[{ value: 'full-width', label: 'Full width' }, { value: 'fit-content', label: 'Fit content' }]} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--bb-space-3)', maxWidth: 560 }}>
          <MessageRecapBox
            variant={demoDisclosureVariant}
            disclosureWidth={demoDisclosureWidth}
            recapText={demoRecapText}
            isCompressed
            defaultOpen
            tokenContext={{ charName: 'Elowen Vane', userName: 'User' }}
            onSaveRecap={(next) => setDemoRecapText(next)}
          />
          <MessageRecapBox
            variant={demoDisclosureVariant}
            disclosureWidth={demoDisclosureWidth}
            recapText="Streaming draft recap in progress..."
            isStreaming
          />
          <MessageRecapBox
            variant={demoDisclosureVariant}
            disclosureWidth={demoDisclosureWidth}
            recapText={demoRecapText}
            onSaveRecap={setDemoRecapText}
          />
          <MessageRecapBox
            variant={demoDisclosureVariant}
            disclosureWidth={demoDisclosureWidth}
            recapText={demoThinkText}
            label="Reasoning finished"
            icon="lightbulb"
            editLabel="Quick-edit Think"
            saveLabel="Save Think"
            editorPlaceholder="Thinking process…"
            tokenLabel="Estimated thinking tokens"
            metaLabel="2.4s"
            helpTooltip="Model reasoning for this response. Edit it independently of the message body."
            defaultOpen
            onSaveRecap={setDemoThinkText}
          />
          <MessageRecapBox
            variant={demoDisclosureVariant}
            disclosureWidth={demoDisclosureWidth}
            recapText="Considering the next scene…"
            label="Think"
            icon="lightbulb"
            streamingLabel="Interpreting the scene"
            animateStreamingLabel
            tokenLabel="Estimated thinking tokens"
            helpTooltip="Model reasoning for this response."
            isStreaming
          />
          <MessageRecapBox
            recapText={demoThinkText}
            variant={demoDisclosureVariant}
            disclosureWidth={demoDisclosureWidth}
            label="Reasoning finished"
            icon="lightbulb"
            metaLabel="2.4s"
            helpTooltip="Model reasoning for this response."
          />
          <MessageRecapBox
            recapText="Soft evening light, a quiet library, warm indigo tones."
            label="Image Prompt"
            icon="images"
            helpTooltip="The boxed variant retains its token count and help when collapsed."
          />
        </div>
      </FolderCard>

      <FolderCard
        title="Model & Provider Icons (SillyTavern SVGs) & M3 Plain Tooltip"
        subtitle="Original SillyTavern SVG emblems colored via currentColor — hover any badge to inspect its raw model ID"
        icon="sparkles"
        defaultOpen
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', paddingTop: 6 }}>
          {[
            { id: 'claude-3-7-sonnet-20250219', api: 'claude', label: 'Claude' },
            { id: 'gemini-2.5-pro-preview', api: 'makersuite', label: 'MakerSuite / Gemini' },
            { id: 'gemini-2.5-flash', icon: 'vertexai', label: 'Vertex AI' },
            { id: 'gpt-4.1-2025-04-14', api: 'openai', label: 'OpenAI' },
            { id: 'deepseek-r1-0528', api: 'deepseek', label: 'DeepSeek' },
            { id: 'grok-3-beta', api: 'xai', label: 'xAI' },
            { id: 'mistral-large-latest', api: 'mistralai', label: 'Mistral' },
            { id: 'kimi-k2-instruct', api: 'moonshot', label: 'Moonshot' },
            { id: 'glm-4.5', api: 'zai', label: 'Z.ai / GLM' },
            { id: 'command-a-03-2025', api: 'cohere', label: 'Cohere' },
            { id: 'sonar-reasoning-pro', api: 'perplexity', label: 'Perplexity' },
            { id: 'qwen/qwen3-235b-a22b', api: 'openrouter', label: 'OpenRouter' },
            { id: 'qwen-qwq-32b', api: 'groq', label: 'Groq' },
            { id: 'gemma3:27b', icon: 'ollama', label: 'Ollama' },
            { id: 'meta-llama/llama-3.3-70b-instruct', api: 'llamacpp', label: 'Llama.cpp' },
            { id: 'fimbulvetr-11b-v2', api: 'koboldcpp', label: 'KoboldCpp' },
            { id: 'kayra-v1', api: 'novel', label: 'NovelAI' },
            { id: 'deepseek-ai/DeepSeek-V3', icon: 'chutes', label: 'Chutes' },
            { id: 'eva-qwen-2.5-72b', api: 'featherless', label: 'Featherless' },
            { id: 'qwen2.5-72b-instruct', api: 'togetherai', label: 'TogetherAI' },
            { id: 'yi-lightning', api: '01ai', label: '01.AI' },
            { id: 'custom-rp-finetune', api: 'generic', label: 'Generic' },
          ].map((item) => (
            <Tooltip key={item.label} content={item.id} mono>
              <span
                tabIndex={0}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 7,
                  padding: '5px 10px',
                  borderRadius: 999,
                  border: '1px solid var(--bb-page-border-mid)',
                  background: 'var(--bb-page-input-bg)',
                  color: 'var(--bb-ink-heading)',
                  fontSize: 12,
                  cursor: 'default',
                }}
              >
                <ModelIcon model={item.id} api={item.api} icon={item.icon} size={15} />
                <span>{item.label}</span>
              </span>
            </Tooltip>
          ))}
          <HelpTooltip
            ariaLabel="Contextual HelpTooltip demo"
            content="Reusable HelpTooltip atom (?) for contextual M3 guidance across settings and headers."
          />
        </div>
      </FolderCard>

      <FolderCard
        title="2-Segment Connection & Model Picker (M3 Split-Chip)"
        subtitle="Switch proxy keeping same model, manage failover keychains & dead keys, pin ★ models & delete proxies inline without modals"
        icon="plug"
        defaultOpen
      >
        <div style={{ paddingTop: 8 }}>
          <ConnectionModelPicker
            placement="bottom"
            activeConnectionId={demoModelSel.providerId}
            activeModelId={demoModelSel.modelId}
            activeModelName={demoModelSel.modelId}
            connections={[
              {
                id: 'openrouter',
                type: 'custom_endpoint',
                name: 'Club RP Proxy',
                baseUrl: 'https://club-rp.example',
                isConfigured: true,
                hasKey: true,
                aliveKeysCount: 1,
                deadKeysCount: 1,
                activeKeyMasked: 'sk-gd••••0002',
                sameModelMatchId: 'anthropic/claude-3.7-sonnet',
                health: { state: 'online', latencyMs: 118, error: '' },
                keys: [
                  {
                    id: 'k1',
                    label: 'Key #1',
                    masked: 'sk-dd••••0001',
                    status: 'dead',
                    statusReason: 'Quota / balance exhausted',
                    isPreferred: false,
                  },
                  {
                    id: 'k2',
                    label: 'Key #2',
                    masked: 'sk-gd••••0002',
                    status: 'active',
                    statusReason: '',
                    isPreferred: true,
                  },
                ],
                models: [
                  {
                    id: 'anthropic/claude-3.7-sonnet',
                    name: 'Claude 3.7 Sonnet',
                    lockedContextLength: 120000,
                    maxContextLength: 200000,
                    availability: 'up',
                    poolActiveKeys: 12,
                    routeId: 'gcp/claude',
                    family: 'claude',
                    starred: true,
                  },
                  {
                    id: 'aws/claude::anthropic/claude-3.7-sonnet',
                    name: 'Claude 3.7 Sonnet',
                    lockedContextLength: 120000,
                    maxContextLength: 200000,
                    availability: 'down',
                    poolActiveKeys: 0,
                    routeId: 'aws/claude',
                    family: 'claude',
                    starred: false,
                  },
                  {
                    id: 'google/gemini-2.5-pro-preview',
                    name: 'Gemini 2.5 Pro',
                    lockedContextLength: 200000,
                    maxContextLength: 1048576,
                    availability: 'up',
                    poolActiveKeys: 24,
                    routeId: 'google-ai',
                    family: 'gemini',
                    starred: false,
                  },
                  {
                    id: 'gcp/gemini::gemini-2.5-pro-preview',
                    name: 'Gemini 2.5 Pro',
                    lockedContextLength: 200000,
                    maxContextLength: 1048576,
                    availability: 'up',
                    poolActiveKeys: 8,
                    routeId: 'gcp/gemini',
                    family: 'gemini',
                    starred: false,
                  },
                ],
              },
              {
                id: 'deepseek',
                type: 'custom_endpoint',
                name: 'Backup Custom Endpoint',
                isConfigured: true,
                hasKey: true,
                aliveKeysCount: 1,
                deadKeysCount: 0,
                activeKeyMasked: 'sk-bk••••8812',
                sameModelMatchId: 'anthropic/claude-3.7-sonnet',
                keys: [
                  {
                    id: 'k3',
                    label: 'Key #1',
                    masked: 'sk-bk••••8812',
                    status: 'active',
                    statusReason: '',
                    isPreferred: true,
                  },
                ],
                models: [
                  {
                    id: 'anthropic/claude-3.7-sonnet',
                    name: 'Claude 3.7 Sonnet',
                    contextLength: 200000,
                    reasoning: true,
                    family: 'claude',
                    starred: true,
                  },
                  {
                    id: 'deepseek-reasoner',
                    name: 'DeepSeek R1',
                    contextLength: 65536,
                    reasoning: true,
                    family: 'deepseek',
                    starred: false,
                  },
                ],
              },
            ]}
            onSelectConnection={(connId, modelId) =>
              setDemoModelSel((prev) => ({
                providerId: connId,
                modelId: modelId || prev.modelId,
              }))
            }
          />
        </div>
      </FolderCard>

      <FolderCard
        title="PersonaChip (M3 Quick Persona Switch)"
        subtitle="Short 300ms name and avatar crossfade without capsule expansion"
        icon="users"
        defaultOpen
      >
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 12, paddingTop: 8 }}>
          <PersonaChip
            name={personaDemoStep.idx === 0 ? 'Alden Thorne' : 'Seraphina Vale'}
            avatarUrl={
              personaDemoStep.idx === 0
                ? demoBindCharacters[2].avatarUrl
                : demoBindCharacters[1].avatarUrl
            }
            switchTransition={
              personaDemoStep.active
                ? {
                    active: true,
                    key: personaDemoStep.key,
                    fromName: personaDemoStep.idx === 0 ? 'Seraphina Vale' : 'Alden Thorne',
                    fromAvatarUrl:
                      personaDemoStep.idx === 0
                        ? demoBindCharacters[1].avatarUrl
                        : demoBindCharacters[2].avatarUrl,
                  }
                : null
            }
            onClick={triggerPersonaDemoSwitch}
          />
          <PersonaChip name="Wanderer (No Portrait)" />
          <Button
            variant="b1"
            size="sm"
            emphasis="tonal"
            icon="refresh"
            onClick={triggerPersonaDemoSwitch}
          >
            Replay Persona Switch
          </Button>
        </div>
      </FolderCard>

      <FolderCard
        title="AvatarStack (35% Left-Front Overlapping Participant Circles)"
        subtitle="First avatar (Character) in front; subsequent avatars (Persona / Group) sit 35% deeper to the right with transparent crescent cutout"
        icon="users"
        defaultOpen
      >
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 18, paddingTop: 8 }}>
          <RuleBindingIndicators characters={demoBindCharacters} presets={['Prose Engine', 'Roleplay']} />
          <AvatarStack
            size={24}
            overlap={0.35}
            items={[
              {
                id: 'sc',
                name: 'Elowen Vane',
                initials: 'EV',
                avatarUrl:
                  'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="80" height="120"><rect width="80" height="120" fill="%2336426e"/><circle cx="40" cy="38" r="16" fill="%23e5e9ff"/><path d="M16 98c4-22 14-34 24-34s20 12 24 34" fill="%23e5e9ff"/></svg>',
              },
              {
                id: 'pe',
                name: 'Alden Thorne',
                initials: 'AT',
                avatarUrl:
                  'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="80" height="120"><rect width="80" height="120" fill="%237a5240"/><circle cx="40" cy="38" r="16" fill="%23ffe7d6"/><path d="M16 98c4-22 14-34 24-34s20 12 24 34" fill="%23ffe7d6"/></svg>',
              },
            ]}
          />
          <AvatarStack
            size={28}
            overlap={0.35}
            items={[
              { id: 'g1', name: 'Elowen', initials: 'EV' },
              { id: 'g2', name: 'Seraphina', initials: 'SR' },
              { id: 'g3', name: 'Alden', initials: 'AT' },
            ]}
          />
        </div>
      </FolderCard>

      <FolderCard
        title="IconToggleGroup (M3 Standard, Ghost & Tonal Multi-Toggle Icons)"
        subtitle="Reusable M3 multi-toggle buttons with portal Tooltips (variant='standard' has no fill/border at rest; variant='ghost' matches ConsoleToggleButton)"
        icon="sliders"
        defaultOpen
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, paddingTop: 8 }}>
          <PrivacyModeButton value={demoPrivacyMode} onChange={setDemoPrivacyMode} />
          <TokenCountChip tokens={12480} />
          <TokenCountChip tokens={12480} variant="tonal" />
          <Badge counter variant="tonal" mono title="Counter metadata has no capsule">42</Badge>
          <CharacterCountChip count={0} />
          <CharacterCountChip count={48000} />
          <Badge counter mono icon="comments">12 chats</Badge>
          <Badge counter mono muted>0 items</Badge>
          <span data-privacy-mode={demoPrivacyMode} data-privacy-snippets="all">
            <span data-snippet-kind="message" style={{ display: 'inline-block', borderRadius: 'var(--bb-control-radius)', overflow: 'hidden', padding: '8px 12px' }}>
              Matte privacy preview
            </span>
          </span>
          <IconToggleButton
            variant="standard"
            size="sm"
            icon={demoPresetQuickFlags.streaming ? 'lock' : 'lockOpen'}
            active={demoPresetQuickFlags.streaming}
            label="Lock prompt order"
            onToggle={(next) =>
              setDemoPresetQuickFlags((p) => ({ ...p, streaming: next }))
            }
          />
          <IconToggleGroup
            variant="ghost"
            ariaLabel="Preset quick toggles demo"
            items={[
              {
                id: 'web-search',
                icon: demoPresetQuickFlags.webSearch === 'custom' ? 'link' : 'globe',
                label: `Web: ${demoPresetQuickFlags.webSearch === 'custom' ? 'Web Fetch' : demoPresetQuickFlags.webSearch === 'native' ? 'Native' : 'Off'}`,
                active: demoPresetQuickFlags.webSearch !== 'off',
                onToggle: () =>
                  setDemoPresetQuickFlags((p) => ({ ...p, webSearch: nextWebSearchMode(p.webSearch) })),
              },
              {
                id: 'request-reasoning',
                icon: 'lightbulb',
                label: 'Request Reasoning',
                active: demoPresetQuickFlags.reasoning,
                onToggle: (next) =>
                  setDemoPresetQuickFlags((p) => ({ ...p, reasoning: next })),
              },
              {
                id: 'inline-media',
                icon: 'image',
                label: 'Send Inline Media',
                active: demoPresetQuickFlags.inlineMedia,
                onToggle: (next) =>
                  setDemoPresetQuickFlags((p) => ({ ...p, inlineMedia: next })),
              },
              {
                id: 'streaming',
                icon: 'bolt',
                label: 'Streaming',
                active: demoPresetQuickFlags.streaming,
                onToggle: (next) =>
                  setDemoPresetQuickFlags((p) => ({ ...p, streaming: next })),
              },
            ]}
          />
          <span className="bb-caption-text">
            Active:{' '}
            {Object.entries(demoPresetQuickFlags)
              .filter(([, v]) => v && v !== 'off')
              .map(([k]) => k)
              .join(', ') || 'none'}
          </span>
        </div>
      </FolderCard>

      <FolderCard
        title="CharacterBindingBar & CharacterLinkActionButton (Preset ↔ Character Bindings)"
        subtitle="M3 circular row-tail link button (with +N badge) and tonal bound-characters chip strip"
        icon="link"
        defaultOpen
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingTop: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span className="bb-caption-text">Row-tail badges:</span>
            <CharacterLinkActionButton
              targetLabel="Prose Engine v3"
              linkedCharacters={demoBindCharacters.filter((s) =>
                demoBoundAvatars.includes(s.avatar),
              )}
              activeCharacter={demoBindCharacters[0]}
              onToggleActiveCharacter={(next) =>
                setDemoBoundAvatars((prev) =>
                  next
                    ? Array.from(new Set([...prev, 'elowen.png']))
                    : prev.filter((x) => x !== 'elowen.png'),
                )
              }
            />
            <CharacterLinkActionButton
              targetLabel="Unbound Preset"
              linkedCharacters={[]}
              activeCharacter={demoBindCharacters[0]}
              onToggleActiveCharacter={() =>
                pushSandboxToast({
                  variant: 'info',
                  message: 'Toggled character link from row action button',
                })
              }
            />
          </div>

          <CharacterBindingBar
            defaultOpen
            entityName="NexusTavern Prose v3"
            description=""
            showAvatarStack
            linkedCharacters={demoBindCharacters.filter((s) =>
              demoBoundAvatars.includes(s.avatar),
            )}
            availableCharacters={demoBindCharacters}
            activeCharacter={demoBindCharacters[0]}
            onBindCharacter={(av) =>
              setDemoBoundAvatars((prev) => Array.from(new Set([...prev, av])))
            }
            onUnbindCharacter={(av) =>
              setDemoBoundAvatars((prev) => prev.filter((x) => x !== av))
            }
            onUnbindAll={() => setDemoBoundAvatars([])}
            onSelectCharacter={(av) =>
              pushSandboxToast({
                variant: 'info',
                message: `Selected bound character: ${av}`,
              })
            }
          />
        </div>
      </FolderCard>

      <FolderCard
        title="Smart Notification Toasts (TopBar & Composer Overlay M3 Solid Sheet)"
        subtitle="Supports placement='top' and placement='composer' (floating directly above send-form); hover to pause & refill timer"
        icon="info"
        defaultOpen
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingTop: 8 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <Button
              variant="b1"
              size="sm"
              icon="errorCircle"
              onClick={() =>
                pushSandboxToast({
                  variant: 'error',
                  message:
                    'pestcore.org: Proxy is unavailable, please try again later.',
                  actionLabel: 'Retry',
                  actionIcon: 'refresh',
                  onAction: () => pushSandboxToast({ variant: 'info', message: 'Retrying request...' }),
                })
              }
            >
              Trigger Proxy Offline
            </Button>
            <Button
              variant="b1"
              size="sm"
              icon="errorCircle"
              onClick={() =>
                pushSandboxToast({
                  variant: 'error',
                  message:
                    'pestcore.org (429): Rate limit reached on upstream worker pool. Wait a few seconds before retrying.',
                  actionLabel: 'Retry',
                  actionIcon: 'refresh',
                  onAction: () => pushSandboxToast({ variant: 'info', message: 'Retrying request...' }),
                })
              }
            >
              Trigger 429 Error
            </Button>
            <Button
              variant="b1"
              size="sm"
              icon="check"
              onClick={() =>
                pushSandboxToast({
                  variant: 'success',
                  message: 'Saved character card "Elowen Vane"',
                })
              }
            >
              Trigger Save Toast
            </Button>
          </div>
          <ToastStack toasts={sandboxToasts} onDismiss={dismissSandboxToast} inline />
        </div>
      </FolderCard>

      <FolderCard
        title="Brand Logo, M3 Progress Indicators, Tonal Skeletons & Atmospheric Splash"
        subtitle="Reusable loading & boot primitives across splash screen, chat stream, character sheets, and lists"
        icon="refresh"
        defaultOpen
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18, paddingTop: 8 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 16 }}>
            <BrandLogo size={28} />
            <BrandLogo size={38} tone="primary" />
            <BrandLogo size={42} badge pulse />
            <div style={{ width: 1, height: 32, background: 'var(--md-sys-color-outline-variant)' }} />
            <ProgressIndicator variant="circular" size="xs" />
            <ProgressIndicator variant="circular" size="sm" />
            <ProgressIndicator variant="circular" size="md" />
            <ProgressIndicator variant="circular" size="lg" value={demoProgress} />
            <Button
              variant="b1"
              size="sm"
              emphasis="filled"
              onClick={() => setSplashOverlayPreview(true)}
            >
              Preview Fullscreen Splash
            </Button>
          </div>

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-around',
              gap: 24,
              padding: '20px 18px',
              borderRadius: 'var(--md-sys-shape-corner-lg, 20px)',
              background:
                'radial-gradient(circle at 50% 42%, color-mix(in srgb, var(--md-sys-color-primary) 15%, var(--md-sys-color-background)) 0%, var(--md-sys-color-background) 68%)',
              border: '1px solid var(--md-sys-color-outline-variant)',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
              <BrandLogo size={145} shimmerFill progress={demoProgress} />
              <span
                style={{
                  fontFamily: 'var(--bb-font-mono)',
                  fontSize: 'var(--bb-caption-size, 11px)',
                  color: 'var(--md-sys-color-on-surface-muted)',
                }}
              >
                {`Determinate Vessel (${demoProgress}%) · 145px`}
              </span>
              <div style={{ display: 'flex', gap: 6 }}>
                {[0, 35, 68, 100].map((pct) => (
                  <Button
                    key={pct}
                    variant="b4"
                    size="xs"
                    emphasis={demoProgress === pct ? 'tonal' : 'outlined'}
                    onClick={() => setDemoProgress(pct)}
                  >
                    {`${pct}%`}
                  </Button>
                ))}
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
              <BrandLogo size={145} shimmerFill />
              <span
                style={{
                  fontFamily: 'var(--bb-font-mono)',
                  fontSize: 'var(--bb-caption-size, 11px)',
                  color: 'var(--md-sys-color-on-surface-muted)',
                }}
              >
                Indeterminate Celestial Wave · 145px
              </span>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: 18,
              padding: '10px 14px',
              borderRadius: 'var(--bb-control-radius, 8px)',
              background: 'var(--md-sys-color-surface-container)',
              border: '1px solid var(--bb-page-border, var(--md-sys-color-outline-variant))',
            }}
          >
            <TypingDots label="Waiting for response…" />
            <div style={{ width: 1, height: 22, background: 'var(--md-sys-color-outline-variant)' }} />
            <TypingDots size="sm" tone="muted" label="Compact muted" />
            <div style={{ width: 1, height: 22, background: 'var(--md-sys-color-outline-variant)' }} />
            <span
              style={{
                fontFamily: 'var(--bb-font-body)',
                fontSize: 'var(--bb-body-size, 14px)',
                color: 'var(--md-sys-color-on-surface)',
                lineHeight: 1.45,
              }}
            >
              *The lantern flickered just before she spoke—*
              <TypingDots inline ariaLabel="Stream paused, waiting for next tokens" />
            </span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14 }}>
            <ProgressIndicator
              variant="linear"
              size="md"
              label="Indeterminate M3 Linear Progress"
            />
            <ProgressIndicator
              variant="linear"
              size="lg"
              value={demoProgress}
              label="Determinate Boot Stage"
              showValue
            />
          </div>

          <div
            style={{
              position: 'relative',
              overflow: 'hidden',
              padding: '12px 14px',
              borderRadius: 'var(--bb-control-radius, 8px)',
              border: '1px solid var(--md-sys-color-outline-variant)',
              background: 'var(--md-sys-color-surface-container-low)',
              fontSize: 'var(--bb-caption-size)',
              color: 'var(--md-sys-color-on-surface-variant)',
            }}
          >
            <ProgressIndicator variant="linear" size="sm" overlay="top" ariaLabel="Overlay loading preview" />
            Zero-layout-shift M3 overlay progress bar (`overlay=&quot;top&quot;`) — floats over container edge without pushing content.
          </div>

          <Slider
            label="Determinate Progress Preview"
            min={0}
            max={100}
            step={1}
            value={demoProgress}
            onChange={setDemoProgress}
          />

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 'var(--bb-chat-column-max, 784px)' }}>
            <SkeletonMessage isUser={false} dimmed lines={3} />
            <SkeletonMessage isUser={true} lines={2} />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 12 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <SkeletonListRow avatarVariant="portrait" />
              <SkeletonListRow avatarVariant="portrait" />
            </div>
            <SkeletonTimelineGroup branches={2} />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(96px, 1fr))', gap: 10, maxWidth: 440 }}>
            <Skeleton variant="card" />
            <Skeleton variant="card" />
            <Skeleton variant="card" />
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
            <Badge variant="tonal" size="xs">Active XS</Badge>
            <Badge counter variant="saved" size="xs" mono>-4.6k tok</Badge>
            <Badge variant="warning" size="xs">Slow</Badge>
            <Badge counter variant="danger" size="xs" mono>+2 new</Badge>
            <Badge variant="tonal" mono>0.7.0-beta</Badge>
            <Badge variant="neutral">Neutral Pill</Badge>
            <Badge variant="outlined" icon="tags">Outlined</Badge>
            <Badge variant="danger" icon="trash">Danger</Badge>
            <Badge variant="tonal" size="md" icon="sparkles">M3 Badge MD</Badge>
          </div>

          <SplashScreen
            inline
            progress={demoProgress}
            stepLabel="Stage 2 / 3 · Loading characters & personas"
          />
        </div>
      </FolderCard>

      <FolderCard
        title="M3 Emoji Picker (Full Unicode 15.1 Catalog, Search & Mobile Keyboard Dock)"
        subtitle="1,898 emojis across standard categories with instant search, recent history & Discord-style mobile tray"
        badge={sandboxEmoji || 'None'}
        defaultOpen
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: 16 }}>
          <EmojiPicker
            inline
            selectedEmoji={sandboxEmoji}
            allowClear={Boolean(sandboxEmoji)}
            onClear={() => setSandboxEmoji('')}
            onSelect={(em) => setSandboxEmoji(em)}
          />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Button
                ref={sandboxEmojiBtnRef}
                variant="b1"
                emphasis="tonal"
                icon="smile"
                active={sandboxEmojiPopoverOpen}
                onClick={() => setSandboxEmojiPopoverOpen((v) => !v)}
              >
                {`Open Popover (${sandboxEmoji || 'None'})`}
              </Button>
              <EmojiPicker
                open={sandboxEmojiPopoverOpen}
                onOpenChange={setSandboxEmojiPopoverOpen}
                anchorRef={sandboxEmojiBtnRef}
                selectedEmoji={sandboxEmoji}
                allowClear={Boolean(sandboxEmoji)}
                closeOnSelect
                onClear={() => setSandboxEmoji('')}
                onSelect={(em) => setSandboxEmoji(em)}
              />
            </div>
            <span className="bb-caption-text" style={{ maxWidth: 280 }}>
              Desktop opens a Pure M3 Solid Sheet popover; on mobile viewports (&le;768px) it docks at the bottom in place of the OS keyboard.
            </span>
          </div>
        </div>
      </FolderCard>

      <FolderCard
        title="M3 Attachment Tray & Lightbox (Hover Remove & Click-to-Expand)"
        subtitle="Image thumbnails & file cards with hover cross button and full M3 image/text preview lightbox"
        badge={`${sandboxAttachments.length} attached`}
        defaultOpen
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <input
            ref={sandboxFileInputRef}
            type="file"
            multiple
            hidden
            onChange={async (e) => {
              const files = Array.from(e.target.files || []);
              e.target.value = '';
              if (files.length === 0) return;
              const drafts = (await Promise.all(files.map((f) => createAttachmentDraft(f)))).filter(
                Boolean,
              );
              setSandboxAttachments((prev) => [...prev, ...drafts]);
            }}
          />
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
            <Button
              variant="b1"
              size="sm"
              emphasis="tonal"
              icon="paperclip"
              onClick={() => sandboxFileInputRef.current?.click()}
            >
              Attach Files
            </Button>
            <Button
              variant="b2"
              size="sm"
              icon="refresh"
              onClick={() => setSandboxAttachments(INITIAL_DEMO_ATTACHMENTS)}
            >
              Reset Demo Attachments
            </Button>
            <span className="bb-caption-text">
              Hover any card to reveal the &times; button, or click a card to open the M3 Lightbox.
            </span>
          </div>
          {sandboxAttachments.length > 0 ? (
            <AttachmentTray
              standalone
              items={sandboxAttachments}
              onRemove={(id) =>
                setSandboxAttachments((prev) => prev.filter((item) => item.id !== id))
              }
            />
          ) : (
            <span className="bb-caption-text">
              All demo attachments removed — click &ldquo;Attach Files&rdquo; or &ldquo;Reset Demo Attachments&rdquo;.
            </span>
          )}
        </div>
      </FolderCard>

      <FolderCard
        title="M3 Floating Capsule Palettes (FloatingPalette)"
        subtitle="Reusable capsule toolbars & steppers with 1:1 circular icon buttons and capsule text pills"
        icon="timeline"
        defaultOpen
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, paddingTop: 4 }}>
          <FloatingPalette ariaLabel="Demo Canvas Palette">
            <FloatingPaletteButton icon="zoomOut" title="Zoom out" ariaLabel="Zoom out" />
            <FloatingPaletteButton mono title="Reset zoom">100%</FloatingPaletteButton>
            <FloatingPaletteButton icon="zoomIn" title="Zoom in" ariaLabel="Zoom in" />
            <FloatingPaletteDivider />
            <FloatingPaletteButton icon="expand" title="Fit all" ariaLabel="Fit all" />
            <FloatingPaletteButton icon="grid" active title="Grid enabled" ariaLabel="Toggle grid" />
            <FloatingPaletteButton icon="crosshairs" title="Focus current" ariaLabel="Focus current" />
          </FloatingPalette>

          <FloatingPalette role="navigation" ariaLabel="Demo Stepper Palette">
            <FloatingPaletteButton icon="chevronLeft" title="Previous">Prev</FloatingPaletteButton>
            <FloatingPaletteReadout>2 / 5</FloatingPaletteReadout>
            <FloatingPaletteButton iconRight="chevronRight" title="Next">Next</FloatingPaletteButton>
          </FloatingPalette>
        </div>
      </FolderCard>

      <FolderCard
        title="M3 Horizontal Chip Scroll Strip (ChipScrollStrip)"
        subtitle="Auto-detects horizontal overflow and reveals floating circular M3 chevron controls with soft surface fade"
        icon="sliders"
        defaultOpen
      >
        <div style={{ maxWidth: 380, paddingTop: 4 }}>
          <ChipScrollStrip fadeBg="var(--bb-page-card-bg)" ariaLabel="Demo overflowing filter chips">
            {[
              'All (48)',
              'Pinned ★',
              'Claude',
              'Gemini',
              'DeepSeek',
              'GPT',
              'Grok',
              'Mistral',
              'Llama',
              'Qwen',
            ].map((label, idx) => (
              <TagChip key={label} label={label} state={idx === 0 ? 'include' : 'neutral'} />
            ))}
          </ChipScrollStrip>
        </div>
      </FolderCard>

      <FolderCard
        title="AmbientStageLights (M3 Atmospheric Stage Glow Atom)"
        subtitle="Low-power dithered WebGL / 2D chamber lights (Velvet Aura, Soft Bokeh & Fireflies) with zero 8-bit banding"
        icon="sparkles"
        defaultOpen
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxWidth: 560 }}>
          <div
            style={{
              position: 'relative',
              height: 184,
              borderRadius: 'var(--md-sys-shape-corner-md, 16px)',
              border: '1px solid var(--bb-page-border-mid)',
              overflow: 'hidden',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <AmbientStageLights
              enabled
              lightStyle={demoAmbientStyle}
              resolution={demoAmbientResolution}
              intensity={demoAmbientIntensity / 100}
              speed={(demoAmbientSpeed / 100) * 1.1}
              scale={demoAmbientScale / 100}
            />
            <div
              style={{
                position: 'relative',
                zIndex: 2,
                padding: '12px 16px',
                borderRadius: 'var(--bb-control-radius, 8px)',
                background: 'color-mix(in srgb, var(--bb-page-card-bg) 78%, transparent)',
                border: '1px solid var(--bb-page-border)',
                maxWidth: 360,
                textAlign: 'center',
                fontSize: 12.5,
                color: 'var(--bb-ink-main)',
              }}
            >
              &ldquo;The chamber lanterns breathe softly behind translucent M3 surfaces without washing out narrative prose.&rdquo;
            </div>
          </div>

          <div>
            <Dropdown
              label="Light Mood"
              searchable={false}
              allowStars={false}
              value={demoAmbientStyle}
              onChange={setDemoAmbientStyle}
              options={[
                { value: 'aura', label: 'Velvet Aura' },
                { value: 'bokeh', label: 'Soft Bokeh' },
                { value: 'fireflies', label: 'Fireflies' },
                { value: 'psp', label: 'Waves' },
              ]}
            />
          </div>

          <Dropdown
            label="Render Resolution"
            searchable={false}
            allowStars={false}
            value={demoAmbientResolution}
            onChange={setDemoAmbientResolution}
            options={AMBIENT_RESOLUTION_OPTIONS}
          />
          <Slider
            label="Glow Intensity"
            value={demoAmbientIntensity}
            min={5}
            max={100}
            defaultValue={42}
            unit="%"
            onChange={setDemoAmbientIntensity}
          />
          <Slider
            label="Flow Speed"
            value={demoAmbientSpeed}
            min={0}
            max={100}
            defaultValue={55}
            unit="%"
            onChange={setDemoAmbientSpeed}
          />
          <Slider
            label="Light Diffusion Scale"
            value={demoAmbientScale}
            min={50}
            max={180}
            defaultValue={100}
            unit="%"
            onChange={setDemoAmbientScale}
          />
        </div>
      </FolderCard>

      <FolderCard
        title="M3 Customization Controls (PaletteStrip, TextColorCard, PatternTileCard & ThemePresetCard)"
        subtitle="Solid M3 HSV Color Picker popover (desktop) / Bottom Sheet (mobile), Derived Palette Strip, RP prose cards & JRPG pattern tiles"
        icon="palette"
        defaultOpen
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 520 }}>
          <ColorField
            label="Primary Surface Seed"
            description="Base tonal seed for M3 container hierarchy"
            value={demoPrimaryColor}
            defaultValue="#6D6D83"
            onChange={setDemoPrimaryColor}
          />
          <ColorField
            label="Spoken Dialogue Quotes"
            description="Automatically tracks active M3 accent unless customized"
            value={demoQuoteColor}
            autoValue="#A9B7EC"
            isAuto={demoQuoteAuto}
            onToggleAuto={setDemoQuoteAuto}
            onChange={setDemoQuoteColor}
          />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, paddingTop: 4 }}>
            <ColorField
              variant="compact"
              label="Inline Code Surface (with Alpha)"
              value={demoCodeBgColor}
              alpha={demoCodeBgAlpha}
              onChange={setDemoCodeBgColor}
              onAlphaChange={setDemoCodeBgAlpha}
            />
          </div>

          <PaletteStrip
            label="Derived Palette Strip"
            hint="Click any swatch to override"
            slots={[
              { key: 'bg', shortLabel: 'Bg', label: 'Deep Background', hint: 'Main workspace surface', autoValue: '#111115' },
              { key: 'panel', shortLabel: 'Panel', label: 'Tome Surfaces', hint: 'Side tomes & headers', autoValue: '#16161C' },
              { key: 'card', shortLabel: 'Card', label: 'Card Surfaces', hint: 'Messages & wells', autoValue: '#1E1E26' },
              { key: 'border', shortLabel: 'Border', label: 'Borders & Muted Ink', hint: 'Outlines & dividers', autoValue: '#3B3B48' },
              { key: 'accent', shortLabel: 'Accent', label: 'Primary Accent', hint: 'Active controls & quotes', autoValue: '#6575B3' },
              { key: 'accent2', shortLabel: 'Accent 2', label: 'Secondary Accent', hint: 'Active borders & rings', autoValue: '#8294C4' },
              { key: 'text', shortLabel: 'Text', label: 'Interface Ink', hint: 'Primary UI labels', autoValue: '#ECECF4' },
            ].map((s) => ({
              ...s,
              value: demoStripOverrides[s.key] || s.autoValue,
              isOverridden: Boolean(demoStripOverrides[s.key]),
            }))}
            onSlotChange={(slotKey, hex) =>
              setDemoStripOverrides((prev) => ({ ...prev, [slotKey]: hex }))
            }
            onSlotReset={(slotKey) =>
              setDemoStripOverrides((prev) => {
                const next = { ...prev };
                delete next[slotKey];
                return next;
              })
            }
            onResetAll={() => setDemoStripOverrides({})}
          />

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
              gap: 8,
              paddingTop: 4,
            }}
          >
            <TextColorCard
              title="Spoken Quotes"
              hint='Dialogue inside "..."'
              isAuto={demoQuoteAuto}
              onToggleAuto={setDemoQuoteAuto}
              value={demoQuoteColor}
              autoValue="#A9B7EC"
              onChange={setDemoQuoteColor}
            >
              <span style={{ color: demoQuoteAuto ? '#A9B7EC' : demoQuoteColor, fontWeight: 450 }}>
                &quot;Stay close tonight.&quot;
              </span>
            </TextColorCard>
            <TextColorCard
              title="Italic Actions"
              hint="Narrative actions (*...*)"
              isAuto
              onToggleAuto={() => {}}
              value="#B8B8CE"
              autoValue="#B8B8CE"
              onChange={() => {}}
            >
              <em style={{ color: '#B8B8CE', fontStyle: 'italic' }}>
                *She lowered her lantern.*
              </em>
            </TextColorCard>
            <TextColorCard
              type="pair"
              fullSpan
              title="Inline Code"
              subtitle="Text, background & opacity of `inline` spans"
              isAuto={false}
              onToggleAuto={() => {}}
              value="#DCE2FF"
              autoValue="#DCE2FF"
              bgValue={demoCodeBgColor}
              autoBgValue="#2B3354"
              bgOpacity={Math.round(demoCodeBgAlpha * 100)}
              onChange={() => {}}
              onBgChange={setDemoCodeBgColor}
              onBgOpacityChange={(pct) => setDemoCodeBgAlpha(Number((pct / 100).toFixed(2)))}
            >
              <code
                style={{
                  padding: '2px 6px',
                  borderRadius: 'var(--bb-shape-radius-6)',
                  border: '1px solid var(--bb-page-border-mid)',
                  fontFamily: 'var(--bb-font-mono)',
                  color: '#DCE2FF',
                  backgroundColor: demoCodeBgColor,
                }}
              >
                seal_integrity: 94%
              </code>
            </TextColorCard>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))',
              gap: 8,
              paddingTop: 6,
            }}
          >
            {[
              {
                id: 'indigo-slate',
                name: 'Indigo Slate',
                subtitle: 'Dark · Two-Color',
                themeMode: 'dark',
                isDefault: true,
                previewColors: ['#131317', '#1E1E25', '#6D6D83', '#6575B3'],
              },
              {
                id: 'bronze-tome',
                name: 'Bronze Tome',
                subtitle: 'Dark · Monochrome',
                themeMode: 'dark',
                previewColors: ['#141210', '#1F1B18', '#7D7162', '#C9975B'],
              },
              {
                id: 'ivory-grimoire',
                name: 'Ivory Grimoire',
                subtitle: 'Light · Two-Color',
                themeMode: 'light',
                previewColors: ['#F6F1E7', '#EDE3D2', '#B08248', '#7A5629'],
                menuItems: [
                  { id: 'dup', label: 'Duplicate Preset', icon: 'copy', onClick: () => {} },
                  { id: 'exp', label: 'Export JSON', icon: 'fileExport', onClick: () => {} },
                ],
              },
            ].map((preset) => (
              <ThemePresetCard
                key={preset.id}
                name={preset.name}
                subtitle={preset.subtitle}
                themeMode={preset.themeMode}
                isDefault={preset.isDefault}
                previewColors={preset.previewColors}
                active={demoActivePresetId === preset.id}
                menuItems={preset.menuItems}
                onSelect={() => setDemoActivePresetId(preset.id)}
              />
            ))}
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
              gap: 8,
              paddingTop: 4,
            }}
          >
            {[
              {
                id: 'astral-stars',
                name: 'Astral Grimoire',
                subtitle: 'Four-pointed sparks and constellation rings',
                svg: `<svg xmlns='http://www.w3.org/2000/svg' width='48' height='48' viewBox='0 0 48 48' fill='none'><rect x='1' y='1' width='46' height='46' stroke='#ECECF4' stroke-width='0.65' stroke-opacity='0.22'/><circle cx='24' cy='24' r='12' stroke='#ECECF4' stroke-width='0.85' stroke-opacity='0.3' stroke-dasharray='2 3'/><path d='M24 14 Q24 24 34 24 Q24 24 24 34 Q24 24 14 24 Q24 24 24 14 Z' fill='#6575B3' fill-opacity='0.4' stroke='#6575B3' stroke-width='0.65' stroke-opacity='0.58'/></svg>`,
              },
              {
                id: 'charmed-diamonds',
                name: 'Charmed Diamonds',
                subtitle: 'Tender little hearts centered within dim diamonds',
                svg: `<svg xmlns='http://www.w3.org/2000/svg' width='48' height='48' viewBox='0 0 48 48' fill='none'><path d='M24 5.5 L42.5 24 L24 42.5 L5.5 24 Z' stroke='#ECECF4' stroke-width='1' stroke-opacity='0.36'/><path d='M0 5 C-3.2 2.2 -5 0.4 -5 -2 C-5 -4.2 -3.4 -5.5 -1.8 -5.5 C-0.7 -5.5 0 -4.7 0 -3.8 C0 -4.7 0.7 -5.5 1.8 -5.5 C3.4 -5.5 5 -4.2 5 -2 C5 0.4 3.2 2.2 0 5 Z' transform='translate(24 24.4) scale(1.6)' fill='#6575B3' fill-opacity='0.34' stroke='#6575B3' stroke-width='0.65' stroke-opacity='0.56'/></svg>`,
              },
            ].map((pat) => (
              <PatternTileCard
                key={pat.id}
                name={pat.name}
                patternDataUri={`url("data:image/svg+xml,${encodeURIComponent(pat.svg)}")`}
                patternSize="30px 30px"
                surfaceBg="#111115"
                active={demoPatternId === pat.id}
                onSelect={() => setDemoPatternId(pat.id)}
              />
            ))}
          </div>
        </div>
      </FolderCard>

      <FolderCard
        title="Contextual Sub-Screen Navigation, ViewTransitionStage & Solid Popover (Step A0)"
        subtitle="PanelScreenHeader, ModuleNavCard, ViewTransitionStage (M3 Shared Axis & Tab Fade) & PopoverSheet"
        icon="puzzle"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <ViewTransitionStage
            viewKey={demoDrillScreen || 'hub'}
            depth={demoDrillScreen ? 1 : 0}
          >
            {demoDrillScreen ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <PanelScreenHeader
                  title={demoDrillScreen === 'recap' ? 'Message Recap' : 'Refusal Catcher'}
                  icon={demoDrillScreen === 'recap' ? 'scissors' : 'shieldAlert'}
                  subtitle="← Plugins · Focused tool sub-screen (M3 Shared Axis X)"
                  backLabel="Back to Plugins"
                  onBack={() => setDemoDrillScreen(null)}
                />
                <div className="bb-caption-text">
                  Active sub-screen content animates in from the right (+12px) on drill-down and returns from the left (-12px) when navigating back.
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <ModuleNavCard
                  icon="scissors"
                  title="Message Recap"
                  badge="-1.4k tok"
                  badgeTone="saved"
                  subtitle="Compressing older history at Depth ≥ 4 (Click to drill down)"
                  toggleChecked={streamingEnabled}
                  onToggleChange={setStreamingEnabled}
                  onClick={() => setDemoDrillScreen('recap')}
                />
                <ModuleNavCard
                  icon="shieldAlert"
                  title="Refusal Catcher"
                  badge={promptCacheEnabled ? '14 phrases' : 'Off'}
                  badgeTone={promptCacheEnabled ? 'active' : 'neutral'}
                  subtitle="Detects canned AI refusals and retries or redirects (Click to drill down)"
                  toggleChecked={promptCacheEnabled}
                  onToggleChange={setPromptCacheEnabled}
                  onClick={() => setDemoDrillScreen('refusal')}
                />
              </div>
            )}
          </ViewTransitionStage>

          <div style={{ paddingInline: 12, '--bb-divider-inset': '12px' }}>
            <PanelScreenHeader
              title="Characters"
              count={24}
              variant="page"
              fullBleed
              actions={
                <Button variant="b1" size="sm" emphasis="filled" icon="plus"
                  onClick={() => pushSandboxToast({ message: 'Create character', tone: 'info' })}>
                  New
                </Button>
              }
            />
          </div>

          <PanelScreenHeader
            title="Regex Studio"
            icon="regex"
            subtitle="← Plugins · Focused tool sub-screen"
            backLabel="Back to Plugins"
            onBack={() =>
              pushSandboxToast({ message: 'Returned to Plugins hub', tone: 'info' })
            }
            actions={
              <PopoverSheet icon="sliders" title="View & Sort" width={264}>
                <div className="bb-popover-sheet__section">
                  <div className="bb-popover-sheet__label">
                    <span>Layout</span>
                  </div>
                  <ToggleGroup
                    size="sm"
                    value={galleryAspect}
                    onChange={setGalleryAspect}
                    options={[
                      { value: 'portrait', icon: 'aspectPortrait', label: '2:3' },
                      { value: 'square', icon: 'aspectSquare', label: '1:1' },
                    ]}
                  />
                </div>
                <div className="bb-popover-sheet__section">
                  <div className="bb-popover-sheet__label">
                    <span>Sort By</span>
                  </div>
                  <ToggleGroup
                    size="sm"
                    columns={2}
                    value={gallerySort}
                    onChange={setGallerySort}
                    options={[
                      { value: 'messages', label: 'Latest Messages' },
                      { value: 'added', label: 'Recently Added' },
                      { value: 'az', label: 'A–Z' },
                      { value: 'za', label: 'Z–A' },
                    ]}
                  />
                </div>
              </PopoverSheet>
            }
          />

          <SettingsGroup title="M3 Tonal Settings Groups, Row Sliders & Expanders">
            <Slider
              variant="row"
              label="Global Font Scale"
              description="Single-label M3 row slider without nested box clutter"
              value={100}
              min={75}
              max={135}
              defaultValue={100}
              unit="%"
              onChange={() => {}}
            />
            <SettingsCard
              title="Low-GPU Compositing Mode"
              description="Disables frosted backdrop blur and heavy shaders for smoother battery life"
              checked={tileChecked}
              onToggle={setTileChecked}
            />
            <SettingsExpander
              title="Ephemeral Prompt Caching"
              description="Anthropic & OpenRouter token saver with rolling history breakpoints"
              checked={promptCacheEnabled}
              onToggle={setPromptCacheEnabled}
            >
              <SettingsSubRow
                title="Cache System & Character Prefix"
                description="Pin static character instructions in upstream KV cache"
                checked={streamingEnabled}
                onToggle={setStreamingEnabled}
              />
            </SettingsExpander>
          </SettingsGroup>

          <SettingsGroup title="M3 StageBackdrop & BackgroundTileCard (16:9 Gallery Tiles)" padded>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))',
                gap: 8,
              }}
            >
              <BackgroundTileCard
                title="Tavern Lanterns"
                subtitle="JPG · 1920×1080"
                imageUrl="data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='640' height='360'><defs><linearGradient id='t' x1='0' y1='0' x2='1' y2='1'><stop offset='0%' stop-color='%23231c2e'/><stop offset='100%' stop-color='%236b4d38'/></linearGradient></defs><rect width='640' height='360' fill='url(%23t)'/><circle cx='490' cy='110' r='54' fill='%23f5bf6b' opacity='0.82'/></svg>"
                hasCustomFraming
                linkedCount={2}
                isBoundToActive
                active={demoSelectedBgTile === 'tavern'}
                onSelect={() => setDemoSelectedBgTile('tavern')}
                onOpenFraming={() =>
                  pushSandboxToast({ variant: 'info', message: 'Opened non-destructive framing modal' })
                }
                menuItems={[
                  { id: 'rename', label: 'Rename', icon: 'edit', onClick: () => {} },
                  { id: 'delete', label: 'Delete', icon: 'trash', danger: true, onClick: () => {} },
                ]}
              />
              <BackgroundTileCard
                title="Rainy Neon Alley"
                subtitle="Animated Loop"
                imageUrl="data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='640' height='360'><defs><linearGradient id='n' x1='0' y1='0' x2='1' y2='1'><stop offset='0%' stop-color='%23121a30'/><stop offset='100%' stop-color='%234b65b3'/></linearGradient></defs><rect width='640' height='360' fill='url(%23n)'/><circle cx='180' cy='210' r='68' fill='%238294c4' opacity='0.55'/></svg>"
                isGif
                gifAnimated
                active={demoSelectedBgTile === 'rain'}
                onSelect={() => setDemoSelectedBgTile('rain')}
                onOpenFraming={() =>
                  pushSandboxToast({ variant: 'info', message: 'Opened GIF non-destructive framing' })
                }
              />
            </div>
            <div
              style={{
                position: 'relative',
                height: 74,
                marginTop: 10,
                borderRadius: 'var(--bb-control-radius, 8px)',
                overflow: 'hidden',
                border: '1px solid var(--bb-page-border-subtle)',
              }}
            >
              <StageBackdrop
                mode="image"
                src="data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='640' height='360'><defs><linearGradient id='s' x1='0' y1='0' x2='1' y2='1'><stop offset='0%' stop-color='%23202642'/><stop offset='100%' stop-color='%237a526e'/></linearGradient></defs><rect width='640' height='360' fill='url(%23s)'/><circle cx='320' cy='180' r='80' fill='%23dce2ff' opacity='0.45'/></svg>"
                blurPx={6}
                overlayColor="#6575B3"
                overlayOpacity={24}
                overlayBlendMode="soft-light"
                gradientCss={buildBackdropGradientCss(demoBgGradient)}
                gradientOpacity={demoBgGradient.opacity}
                gradientBlendMode={demoBgGradient.blendMode}
                dimOpacity={18}
              />
            </div>
            <div style={{ marginTop: 12 }}>
              <GradientStopsEditor
                value={demoBgGradient}
                onChange={setDemoBgGradient}
              />
            </div>
          </SettingsGroup>

          <SettingsGroup title="M3 CornerResizeHandle (Floating Minimap & Card Grip)" padded>
            <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '4px 0' }}>
              <div
                style={{
                  position: 'relative',
                  width: `${demoCornerBox.width}px`,
                  height: `${demoCornerBox.height}px`,
                  borderRadius: 'var(--bb-control-radius, 8px)',
                  border: '1px solid var(--bb-page-border-subtle)',
                  background: 'var(--bb-sheet-bg)',
                  boxShadow: 'var(--md-sys-elevation-2)',
                  padding: '8px 12px 8px 18px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                }}
              >
                <CornerResizeHandle
                  corner="top-left"
                  width={demoCornerBox.width}
                  height={demoCornerBox.height}
                  minWidth={176}
                  maxWidth={420}
                  minHeight={84}
                  maxHeight={240}
                  onResize={setDemoCornerBox}
                  onReset={() => setDemoCornerBox({ width: 224, height: 112 })}
                />
                <span className="bb-caption-text" style={{ fontWeight: 600 }}>
                  Drag top-left grip (or double-click to reset)
                </span>
                  <span className="bb-caption-text" style={{ fontFamily: 'var(--bb-font-mono)' }}>
                    {demoCornerBox.width} × {demoCornerBox.height} px
                  </span>
                </div>
              </div>
          </SettingsGroup>

          <SettingsGroup
            title="M3 FloatingPortraitCard (Draggable & Proportional Corner Resize)"
            padded
          >
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap' }}>
              <FloatingPortraitCard
                open
                inline
                defaultWidth={172}
                alt="Demo Portrait"
                fallbackText="NH"
                src="data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='400' height='600' viewBox='0 0 400 600'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0%' stop-color='%232b3354'/><stop offset='55%' stop-color='%236575b3'/><stop offset='100%' stop-color='%231a1a24'/></linearGradient></defs><rect width='400' height='600' fill='url(%23g)'/><circle cx='200' cy='210' r='82' fill='rgba(255,255,255,0.14)'/><text x='200' y='520' fill='rgba(255,255,255,0.85)' font-family='serif' font-size='26' text-anchor='middle'>2:3 Portrait Card</text></svg>"
              />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <span className="bb-caption-text">
                  Test live free-floating overlay mode (drag anywhere on screen, resize bottom corners, close via ×):
                </span>
                <div>
                  <Button
                    variant="b1"
                    size="sm"
                    emphasis={demoFloatingPortraitOpen ? 'tonal' : 'filled'}
                    icon={demoFloatingPortraitOpen ? 'close' : 'expand'}
                    onClick={() => setDemoFloatingPortraitOpen((v) => !v)}
                  >
                    {demoFloatingPortraitOpen ? 'Close Floating Card' : 'Spawn Floating Portrait'}
                  </Button>
                </div>
              </div>
            </div>
            <FloatingPortraitCard
              open={demoFloatingPortraitOpen}
              alt="Floating Demo Portrait"
              fallbackText="NH"
              onClose={() => setDemoFloatingPortraitOpen(false)}
              src="data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='600' height='900' viewBox='0 0 600 900'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0%' stop-color='%232b3354'/><stop offset='55%' stop-color='%236575b3'/><stop offset='100%' stop-color='%231a1a24'/></linearGradient></defs><rect width='600' height='900' fill='url(%23g)'/><circle cx='300' cy='315' r='124' fill='rgba(255,255,255,0.16)'/><text x='300' y='780' fill='rgba(255,255,255,0.9)' font-family='serif' font-size='36' text-anchor='middle'>Nexus High</text></svg>"
            />
          </SettingsGroup>
        </div>
      </FolderCard>

      <FolderCard
        title="Lorebook & Trigger Primitives (KeywordChipInput + LoreEntryRow)"
        subtitle="M3 progressive-disclosure molecules for World Info keyword authoring and clean 2-line entry lists"
        icon="bookAtlas"
        defaultOpen
      >
        <LoreRetrievalPreview budgetTokens={100} totalTokens={24} constantTokens={8} mode="retrieval"
          activatedEntries={[{ uid: 1, book: 'UI-kit synthetic fixture', title: 'Example selection', mechanism: 'bm25',
            score: 1.2, tokens: 24, admittedBy: 'broad', passages: [{ passageId: 'demo', facets: { facts: 0.8 }, tokens: 24 }] }]}
          skippedEntries={[{ uid: 2, book: 'UI-kit synthetic fixture', title: 'Example rejection', reason: 'budget', tokens: 120 }]} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 520 }}>
          <KeywordChipInput
            label="Trigger Keywords & Regex"
            hint="Press Enter or comma to add chips; /pattern/flags automatically validates as Regex."
            values={demoLoreKeywords}
            onChange={setDemoLoreKeywords}
          />

          <VirtualTreeShowcase />

          <SortableStack
            items={demoLoreEntries}
            getKey={(item) => item.id}
            dragHandleSelector=".bb-lore-row__grip"
            onReorder={(fromIdx, toIdx) =>
              setDemoLoreEntries((prev) => {
                const next = [...prev];
                const [moved] = next.splice(fromIdx, 1);
                next.splice(toIdx, 0, moved);
                return next;
              })
            }
            renderItem={(entry, idx, { isGhost }) => (
              <LoreEntryRow
                title={entry.title}
                fallbackIndex={idx}
                strategy={entry.strategy}
                enabled={entry.enabled}
                keys={entry.keys}
                secondaryCount={entry.secondaryCount}
                secondaryLogicLabel={entry.secondaryLogicLabel}
                placementLabel={entry.placementLabel}
                tokens={entry.tokens}
                advancedBadge={entry.advancedBadge}
                matchInfo={entry.matchInfo}
                editing={demoEditingLoreId === entry.id}
                draggable={demoLoreEntries.length > 1}
                isGhost={isGhost}
                onClick={() => setDemoEditingLoreId(entry.id)}
                onToggleEnabled={(val) =>
                  setDemoLoreEntries((prev) =>
                    prev.map((it) => (it.id === entry.id ? { ...it, enabled: val } : it)),
                  )
                }
                kebabItems={[
                  {
                    id: 'dup',
                    label: 'Duplicate Entry',
                    icon: 'copy',
                    onSelect: () =>
                      setDemoLoreEntries((prev) => [
                        ...prev,
                        {
                          ...entry,
                          id: `le-${Date.now()}`,
                          title: entry.title ? `${entry.title} (Copy)` : '',
                        },
                      ]),
                  },
                  {
                    id: 'del',
                    label: 'Delete Entry',
                    icon: 'trash',
                    danger: true,
                    onSelect: () =>
                      setDemoLoreEntries((prev) =>
                        prev.length > 1 ? prev.filter((it) => it.id !== entry.id) : prev,
                      ),
                  },
                ]}
              />
            )}
          />
        </div>
      </FolderCard>

      <SplashScreen
        open={splashOverlayPreview}
        stepLabel="Click anywhere or press Close Preview"
        onBackdropClick={() => setSplashOverlayPreview(false)}
        actions={
          <Button
            variant="b1"
            emphasis="filled"
            icon="close"
            onClick={() => setSplashOverlayPreview(false)}
          >
            Close Preview
          </Button>
        }
      />
    </section>
  );
}

