export const SETTINGS_SCREEN_ORDER = [
  'themes-palette',
  'stage-layout-fonts',
  'chat-experience',
  'ai-context-reasoning',
  'lore-scan-budget',
  'system-network-backup',
];

export const SETTINGS_SCREEN_META = {
  'lore-scan-budget': {
    id: 'lore-scan-budget',
    title: 'Scan & Budget Rules',
    subtitle: 'Global lore retrieval, scanning, budget & diagnostics',
    icon: 'bookAtlas',
  },
  'themes-palette': {
    id: 'themes-palette',
    title: 'Themes & Color Palette',
    subtitle: 'Presets, Dark/Light mode, Auto Portrait, M3 seeds & RP text colors',
    icon: 'palette',
  },
  'stage-layout-fonts': {
    id: 'stage-layout-fonts',
    title: 'Stage, Layout & Fonts',
    subtitle: 'Chat width, glass translucency, stage effects, fonts & Custom CSS',
    icon: 'layers',
  },
  'chat-experience': {
    id: 'chat-experience',
    title: 'Chat Experience',
    subtitle: 'Input shortcuts, streaming timeouts & retries, chime, badges & text hygiene',
    icon: 'comments',
  },
  'ai-context-reasoning': {
    id: 'ai-context-reasoning',
    title: 'AI Context & Reasoning',
    subtitle: 'Chain-of-Thought (<think>), prompt caching & character card context',
    icon: 'lightbulb',
  },
  'system-network-backup': {
    id: 'system-network-backup',
    title: 'System, Network & Backup',
    subtitle: 'Wi-Fi QR & E2EE tunnel, GPU & history performance, JSON backup & reset',
    icon: 'settings',
  },
};

export const SETTINGS_SEARCH_INDEX = [
  {
    key: 'lore-scan-budget',
    screenId: 'lore-scan-budget',
    keywords: 'lore lorebooks journal world info scan scanning depth recursive recursion budget rules hard cap tokens smart hybrid classic retrieval embeddings min similarity cosine bm25 router providers inspector diagnostics keywords constant reserve лор лорбуки сканирование бюджет',
  },
  // 1. Themes & Color Palette
  {
    key: 'theme-mode',
    screenId: 'themes-palette',
    keywords: 'appearance theme mode dark light nocturnal daylight slate parchment',
  },
  {
    key: 'theme-harmony',
    screenId: 'themes-palette',
    keywords: 'color harmony scheme two-color monochrome dual single tonal',
  },
  {
    key: 'theme-auto-portrait',
    screenId: 'themes-palette',
    keywords:
      'auto portrait backdrop background wallpaper palette extract character avatar clusters sample match theme colors',
  },
  {
    key: 'theme-presets',
    screenId: 'themes-palette',
    keywords:
      'theme presets library indigo slate bronze tome astral azure crimson eclipse abyssal void ivory grimoire rose quartz save import export reset appearance',
  },
  {
    key: 'theme-seeds',
    screenId: 'themes-palette',
    keywords: 'seed colors primary surface secondary accent material you hex picker',
  },
  {
    key: 'theme-surface-slots',
    screenId: 'themes-palette',
    keywords: 'fine-tune derived surface slots override palette strip manual ink border',
  },
  {
    key: 'theme-rp-text-colors',
    screenId: 'themes-palette',
    keywords:
      'rp prose dialogue chat text colors normal spoken quotes apostrophes single quotes italic actions bold emphasis inline code block details spoilers',
  },

  // 2. Stage, Layout & Fonts
  {
    key: 'stage-column-width',
    screenId: 'stage-layout-fonts',
    keywords: 'chat reading column max width messages composer top bar pixels',
  },
  {
    key: 'stage-message-glass',
    screenId: 'stage-layout-fonts',
    keywords: 'message card background border frame glass latest reply effect pearlescent opacity transparency translucency frosted backdrop blur keep last message opaque exclude прозрачность фон рамка карточки сообщений последнее сообщение непрозрачное',
  },
  {
    key: 'stage-edge-fade',
    screenId: 'stage-layout-fonts',
    keywords: 'chat edge soft fade top bottom scroll mask stream',
  },
  {
    key: 'stage-reply-shader',
    screenId: 'stage-layout-fonts',
    keywords:
      'latest reply pearlescent webgl shader pearl nacre caustics chaotic flow intensity iridescent tint glow',
  },
  {
    key: 'stage-tomes-glass',
    screenId: 'stage-layout-fonts',
    keywords:
      'side tomes panels workspace window opacity separate chat inheritance surface inner card cards rows groups backdrop blur idle translucency fade',
  },
  {
    key: 'stage-workspace-frame',
    screenId: 'stage-layout-fonts',
    keywords:
      'workspace frame opacity transparency translucent outer borders gaps desktop windows theme background wallpaper',
  },
  {
    key: 'stage-ambient-lights',
    screenId: 'stage-layout-fonts',
    keywords:
      'ambient stage lights background glow velvet aura soft bokeh orbs fireflies sparks bioluminescent intensity flow speed diffusion scale',
  },
  {
    key: 'stage-splash-transition',
    screenId: 'stage-layout-fonts',
    keywords:
      'splash screen exit transition shader mist cursed oil tide wave simple fade render resolution quality preview boot startup',
  },
  {
    key: 'stage-jrpg-pattern',
    screenId: 'stage-layout-fonts',
    keywords:
      'stage backdrop mode background wallpaper upload gallery solid color fill jrpg geometric pattern vector lattice bind character',
  },
  {
    key: 'stage-bg-framing',
    screenId: 'stage-layout-fonts',
    keywords:
      'background framing crop re-frame zoom pan reposition wallpaper fit non-destructive',
  },
  {
    key: 'stage-bg-auto-palette',
    screenId: 'stage-layout-fonts',
    keywords:
      'auto theme colors from background image wallpaper match palette extract sample clusters',
  },
  {
    key: 'stage-bg-gif',
    screenId: 'stage-layout-fonts',
    keywords: 'animated gif backgrounds playback loop pause freeze still frame wallpaper',
  },
  {
    key: 'stage-bg-blur',
    screenId: 'stage-layout-fonts',
    keywords: 'background blur strength degree soften stage image wallpaper pixels',
  },
  {
    key: 'stage-bg-overlay',
    screenId: 'stage-layout-fonts',
    keywords:
      'background color overlay tint strength opacity blend mode multiply soft-light overlay hard-light screen luminosity',
  },
  {
    key: 'stage-bg-gradient',
    screenId: 'stage-layout-fonts',
    keywords:
      'background gradient fill overlay fade bottom edges vignette stops position color opacity spread angle direction radial linear blend mode',
  },
  {
    key: 'stage-screen-dim',
    screenId: 'stage-layout-fonts',
    keywords: 'stage dimming degree global screen dark veil background contrast opacity',
  },
  {
    key: 'stage-font-scale',
    screenId: 'stage-layout-fonts',
    keywords: 'global ui chat font scale size zoom typography percentage',
  },
  {
    key: 'stage-font-families',
    screenId: 'stage-layout-fonts',
    keywords:
      'font families heading display prose body monospace code google fonts stylesheet upload local woff2 ttf otf',
  },
  {
    key: 'stage-custom-css',
    screenId: 'stage-layout-fonts',
    keywords: 'custom css user stylesheet override code safe-mode',
  },
  // 3. Chat Experience
  {
    key: 'chat-enter-send',
    screenId: 'chat-experience',
    keywords: 'composer enter key behavior shift ctrl send shortcut new line button',
  },
  {
    key: 'chat-empty-continue',
    screenId: 'chat-experience',
    keywords: 'send empty input continue last ai reply composer',
  },
  {
    key: 'chat-restore-draft',
    screenId: 'chat-experience',
    keywords: 'restore unsaved composer draft keep typed message reload',
  },
  {
    key: 'chat-confirm-delete',
    screenId: 'chat-experience',
    keywords: 'confirm message deletion ask before deleting timeline',
  },
  {
    key: 'chat-double-click-edit',
    screenId: 'chat-experience',
    keywords: 'double-click double click message edit delta editor prose',
  },
  {
    key: 'chat-auto-scroll',
    screenId: 'chat-experience',
    keywords: 'auto-scroll auto scroll during streaming follow live tokens bottom',
  },
  {
    key: 'chat-smooth-stream',
    screenId: 'chat-experience',
    keywords: 'smooth word-paced streaming silky word boundary bypass thinking',
  },
  {
    key: 'chat-chime',
    screenId: 'chat-experience',
    keywords: 'completion chime sound audio notification preview background tab unfocused',
  },
  {
    key: 'chat-error-chime',
    screenId: 'chat-experience',
    keywords: 'error chime sound audio generation failure notification preview',
  },
  {
    key: 'chat-stream-initial-wait',
    screenId: 'chat-experience',
    keywords: 'streaming timeouts & retries timeout settings initial wait first token text reasoning response delay seconds',
  },
  {
    key: 'chat-stream-retry-countdown',
    screenId: 'chat-experience',
    keywords: 'streaming timeouts & retries timeout settings retry countdown delay seconds cancel progress',
  },
  {
    key: 'chat-stream-max-retries',
    screenId: 'chat-experience',
    keywords: 'streaming timeouts & retries timeout settings maximum max retries retry attempts limit zero disable automatic requests',
  },
  {
    key: 'chat-stream-inactivity-timeout',
    screenId: 'chat-experience',
    keywords: 'streaming timeouts & retries timeout settings stream inactivity idle stalled pause partial output preserve seconds',
  },
  {
    key: 'chat-badges',
    screenId: 'chat-experience',
    keywords:
      'message card header metadata tooltip hover touch telemetry badges visibility generation timer speed timestamps clock provider model icons sequential ids hashtag token count',
  },
  {
    key: 'chat-hide-portraits',
    screenId: 'chat-experience',
    keywords: 'hide chat portraits avatars novel mode pure prose',
  },
  {
    key: 'chat-portrait-scale',
    screenId: 'chat-experience',
    keywords: 'chat portrait size scale character persona avatar percentage framing 2:3',
  },
  {
    key: 'chat-floating-avatar',
    screenId: 'chat-experience',
    keywords:
      'floating avatar portrait animation hover bobbing motion idle latest message card',
  },
  {
    key: 'chat-mobile-swipes',
    screenId: 'chat-experience',
    keywords: 'mobile horizontal swipe gestures touchscreen switch replies',
  },
  {
    key: 'chat-character-enter',
    screenId: 'chat-experience',
    keywords:
      'character selection enter animation portrait flight fast simple',
  },
  {
    key: 'chat-text-hygiene',
    screenId: 'chat-experience',
    keywords:
      'automatic text hygiene st formatting trim trailing spaces collapse consecutive newlines auto-fix unclosed markdown quotes incomplete sentences',
  },

  // 4. AI Context & Reasoning
  {
    key: 'ai-reasoning',
    screenId: 'ai-context-reasoning',
    keywords:
      'chain-of-thought chain of thought reasoning think tags collapsible pill auto-parse auto-expand include previous prompts max blocks',
  },
  {
    key: 'ai-prompt-caching',
    screenId: 'ai-context-reasoning',
    keywords:
      'ephemeral llm prompt caching token saver anthropic claude openrouter breakpoint system prefix history depth ttl 5m 1h custom proxies',
  },
  {
    key: 'ai-group-prompt',
    screenId: 'ai-context-reasoning',
    keywords:
      'group chat prompt assembly subprompts section instructions exclude dialogue examples portrait tags replied_chars групчат групчаты подпромпты портреты теги',
  },
  {
    key: 'ai-liquid-templates',
    screenId: 'ai-context-reasoning',
    keywords:
      'liquidjs liquid templates prompt engine macros loops conditionals group chat characters descriptions personalities scenarios examples шаблоны групчаты',
  },
  {
    key: 'ai-card-context',
    screenId: 'ai-context-reasoning',
    keywords:
      'character card context overrides example dialogues behavior gradual push-out keep strip prefer card system prompt post-history jailbreak',
  },

  // 5. System, Network & Backup
  {
    key: 'sys-network',
    screenId: 'system-network-backup',
    keywords:
      'network lan wi-fi ipv4 address remote mobile qr pairing e2ee ssh tunnel encryption rotate key',
  },
  {
    key: 'sys-auto-browser',
    screenId: 'system-network-backup',
    keywords: 'auto-open browser startup standalone launch localhost',
  },
  {
    key: 'sys-low-gpu',
    screenId: 'system-network-backup',
    keywords:
      'low-gpu low gpu mode performance hardware battery fps disable shader backdrop blur compositing',
  },
  {
    key: 'sys-reduced-motion',
    screenId: 'system-network-backup',
    keywords: 'reduced motion accessibility disable animations transitions',
  },
  {
    key: 'sys-history-window',
    screenId: 'system-network-backup',
    keywords: 'initial messages window tail-first history load count 15 20 30 50 startup',
  },
  {
    key: 'sys-autoload-chat',
    screenId: 'system-network-backup',
    keywords: 'auto-load last chat startup reopen recent character branch',
  },
  {
    key: 'sys-external-media',
    screenId: 'system-network-backup',
    keywords: 'block forbid external remote media privacy security https images urls',
  },
  {
    key: 'sys-backup',
    screenId: 'system-network-backup',
    keywords:
      'workspace configuration archive export import restore settings json backup data directories storage',
  },
  {
    key: 'sys-onboarding-reset',
    screenId: 'system-network-backup',
    keywords: 'welcome migration guide onboarding reset all workspace settings factory defaults',
  },
];

export function getSettingsKeysForScreen(screenId) {
  const keys = new Set();
  for (const item of SETTINGS_SEARCH_INDEX) {
    if (item.screenId === screenId) {
      keys.add(item.key);
    }
  }
  return keys;
}

// Every persisted setting belongs to exactly one navigable subsection.
export const SETTINGS_SUBCATEGORIES = {
  'themes-palette': [
    { id: 'presets', title: 'Theme Presets', icon: 'palette', keys: ['theme-presets'] },
    { id: 'palette', title: 'Mode & Colors', icon: 'palette', keys: ['theme-mode', 'theme-harmony', 'theme-auto-portrait', 'theme-seeds'] },
    { id: 'text-colors', title: 'Surface & RP Text Colors', icon: 'palette', keys: ['theme-surface-slots', 'theme-rp-text-colors'] },
  ],
  'stage-layout-fonts': [
    { id: 'layout', title: 'Layout & Surfaces', icon: 'layers', keys: ['stage-column-width', 'stage-message-glass', 'stage-edge-fade', 'stage-tomes-glass', 'stage-workspace-frame'] },
    { id: 'effects', title: 'Stage Effects', icon: 'lightbulb', keys: ['stage-reply-shader', 'stage-ambient-lights', 'stage-splash-transition'] },
    { id: 'background', title: 'Background', icon: 'images', keys: ['stage-jrpg-pattern', 'stage-bg-framing', 'stage-bg-auto-palette', 'stage-bg-gif', 'stage-bg-blur', 'stage-bg-overlay', 'stage-bg-gradient', 'stage-screen-dim'] },
    { id: 'typography', title: 'Fonts & Custom CSS', icon: 'edit', keys: ['stage-font-scale', 'stage-font-families', 'stage-custom-css'] },
  ],
  'chat-experience': [
    { id: 'input', title: 'Input & Editing', icon: 'edit', keys: ['chat-enter-send', 'chat-empty-continue', 'chat-restore-draft', 'chat-confirm-delete', 'chat-double-click-edit'] },
    { id: 'streaming', title: 'Streaming & Notifications', icon: 'comments', keys: ['chat-auto-scroll', 'chat-smooth-stream', 'chat-chime', 'chat-error-chime', 'chat-stream-initial-wait', 'chat-stream-retry-countdown', 'chat-stream-max-retries', 'chat-stream-inactivity-timeout'] },
    { id: 'messages', title: 'Messages & Portraits', icon: 'addressCard', keys: ['chat-badges', 'chat-hide-portraits', 'chat-portrait-scale', 'chat-floating-avatar', 'chat-mobile-swipes', 'chat-character-enter'] },
    { id: 'hygiene', title: 'Text Hygiene', icon: 'edit', keys: ['chat-text-hygiene'] },
  ],
  'ai-context-reasoning': [
    { id: 'reasoning', title: 'Reasoning', icon: 'lightbulb', keys: ['ai-reasoning'] },
    { id: 'caching', title: 'Prompt Caching', icon: 'database', keys: ['ai-prompt-caching'] },
    { id: 'card-context', title: 'Character Card Context', icon: 'addressCard', keys: ['ai-card-context'] },
    { id: 'group-prompt', title: 'Group Prompt Assembly', icon: 'users', keys: ['ai-group-prompt'] },
    { id: 'liquid-templates', title: 'Prompt Templates (LiquidJS)', icon: 'code', keys: ['ai-liquid-templates'] },
  ],
  'lore-scan-budget': [
    { id: 'lore-rules', title: 'Retrieval, Scan & Budget', icon: 'bookAtlas', keys: ['lore-scan-budget'] },
  ],
  'system-network-backup': [
    { id: 'network', title: 'Network & Startup', icon: 'settings', keys: ['sys-network', 'sys-auto-browser'] },
    { id: 'performance', title: 'Performance & Privacy', icon: 'layers', keys: ['sys-low-gpu', 'sys-reduced-motion', 'sys-history-window', 'sys-autoload-chat', 'sys-external-media'] },
    { id: 'backup', title: 'Backup & Reset', icon: 'settings', keys: ['sys-backup', 'sys-onboarding-reset'] },
  ],
};

// Task-oriented destinations. Legacy screen IDs above remain control/search groups.
export const SETTINGS_CATEGORY_ORDER = ['personalization', 'chat', 'ai', 'prompts', 'groups', 'lorebooks', 'network', 'system'];
export const SETTINGS_CATEGORY_META = {
  personalization: { title: 'Personalization', icon: 'palette', description: 'Themes, colors, backgrounds and fonts.', keywords: 'appearance themes colors background fonts персонализация оформление темы цвета фон шрифты' },
  chat: { title: 'Chat', icon: 'comments', description: 'Input, messages, streaming and sounds.', keywords: 'messages input streaming sounds чат сообщения ввод звуки' },
  ai: { title: 'AI', icon: 'lightbulb', description: 'Reasoning, prompt caching and context.', keywords: 'reasoning context caching ии контекст рассуждения кэш' },
  prompts: { title: 'Prompts', icon: 'bookOpen', description: 'Message processing, templates and request overrides.', keywords: 'prompts preset squash consecutive system messages post-processing names behavior continue postfix prefill upstream non-streaming inline image quality utilities formats world info scenario personality new chat example group nudge additional parameters request body header overrides yaml промпты пресет шаблоны параметры' },
  groups: { title: 'Group Chats & LiquidJS', icon: 'users', description: 'Group prompt assembly, portrait tags and LiquidJS.', keywords: 'group groups groupchat liquid liquidjs templates macros subprompts examples replied_chars portrait tags групчат групчаты группы шаблоны' },
  lorebooks: { title: 'Lorebooks', icon: 'bookAtlas', description: 'Retrieval, scanning and diagnostics.', keywords: 'lore retrieval scan budget inspector лорбуки лор сканирование бюджет' },
  network: { title: 'Network', icon: 'wifi', description: 'Device pairing and remote access.', keywords: 'lan wifi remote tunnel pairing qr сеть подключение туннель' },
  system: { title: 'System & Data', icon: 'settings', description: 'Startup, performance, privacy and backups.', keywords: 'startup performance privacy accessibility backup reset система данные запуск производительность приватность доступность резервная копия сброс' },
};
const subsection = (source, id, description) => ({ ...source, id, description });
export const SETTINGS_CATEGORY_SECTIONS = {
  personalization: [
    { id: 'themes', title: 'Theme & Colors', icon: 'themeSwatches', description: 'Presets, palettes, surfaces and roleplay text colors.',
      keys: SETTINGS_SUBCATEGORIES['themes-palette'].flatMap((item) => item.keys) },
    subsection(SETTINGS_SUBCATEGORIES['stage-layout-fonts'][2], 'background', 'Wallpaper, patterns, framing and dimming.'),
    { ...subsection(SETTINGS_SUBCATEGORIES['stage-layout-fonts'][0], 'layout', 'Reading width, window borders and transparency.'), icon: 'surfaceLayout' },
    { id: 'fonts', title: 'Fonts & Styling', icon: 'font', description: 'Typefaces, text size and custom CSS.', keys: ['stage-font-scale', 'stage-font-families', 'stage-custom-css'] },
    { ...subsection(SETTINGS_SUBCATEGORIES['stage-layout-fonts'][1], 'effects', 'Ambient lights and reply effects.'), icon: 'stageGlow' },
  ],
  chat: [
    subsection(SETTINGS_SUBCATEGORIES['chat-experience'][0], 'input', 'Send shortcuts, drafts, editing and deletion.'),
    subsection(SETTINGS_SUBCATEGORIES['chat-experience'][2], 'messages', 'Portraits, message metadata and touch gestures.'),
    { id: 'streaming', title: 'Streaming & Retries', icon: 'refresh', description: 'Scrolling, response timeouts and automatic retries.', keys: ['chat-auto-scroll', 'chat-smooth-stream', 'chat-stream-initial-wait', 'chat-stream-retry-countdown', 'chat-stream-max-retries', 'chat-stream-inactivity-timeout'] },
    { id: 'sounds', title: 'Sounds & Notifications', icon: 'volumeUp', description: 'Reply and error sounds.', keys: ['chat-chime', 'chat-error-chime'] },
    { ...subsection(SETTINGS_SUBCATEGORIES['chat-experience'][3], 'hygiene', 'Whitespace, quotes and formatting cleanup.'), icon: 'textCleanup' },
  ],
  ai: [
    { ...subsection(SETTINGS_SUBCATEGORIES['ai-context-reasoning'][0], 'reasoning', 'Reasoning display and retention.'), icon: 'reasoningFlow' },
    { ...subsection(SETTINGS_SUBCATEGORIES['ai-context-reasoning'][1], 'caching', 'Prompt reuse with supported providers.'), icon: 'promptCache' },
    subsection(SETTINGS_SUBCATEGORIES['ai-context-reasoning'][2], 'card-context', 'Character prompts and example dialogue behavior.'),
  ],
  prompts: [
    { id: 'configuration', title: 'Prompt Preset Settings', icon: 'sliders', description: 'Context, output, message behavior and request overrides.', keys: ['preset-settings'] },
  ],
  groups: [
    { id: 'group-prompt', title: 'Group Prompt Assembly', icon: 'proseLines', description: 'Section instructions, examples and dynamic portrait tags.', keys: ['ai-group-prompt'] },
    { id: 'liquid-templates', title: 'LiquidJS Templates', icon: 'templateBrackets', description: 'Custom LiquidJS wrappers for group cards and prompts.', keys: ['ai-liquid-templates'] },
  ],
};

SETTINGS_CATEGORY_SECTIONS.lorebooks = [
  { id: 'retrieval', title: 'Retrieval & Budget', icon: 'database', description: 'Retrieval mode, token limits and providers.', keys: ['lore-scan-budget'] },
  { id: 'scanning', title: 'Scanning & Activation', icon: 'search', description: 'Message depth, keyword matching and recursive activation.', keys: ['lore-scanning'] },
  { id: 'inspector', title: 'Lore Inspector', icon: 'loreInspect', description: 'Current-chat preview and entry diagnostics.', keys: ['lore-inspector'] },
];
SETTINGS_CATEGORY_SECTIONS.network = [
  { id: 'access', title: 'Devices & Remote Access', icon: 'pairedDevices', description: 'Wi-Fi addresses, QR pairing and internet tunnels.', keys: ['sys-network'] },
];
SETTINGS_CATEGORY_SECTIONS.system = [
  { id: 'startup', title: 'Startup', icon: 'window', description: 'Browser launch and chat resume.', keys: ['sys-auto-browser', 'sys-autoload-chat'] },
  { id: 'performance', title: 'Performance & Motion', icon: 'motionGauge', description: 'GPU usage, history loading and reduced motion.', keys: ['sys-low-gpu', 'sys-history-window', 'sys-reduced-motion'] },
  { id: 'privacy', title: 'Privacy', icon: 'lock', description: 'External media permissions.', keys: ['sys-external-media'] },
  { id: 'backup', title: 'Backup & Reset', icon: 'backupArchive', description: 'Export, restore, onboarding and settings reset.', keys: ['sys-backup', 'sys-onboarding-reset'] },
];

// Related tasks, not duplicate controls. Links work in both directions.
export const SETTINGS_RELATED_GROUPS = [
  ['prompts:configuration', 'ai:card-context'],
  ['groups:group-prompt', 'groups:liquid-templates', 'ai:card-context'],
  ['personalization:themes', 'system:backup'],
  ['personalization:themes', 'personalization:background'],
  ['personalization:themes', 'personalization:fonts', 'chat:hygiene'],
  ['personalization:background', 'personalization:layout', 'personalization:effects'],
  ['personalization:layout', 'personalization:fonts'],
  ['personalization:effects', 'system:performance'],
  ['chat:input', 'chat:messages', 'system:startup'],
  ['chat:streaming', 'chat:sounds', 'ai:reasoning'],
  ['chat:messages', 'personalization:layout', 'system:privacy'],
  ['ai:caching', 'ai:card-context', 'lorebooks:retrieval'],
  ['lorebooks:retrieval', 'lorebooks:scanning', 'lorebooks:inspector'],
  ['network:access', 'system:startup', 'system:privacy'],
];

export function getRelatedSettingsDestinations(categoryId, sectionId, hasLoreSettings = true, hasPromptsSettings = true) {
  const current = `${categoryId}:${sectionId}`;
  const destinations = new Set(SETTINGS_RELATED_GROUPS.filter((group) => group.includes(current)).flat());
  destinations.delete(current);
  return [...destinations].flatMap((destination) => {
    const [targetCategoryId, targetSectionId] = destination.split(':');
    if (targetCategoryId === 'lorebooks' && !hasLoreSettings) return [];
    if (targetCategoryId === 'prompts' && !hasPromptsSettings) return [];
    const item = SETTINGS_CATEGORY_SECTIONS[targetCategoryId].find((section) => section.id === targetSectionId);
    return [{ ...item, categoryId: targetCategoryId, categoryTitle: SETTINGS_CATEGORY_META[targetCategoryId].title }];
  });
}

export function findSettingsDestinations(rawQuery, hasLoreSettings = true, hasPromptsSettings = true) {
  const query = String(rawQuery || '').trim().toLowerCase();
  if (!query) return [];
  const tokens = query.split(/\s+/);
  const matches = matchSettingsQuery(query).keys;
  return SETTINGS_CATEGORY_ORDER.flatMap((categoryId) => {
    if (categoryId === 'lorebooks' && !hasLoreSettings) return [];
    if (categoryId === 'prompts' && !hasPromptsSettings) return [];
    const category = SETTINGS_CATEGORY_META[categoryId];
    return SETTINGS_CATEGORY_SECTIONS[categoryId].filter((item) => {
      const text = `${category.title} ${category.keywords} ${item.title} ${item.description}`.toLowerCase();
      const loreMatch = categoryId === 'lorebooks' && (
        item.id === 'scanning' && /scan|depth|recursive|keyword|activation|скан|активац/.test(query)
        || item.id === 'inspector' && /inspector|diagnostic|preview|инспектор/.test(query));
      return loreMatch || item.keys.some((key) => matches.has(key)) || tokens.every((token) => text.includes(token));
    }).map((item) => ({ ...item, categoryId, categoryTitle: category.title }));
  });
}

export function matchSettingsQuery(rawQuery) {
  const trimmed = String(rawQuery || '')
    .trim()
    .toLowerCase();
  if (!trimmed) {
    return { keys: null, screenIds: null, count: 0 };
  }
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  const keys = new Set();
  const screenIds = new Set();

  for (const item of SETTINGS_SEARCH_INDEX) {
    if (tokens.every((tok) => item.keywords.includes(tok))) {
      keys.add(item.key);
      screenIds.add(item.screenId);
    }
  }

  return {
    keys,
    screenIds,
    count: keys.size,
  };
}
