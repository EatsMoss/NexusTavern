import React from 'react';
import {
  Badge,
  Button,
  HelpTooltip,
  Icon,
  InlineEditableTitle,
  LorebookCardContent,
  OverlayScrollArea,
  PersonaChip,
  TokenCountChip,
  Tooltip,
} from '@ui/index.js';
import { GroupSheet } from './GroupSheet.jsx';
import './TopBarChatPopover.css';

function formatCompactCount(val) {
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) return '0';
  if (num >= 1000) return `${(num / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(Math.round(num));
}

/**
 * TopBar Chat Info & Group Management Popover.
 * Shown when clicking the centered TopBar chat title + AvatarStack pill
 * (or auto-opened when dragging a character card over the TopBar pill).
 */
export function TopBarChatPopover({
  isGroup = false,
  chatTitle = '',
  chatFile = '',
  messageCount = 0,
  promptTokens = null,
  personaName = '',
  personaAvatarUrl = null,
  onOpenPersona = null,
  activeChatWorld = '',
  characterLorebook = '',
  canRenameChat = false,
  savingChatRename = false,
  onRenameChat = null,
  onOpenChatsList = null,
  group = null,
  cards = [],
  worlds = [],
  onUpdateGroup = null,
  onOpenSoloChat = null,
  onInspectMember = null,
  onNotifyToast = null,
  onClose = null,
}) {
  const cleanTitle = String(chatTitle || chatFile || 'Current Chat').replace(/\.jsonl$/i, '').trim();
  const resolvedPersona = personaName || 'Default';
  const soloLorebooks = isGroup ? [] : [...new Set(
    [characterLorebook, activeChatWorld].map((name) => String(name || '').trim()).filter(Boolean),
  )].map((name) => {
    const summary = worlds.find((book) => String(typeof book === 'string' ? book : book?.name || '').trim() === name);
    return summary && typeof summary === 'object' ? { ...summary, name } : { name };
  });

  return (
    <div className="bb-chat-pop" data-topbar-chat-popover="true">
      <div className="bb-chat-pop__header">
        <InlineEditableTitle
          value={cleanTitle}
          onChange={onRenameChat}
          placeholder="Current Chat"
          size="lg"
          editTooltip="Rename current chat"
          disabled={!canRenameChat || !onRenameChat || savingChatRename}
          className="bb-chat-pop__title"
        />

        <div className="bb-chat-pop__header-actions">
          {onOpenChatsList && (
            <Tooltip content="Open Chats & Branches in Left Tome">
              <Button
                variant="b1"
                size="sm"
                emphasis="tonal"
                icon="comments"
                onClick={() => {
                  onClose?.();
                  onOpenChatsList();
                }}
              >
                Chats
              </Button>
            </Tooltip>
          )}
        </div>
      </div>

      <div className="bb-chat-pop__meta-strip">
        <PersonaChip
          name={resolvedPersona}
          avatarUrl={personaAvatarUrl}
          title="Active persona"
          className="bb-chat-pop__persona"
          disabled={!onOpenPersona}
          onClick={() => {
            onClose?.();
            onOpenPersona?.();
          }}
        />

        <Badge
          size="sm"
          mono
          counter
          icon="comments"
          title={`${Number(messageCount) || 0} messages in chat`}
        >
          {formatCompactCount(messageCount)}
        </Badge>

        {promptTokens !== null && promptTokens !== undefined && (
          <TokenCountChip
            tokens={promptTokens}
            variant="tonal"
            label="Total enabled prompt tokens (estimated)"
          />
        )}
      </div>

      {soloLorebooks.length > 0 && (
        <section className="bb-chat-pop__lorebooks" aria-label="Chat lorebooks">
          <div className="bb-chat-pop__lorebook-heading">
            <Icon name="bookAtlas" size={14} />
            <span>{soloLorebooks.length === 1 ? 'Lorebook' : 'Lorebooks'}</span>
            <HelpTooltip
              ariaLabel="About chat lorebooks"
              content="Lorebooks can be changed on the character description page. This menu is for information only."
            />
          </div>
          {soloLorebooks.map((book) => (
            <div key={book.name} className="bb-chat-pop__lorebook-card">
              <LorebookCardContent book={book} />
            </div>
          ))}
        </section>
      )}

      {isGroup && group && (
        <OverlayScrollArea
          className="bb-chat-pop__group-scroll"
          viewportClassName="bb-chat-pop__group-body"
        >
          <GroupSheet
            embedded
            group={group}
            cards={cards}
            worlds={worlds}
            onUpdateGroup={onUpdateGroup}
            onOpenSoloChat={onOpenSoloChat}
            onInspectMember={(memberId) => {
              onInspectMember?.(memberId);
              onClose?.();
            }}
            onNotifyToast={onNotifyToast}
          />
        </OverlayScrollArea>
      )}
    </div>
  );
}
