import React, { useMemo } from 'react';
import { isDemoCardId } from '@core/cards/cardsApi.js';
import { formatMobileChatSubtitle } from '@core/hooks/mobileShellMath.js';
import { Button, Icon, KebabMenu, MobileTopAppBar } from '@ui/index.js';

const SCREEN_HEADER_META = {
  characters: {
    icon: 'addressCard',
    title: 'Characters',
    subtitle: 'Character & group library',
  },
  chats: {
    icon: 'timeline',
    title: 'Chats & Branches',
    subtitle: 'Conversation history & timelines',
  },
  card: {
    icon: 'bookOpen',
    title: 'Definitions',
    subtitle: 'Definitions, greetings & links',
  },
  prompts: {
    icon: 'sliders',
    title: 'Prompts & Presets',
    subtitle: 'Prompt stack & sampling parameters',
  },
  worldinfo: {
    icon: 'bookAtlas',
    title: 'Worlds',
    subtitle: "World Info & Author's Notes",
  },
  media: {
    icon: 'images',
    title: 'Media & Backgrounds',
    subtitle: 'Character backgrounds & gallery',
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
  characterWs,
  personasWs,
  chat,
  consoleOpen = false,
  onToggleConsole,
  onOpenQrModal,
}) {
  const isDemo = !characterWs.hasActiveCharacter || isDemoCardId(characterWs.selectedCardId);
  const isCommittedCardSynced = chat.committedChatCardId === characterWs.selectedCardId;
  const keepCommittedChatMeta =
    !isDemo && (isCommittedCardSynced || Boolean(chat.committedChatCardId));
  const activeChatFile = keepCommittedChatMeta ? chat.activeChatFile : '';
  const activeChatCustomTitle = keepCommittedChatMeta ? chat.activeChatDisplayTitle || '' : '';
  const headerCharacterObj =
    keepCommittedChatMeta && !isCommittedCardSynced && chat.committedCharacterObj
      ? chat.committedCharacterObj
      : characterWs.activeCharacter;

  const defaultChatSubtitle = formatMobileChatSubtitle({
    activeChatFile,
    hasActiveCharacter: characterWs.hasActiveCharacter,
    isSwitchingCharacter: chat.isSwitchingCharacter && !chat.committedChatCardId,
  });
  const chatSubtitle =
    activeChatFile && activeChatCustomTitle ? activeChatCustomTitle : defaultChatSubtitle;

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
        label: 'Character Sheet (Card)',
        icon: 'bookOpen',
        disabled: !characterWs.hasActiveCharacter,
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
      characterWs.hasActiveCharacter,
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
        pluginChatActions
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
        avatarUrl={characterWs.hasActiveCharacter ? chat.activeCharacterAvatarUrl : ''}
        avatarInitials={
          characterWs.hasActiveCharacter ? headerCharacterObj?.initials || 'CH' : 'NT'
        }
        title={characterWs.hasActiveCharacter ? headerCharacterObj?.name : 'NexusTavern'}
        subtitle={timelinesOpen ? 'Timeline Graph · Tap a branch node' : chatSubtitle}
        titleExpanded={chatBranchesOpen}
        titleButtonLabel={
          characterWs.hasActiveCharacter && !isDemo
            ? `Switch chat or branch for ${characterWs.activeCharacter.name}`
            : ''
        }
        onTitleClick={
          characterWs.hasActiveCharacter && !isDemo
            ? onOpenChatBranches
            : () => onNavigateMobileTab('characters')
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
              disabled={isDemo}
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

  const meta = SCREEN_HEADER_META[mobileTab] || SCREEN_HEADER_META.characters;
  const resolvedSubtitle =
    mobileTab === 'card' && characterWs.hasActiveCharacter
      ? characterWs.activeCharacter.name
      : mobileTab === 'chats' && characterWs.hasActiveCharacter
        ? characterWs.activeCharacter.name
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
