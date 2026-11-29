import React, { useMemo } from 'react';
import { isDemoCardId } from '@core/cards/cardsApi.js';
import { formatMobileChatSubtitle } from '@core/hooks/mobileShellMath.js';
import { Button, Icon, KebabMenu, MobileTopAppBar } from '@ui/index.js';

const SCREEN_HEADER_META = {
  scenarios: {
    icon: 'addressCard',
    title: 'Scenarios',
    subtitle: 'Character & scenario library',
  },
  chats: {
    icon: 'timeline',
    title: 'Chats & Branches',
    subtitle: 'Conversation history & timelines',
  },
  card: {
    icon: 'bookOpen',
    title: 'Scenario Card',
    subtitle: 'Definitions, greetings & links',
  },
  prompts: {
    icon: 'sliders',
    title: 'Prompts & Presets',
    subtitle: 'Prompt stack & sampling parameters',
  },
  worldinfo: {
    icon: 'bookAtlas',
    title: 'Journal & Lorebooks',
    subtitle: "World Info & Author's Notes",
  },
  media: {
    icon: 'images',
    title: 'Media & Backgrounds',
    subtitle: 'Scenario backgrounds & gallery',
  },
  plugins: {
    icon: 'puzzle',
    title: 'Plugins & Automation',
    subtitle: 'Regex Studio, Recap, Refusal & Importer',
  },
  settings: {
    icon: 'settings',
    title: 'Settings & Themes',
    subtitle: 'Material You palettes, AI & system',
  },
};

/**
 * Single-Bar M3 MobileTopAppBar resolver with Messenger-style `☰` drawer button.
 */
export function MobileCompactTopBar({
  mobileTab = 'chat',
  activePluginId = null,
  hasActiveFullScreenEditor = false,
  timelinesOpen = false,
  chatBranchesOpen = false,
  onOpenMobileDrawer,
  onOpenChatBranches,
  onOpenPersonaPicker,
  onNavigateMobileTab,
  scenario,
  personasWs,
  chat,
  consoleOpen = false,
  onToggleConsole,
  onOpenQrModal,
}) {
  const isDemo = !scenario.hasActiveScenario || isDemoCardId(scenario.selectedCardId);
  const activeChatFile =
    chat.committedChatCardId === scenario.selectedCardId ? chat.activeChatFile : '';
  const activeChatCustomTitle =
    chat.committedChatCardId === scenario.selectedCardId
      ? chat.activeChatDisplayTitle || ''
      : '';

  const defaultChatSubtitle = formatMobileChatSubtitle({
    activeChatFile,
    hasActiveScenario: scenario.hasActiveScenario,
    isSwitchingScenario: chat.isSwitchingScenario,
  });
  const chatSubtitle =
    activeChatFile && activeChatCustomTitle && !chat.isSwitchingScenario
      ? activeChatCustomTitle
      : defaultChatSubtitle;

  const chatMenuItems = useMemo(
    () => [
      {
        id: 'branches',
        label: 'Chats & Branches...',
        icon: 'comments',
        disabled: isDemo,
        onClick: onOpenChatBranches,
      },
      {
        id: 'rename-chat',
        label: 'Rename Active Chat...',
        icon: 'edit',
        disabled: Boolean(isDemo || !activeChatFile),
        onClick: () => chat.handleOpenRenameChatBranch?.(activeChatFile),
      },
      {
        id: 'open-card',
        label: 'Scenario Sheet (Card)',
        icon: 'bookOpen',
        disabled: !scenario.hasActiveScenario,
        onClick: () => onNavigateMobileTab('card'),
      },
      {
        id: 'open-prompts',
        label: 'AI Presets & Prompts',
        icon: 'sliders',
        onClick: () => onNavigateMobileTab('prompts'),
      },
      { divider: true },
      {
        id: 'personas',
        label: 'User Personas...',
        icon: 'user',
        onClick: () =>
          onOpenPersonaPicker
            ? onOpenPersonaPicker()
            : personasWs.handleOpenManagePersonaModal?.(),
      },
      {
        id: 'console',
        label: consoleOpen ? 'Hide Live Output Console' : 'Live Output Console',
        icon: 'code',
        active: Boolean(consoleOpen),
        onClick: () => onToggleConsole?.(),
      },
      {
        id: 'remote-qr',
        label: 'Remote Access & QR...',
        icon: 'qr',
        onClick: onOpenQrModal,
      },
    ],
    [
      isDemo,
      activeChatFile,
      chat,
      onOpenChatBranches,
      onOpenPersonaPicker,
      scenario.hasActiveScenario,
      onNavigateMobileTab,
      personasWs,
      consoleOpen,
      onToggleConsole,
      onOpenQrModal,
    ],
  );

  if (hasActiveFullScreenEditor) return null;
  if (mobileTab === 'plugins' && activePluginId) return null;

  const menuButton = (
    <Button
      variant="b2"
      size="md"
      icon={<Icon name="bars" size={24} />}
      className="bb-mobile-topbar__icon-btn"
      title="Open navigation menu"
      aria-label="Open navigation menu"
      onClick={onOpenMobileDrawer}
    />
  );

  if (mobileTab === 'chat') {
    return (
      <MobileTopAppBar
        leading={
          timelinesOpen ? (
            <>
              {menuButton}
              <Button
                variant="b2"
                size="md"
                icon={<Icon name="arrowLeft" size={24} />}
                className="bb-mobile-topbar__icon-btn"
                title="Back to Chat"
                aria-label="Back to Chat"
                onClick={chat.handleBackToChat}
              />
            </>
          ) : (
            menuButton
          )
        }
        avatarUrl={scenario.hasActiveScenario ? chat.activeScenarioAvatarUrl : ''}
        avatarInitials={
          scenario.hasActiveScenario ? scenario.activeCharacter.initials || 'CH' : 'NT'
        }
        title={scenario.hasActiveScenario ? scenario.activeCharacter.name : 'NexusTavern'}
        subtitle={timelinesOpen ? 'Timeline Graph · Tap a branch node' : chatSubtitle}
        titleExpanded={chatBranchesOpen}
        titleButtonLabel={
          scenario.hasActiveScenario && !isDemo
            ? `Switch chat or branch for ${scenario.activeCharacter.name}`
            : ''
        }
        onTitleClick={
          scenario.hasActiveScenario && !isDemo
            ? onOpenChatBranches
            : () => onNavigateMobileTab('scenarios')
        }
        actions={
          <>
            <Button
              variant={timelinesOpen ? 'b1' : 'b2'}
              size="md"
              emphasis={timelinesOpen ? 'filled' : 'flat'}
              icon={<Icon name="timeline" size={23} />}
              className="bb-mobile-topbar__icon-btn"
              active={timelinesOpen}
              disabled={isDemo}
              title={timelinesOpen ? 'Close Timeline Graph' : 'Open Timeline Graph'}
              aria-label="Timelines"
              onClick={chat.handleToggleTimelines}
            />
            <Button
              variant="b1"
              size="md"
              emphasis="filled"
              icon={<Icon name="chatPlus" size={23} />}
              className="bb-mobile-topbar__icon-btn bb-mobile-topbar__new-chat-btn"
              disabled={isDemo || chat.loadingChat}
              title="New Chat"
              aria-label="New Chat"
              onClick={() => chat.handleCreateNewChat?.()}
            />
            <KebabMenu
              icon={<Icon name="moreVert" size={24} />}
              size="md"
              align="right"
              title="Chat actions"
              className="bb-mobile-topbar__kebab"
              items={chatMenuItems}
            />
          </>
        }
      />
    );
  }

  const meta = SCREEN_HEADER_META[mobileTab] || SCREEN_HEADER_META.scenarios;
  const resolvedSubtitle =
    mobileTab === 'card' && scenario.hasActiveScenario
      ? scenario.activeCharacter.name
      : mobileTab === 'chats' && scenario.hasActiveScenario
        ? scenario.activeCharacter.name
        : meta.subtitle;

  return (
    <MobileTopAppBar
      leading={menuButton}
      icon={meta.icon}
      title={meta.title}
      subtitle={resolvedSubtitle}
      actions={
        <Button
          variant="b2"
          size="md"
          icon={<Icon name="comments" size={22} />}
          className="bb-mobile-topbar__icon-btn"
          title="Return to Active Chat"
          aria-label="Return to Active Chat"
          onClick={() => onNavigateMobileTab('chat')}
        />
      }
    />
  );
}
