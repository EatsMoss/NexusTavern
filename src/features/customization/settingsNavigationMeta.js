export const SETTINGS_SCREEN_META = {
  'themes-palette': {
    title: 'Themes & Color Palette',
    subtitle: 'Presets, Dark/Light mode, Auto Portrait & seed colors',
    icon: 'palette',
    tabs: [
      { id: 'presets', label: 'Presets' },
      { id: 'palette', label: 'Color Scheme' },
    ],
  },
  'surfaces-shader': {
    title: 'Surfaces, Backdrop & Shader',
    subtitle: 'Chat width, glass blur, ambient stage lights, JRPG patterns & WebGL glow',
    icon: 'layers',
    tabs: [
      { id: 'chat-shader', label: 'Chat & Shader' },
      { id: 'tomes-backdrop', label: 'Tomes & Stage' },
    ],
  },
  'typography-prose': {
    title: 'Typography & RP Prose Colors',
    subtitle: 'Font scale, Google/local fonts & 8 RP dialogue slots',
    icon: 'font',
    tabs: [
      { id: 'typography', label: 'Fonts & Scale' },
      { id: 'prose-colors', label: 'RP Text Colors' },
    ],
  },
  'custom-css': {
    title: 'Custom CSS',
    subtitle: 'Live user stylesheet with instant safe-mode switch',
    icon: 'fileCode',
  },
  'composer-streaming': {
    title: 'Composer, Window & Streaming',
    subtitle: 'Shortcuts, tail-first history load & token pacing',
    icon: 'keyboard',
    visibleKey: 'chatai-input',
  },
  'message-badges': {
    title: 'Message Cards & Badges',
    subtitle: 'Timers, timestamps, model icons, portraits & media safety',
    icon: 'eye',
    visibleKey: 'chatai-badges',
  },
  'hygiene-reasoning': {
    title: 'Text Hygiene, Reasoning & Sound',
    subtitle: 'ST formatting cleanup, Chain-of-Thought & completion chime',
    icon: 'brain',
    visibleKey: 'chatai-formatting',
  },
  'context-caching': {
    title: 'Card Context & Prompt Caching',
    subtitle: 'Example dialogues, card prompts & Anthropic/Claude cache',
    icon: 'bolt',
    visibleKey: 'chatai-caching',
  },
  'network-remote': {
    title: 'Network, LAN & Remote Tunnel',
    subtitle: 'Local Wi-Fi QR pairing, E2EE SSH tunnel & browser startup',
    icon: 'wifi',
    visibleKey: 'system-network',
  },
  'performance-gpu': {
    title: 'Performance & Hardware',
    subtitle: 'Low-GPU compositing & reduced motion controls',
    icon: 'gauge',
    visibleKey: 'system-performance',
  },
  'backup-reset': {
    title: 'Backup, Onboarding & Reset',
    subtitle: 'Export/import settings JSON, Welcome Guide & factory reset',
    icon: 'database',
    visibleKey: 'system-backup',
  },
};

export const SETTINGS_SEARCH_INDEX = [
  {
    key: 'appearance-presets',
    keywords:
      'theme presets indigo slate bronze tome astral azure crimson eclipse abyssal void ivory grimoire rose quartz save import export reset appearance',
  },
  {
    key: 'appearance-scheme',
    keywords:
      'color scheme dark mode light mode two-color monochrome primary accent seed auto portrait palette surface slots override',
  },
  {
    key: 'appearance-chat-text',
    keywords:
      'rp chat text colors normal prose spoken quotes apostrophes single quotes italic actions bold emphasis inline code block details spoilers',
  },
  {
    key: 'appearance-column',
    keywords:
      'chat reading column width message card opacity translucency backdrop blur edge soft fade',
  },
  {
    key: 'appearance-shader',
    keywords:
      'last message pearlescent shader pearl nacre chaotic flow intensity iridescent tint',
  },
  {
    key: 'appearance-ambient-lights',
    keywords:
      'ambient stage lights background glow iridescent shimmer velvet aura soft bokeh orbs fireflies sparks bioluminescent intensity flow speed diffusion scale color harmony',
  },
  {
    key: 'appearance-tomes-backdrop',
    keywords:
      'side tomes idle translucency surface opacity blur stage backdrop jrpg geometric pattern diamond lattice astral stars global screen dimming',
  },
  {
    key: 'appearance-typography',
    keywords:
      'scale typography font size heading body monospace google fonts upload local woff2 ttf otf reduced motion animations',
  },
  {
    key: 'appearance-custom-css',
    keywords: 'custom css stylesheet user style override enable',
  },
  {
    key: 'chatai-input',
    keywords:
      'composer enter key to send empty continue restore unsaved draft confirm message deletion double click edit initial messages window tail-first auto-load last chat startup auto-scroll streaming smooth word-paced',
  },
  {
    key: 'chatai-badges',
    keywords:
      'message card badges visibility generation timer speed timestamps provider model icons sequential ids token count hide chat portraits avatars mobile swipe gestures block forbid external media',
  },
  {
    key: 'chatai-formatting',
    keywords:
      'text hygiene formatting trim spaces collapse consecutive newlines auto-fix markdown incomplete sentences chain of thought reasoning think auto-parse auto-expand include in prompts completion sound chime',
  },
  {
    key: 'chatai-caching',
    keywords:
      'card context example dialogues behavior gradual push-out prefer character system prompt post-history instructions llm prompt caching claude anthropic openrouter ephemeral token saver ttl depth proxies',
  },
  {
    key: 'system-network',
    keywords:
      'lan network wi-fi address ssh tunnel remote mobile qr pairing e2ee encryption auto-open browser startup server status',
  },
  {
    key: 'system-performance',
    keywords:
      'low gpu mode performance hardware battery frame rate disable shader blur compositing',
  },
  {
    key: 'system-backup',
    keywords:
      'workspace backup restore export import settings json custom themes welcome guide onboarding reset all defaults storage',
  },
];
