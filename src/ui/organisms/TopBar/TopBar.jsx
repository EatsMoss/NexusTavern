import { PluginButtons } from '../../molecules/PluginButtons/PluginButtons.jsx';
import React, { useContext, useState } from 'react';
import { createPortal } from 'react-dom';
import { WorkspaceHeaderContext } from '../../layouts/WorkspaceLayout/workspaceHeaderContext.js';
import { Icon } from '@ui/atoms/Icon/Icon.jsx';
import { Button } from '@ui/atoms/Button/Button.jsx';
import { Tooltip } from '@ui/atoms/Tooltip/Tooltip.jsx';
import { AvatarStack } from '@ui/molecules/AvatarStack/AvatarStack.jsx';
import { TokenCountChip } from '@ui/molecules/TokenCountChip/TokenCountChip.jsx';
import { formatPromptTokenBreakdown } from '@core/presets/promptTokenBreakdown.js';
import { useTopBarRightToggle } from './useTopBarRightToggle.js';
import './TopBar.css';

export const TOPBAR_CHAT_TITLE_MAX_CHARS = 29;

/**
 * Formats a `.jsonl` chat filename or raw title for the TopBar back/history trigger:
 * strips `.jsonl` extension and truncates at 29 characters with `...`.
 */
export function formatTopBarChatTitle(rawTitle = '', maxChars = TOPBAR_CHAT_TITLE_MAX_CHARS) {
  const clean = String(rawTitle || '')
    .replace(/\.jsonl$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) {
    return { fullTitle: '', displayTitle: '' };
  }
  const chars = Array.from(clean);
  if (chars.length <= maxChars) {
    return { fullTitle: clean, displayTitle: clean };
  }
  return {
    fullTitle: clean,
    displayTitle: `${chars.slice(0, maxChars).join('').trimEnd()}...`,
  };
}

/**
 * TopBar — NexusTavern Top Bar (#top-settings-holder)
 * Spans the full width of the center column:
 * - The Right Tome toggle sits at the workspace edge while space allows, otherwise
 *   joins the chat actions. Left Tome navigation belongs to the rail.
 * - The inner header track aligns strictly with the chat column width (784px), placing
 *   Open Chats (`AvatarStack` + chat title / `Back to Chat`) flush with the left chat edge
 *   and `Timelines` + `New Chat` flush with the right chat edge.
 */
export function TopBar({
  rightOpen = false,
  onToggleRight,
  rightTomeInset = 0,
  chatTitle = '',
  promptTokens = null,
  promptTokenBreakdown = null,
  canRenameChat = false,
  onRenameChat = null,
  participants = [],
  onToggleChatList,
  timelinesOpen = false,
  onToggleTimelines,
  sheetExpanded = false,
  workspaceSheetOpen = false,
  onBackToChat,
  qrModalOpen = false,
  tunnelActive = false,
  onClickQrButton,
  showQrButton = true,
  isDemoCard = false,
  onCreateNewChat,
  className = '',
  style,
}) {
  const headerActionsTarget = useContext(WorkspaceHeaderContext);
  const [headerTrack, setHeaderTrack] = useState(null);
  const inlineRightToggle = useTopBarRightToggle(headerTrack, headerActionsTarget);
  const rightToggleLabel = `${rightOpen ? 'Close' : 'Open'} Character Definitions & Advanced Settings`;
  const rightToggle = (
    <div className="bb-topbar__drawer-slot bb-topbar__drawer-slot--right">
      <Button
        variant="b2"
        size="md"
        active={rightOpen}
        className={`bb-topbar__book-toggle ${rightOpen ? 'is-open' : ''}`.trim()}
        icon={<Icon name="characterInfo" size={21} className="bb-topbar__book-icon" />}
        title={rightToggleLabel}
        aria-label={rightToggleLabel}
        aria-controls="right-nav-panel"
        aria-expanded={rightOpen}
        onClick={onToggleRight}
      />
    </div>
  );
  const isAlternateViewOpen =
    timelinesOpen ||
    sheetExpanded ||
    workspaceSheetOpen;
  const { fullTitle, displayTitle } = formatTopBarChatTitle(chatTitle);

  const [titleTrack, setTitleTrack] = useState(() => ({
    title: displayTitle,
    phase: 'none',
  }));
  let activeTitleTrack = titleTrack;
  if (titleTrack.title !== displayTitle) {
    const nextPhase =
      titleTrack.title && displayTitle
        ? titleTrack.phase === 'a'
          ? 'b'
          : 'a'
        : 'none';
    activeTitleTrack = {
      title: displayTitle,
      phase: nextPhase,
    };
    setTitleTrack(activeTitleTrack);
  }
  const resolvedParticipants =
    Array.isArray(participants) && participants.length > 0
      ? participants
      : [
          { id: 'character-fallback', name: fullTitle || 'Character', initials: 'CH' },
          { id: 'persona-fallback', kind: 'persona', name: 'Persona', initials: 'ME' },
        ];
  const backButtonTooltip = fullTitle
    ? `Open chats & branches in Left Tome — ${fullTitle}`
    : 'Open chats & branches in Left Tome';

  const resolvedRightInset = Math.max(0, Math.round(Number(rightTomeInset) || 0));
  const mergedStyle = {
    '--bb-topbar-right-inset': `${resolvedRightInset}px`,
    ...style,
  };

  return (
    <header
      id="top-settings-holder"
      className={`bb-topbar ${inlineRightToggle ? 'has-inline-right-action' : 'has-workspace-edge-action'} ${timelinesOpen ? 'is-timelines-open' : ''} ${className}`.trim()}
      style={mergedStyle}
      role="banner"
    >
      {/* Chat-Width Aligned Inner Bar: Open Chats flush left, Timelines + New Chat flush right */}
      <div className="bb-topbar__center" ref={setHeaderTrack}>
      {(onToggleChatList || onBackToChat) && (
        <div className="bb-topbar__back-slot">
          {isAlternateViewOpen ? (
            <Button
              variant="b1"
              size="sm"
              emphasis="filled"
              icon="arrowLeft"
              onClick={onBackToChat || onToggleChatList}
              title="Return to the currently selected chat"
            >
              Back to Chat
            </Button>
          ) : (
            <div className="bb-top-title-group">
              <Tooltip content={backButtonTooltip} placement="bottom">
                <button
                  type="button"
                  className={`bb-top-back-btn ${displayTitle ? 'has-title' : ''}`.trim()}
                  aria-label={backButtonTooltip}
                  aria-expanded={false}
                  onClick={onToggleChatList}
                >
                  <AvatarStack
                    items={resolvedParticipants}
                    size={24}
                    overlap={0.35}
                    className="bb-top-back-avatars"
                  />
                  {displayTitle && (
                    <span
                      className={`bb-top-back-title ${
                        activeTitleTrack.phase !== 'none'
                          ? `is-anim-${activeTitleTrack.phase}`
                          : ''
                      }`.trim()}
                    >
                      {displayTitle}
                    </span>
                  )}
                </button>
              </Tooltip>
              {canRenameChat && onRenameChat && (
                <Button
                  variant="b2"
                  size="sm"
                  icon={<Icon name="edit" size={13} />}
                  className="bb-top-rename-btn"
                  title="Rename current chat"
                  aria-label="Rename current chat"
                  onClick={onRenameChat}
                />
              )}
              {promptTokens !== null && <TokenCountChip tokens={promptTokens} variant="tonal" label="Total enabled prompt tokens (estimated)"
                tooltip={promptTokenBreakdown ? formatPromptTokenBreakdown(promptTokenBreakdown) : undefined} />}
            </div>
          )}
        </div>
      )}

      {/* Right Edge of Chat Width: QR Pairing + Chat Actions (Timelines + New Chat) */}
        <div className="bb-topbar__chat-actions">
          {showQrButton && onClickQrButton && (
            <Button
              variant="b1"
              size="sm"
              emphasis={qrModalOpen ? 'filled' : 'outlined'}
              icon="qr"
              className={`bb-topbar__qr-btn ${tunnelActive ? 'is-tunnel-active' : ''}`.trim()}
              title={
                tunnelActive
                  ? 'Remote Access & QR Pairing (Tunnel Active)'
                  : 'Remote Access & QR Pairing'
              }
              aria-label="Remote Access & QR Pairing"
              aria-expanded={qrModalOpen}
              onClick={onClickQrButton}
            />
          )}
          {!isDemoCard && (
            <>
              <Button
                variant="b1"
                size="sm"
                emphasis={timelinesOpen ? 'filled' : 'outlined'}
                icon="timeline"
                className="bb-topbar__action-btn"
                title={
                  timelinesOpen
                    ? 'Close Timelines and return to chat'
                    : 'Open horizontal timeline branch tree'
                }
                aria-label="Timelines"
                aria-pressed={timelinesOpen}
                onClick={onToggleTimelines}
              >
                Timelines
              </Button>
              <Button
                variant="b1"
                size="sm"
                emphasis="filled"
                icon="chatPlus"
                className="bb-topbar__action-btn"
                title="Create a new .jsonl chat from current greeting"
                aria-label="New Chat"
                onClick={onCreateNewChat}
              >
                New Chat
              </Button>
            </>
          )}
          {inlineRightToggle && rightToggle}
          <PluginButtons location="chat.header" />
        </div>
      </div>

      {!inlineRightToggle && headerActionsTarget && createPortal(rightToggle, headerActionsTarget)}
    </header>
  );
}

