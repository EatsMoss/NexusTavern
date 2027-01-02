import { APP_VERSION } from '../../core/appVersion.js';

/** Explicit app composition catalog. Editors and their state remain owned by existing features. */
export function getBuiltInPluginContributions({ regexWorkspace, messageRecap, autoTitle, refusalCatcher, comfyWorkspace, stImporter,
  savedChatTokens = 0 }) {
  const activeRegexCount = regexWorkspace?.masterEnabled
    ? (regexWorkspace.activeScripts ?? []).filter((script) => !script.disabled).length : 0;
  const saved = Math.max(0, Math.round(Number(savedChatTokens) || 0));
  const items = [
    { id: 'regex', name: 'Regex Studio', icon: 'regex', group: 'AI & Prompt Pipeline',
      description: 'Global, character & preset regex rules with live debugger',
      enabled: Boolean(regexWorkspace?.masterEnabled), badge: regexWorkspace?.masterEnabled ? `${activeRegexCount} active` : 'Paused',
      toggle: regexWorkspace?.handleToggleMaster },
    { id: 'recap', name: 'Message Recap', icon: 'sparkles', group: 'AI & Prompt Pipeline',
      description: 'Automatic context compression for long roleplay chats',
      enabled: Boolean(messageRecap?.config?.enabled), badge: messageRecap?.config?.enabled ? saved ? `-${saved} tok` : 'On' : 'Off',
      toggle: messageRecap?.handlePatchConfig ? (enabled) => messageRecap.handlePatchConfig({ enabled }, { immediate: true }) : null },
    { id: 'auto-title', name: 'Chat Auto-Title', icon: 'edit', group: 'AI & Prompt Pipeline',
      description: 'Zero-extra-call automatic titles for chats, branches & checkpoints',
      enabled: Boolean(autoTitle?.config?.enabled),
      badge: autoTitle?.config?.enabled ? (autoTitle?.config?.periodicUpdateEnabled ? `Every ${autoTitle.config.periodicUpdateInterval} AI` : 'On') : 'Off',
      toggle: autoTitle?.handlePatchConfig ? (enabled) => autoTitle.handlePatchConfig({ enabled }, { immediate: true }) : null },
    { id: 'refusal', name: 'Refusal Catcher', icon: 'shieldAlert', group: 'AI & Prompt Pipeline',
      description: 'Detects canned AI refusals and retries or redirects',
      enabled: Boolean(refusalCatcher?.enabled), badge: refusalCatcher?.enabled ? `${refusalCatcher.bannedPhrases?.length ?? 0} phrases` : 'Off',
      toggle: refusalCatcher?.handleToggleEnabled },
    { id: 'comfyui', name: 'ComfyUI', icon: 'images', group: 'Image Generation',
      description: 'Connect your ComfyUI server and import an original workflow PNG',
      enabled: Boolean(comfyWorkspace?.config?.enabled), badge: comfyWorkspace?.connection ? 'Connected' : 'Not connected',
      toggle: comfyWorkspace?.ready && !comfyWorkspace?.busy ? comfyWorkspace.toggle : null },
    { id: 'st-importer', name: 'SillyTavern Importer', icon: 'fileImport', group: 'Data & Migration',
      description: 'One-click import of cards, presets, chats, personas, backgrounds & regex',
      enabled: true, badge: stImporter?.job?.running ? `${Math.round(stImporter.job.percent ?? 0)}%` : 'Available', toggle: null },
  ];
  return items.map((item) => ({ ...item, version: APP_VERSION, origin: 'Bundled with NexusTavern',
    state: item.enabled ? 'active' : 'disabled', builtIn: true }));
}
