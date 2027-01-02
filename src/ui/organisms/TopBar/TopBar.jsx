import { PluginButtons } from '../../molecules/PluginButtons/PluginButtons.jsx';
import React, { useCallback, useContext, useEffect, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { WorkspaceHeaderContext } from '../../layouts/WorkspaceLayout/workspaceHeaderContext.js';
import { Icon } from '@ui/atoms/Icon/Icon.jsx';
import { Button } from '@ui/atoms/Button/Button.jsx';
import { Tooltip } from '@ui/atoms/Tooltip/Tooltip.jsx';
import { AvatarStack } from '@ui/molecules/AvatarStack/AvatarStack.jsx';
import { PopoverSheet } from '@ui/molecules/PopoverSheet/PopoverSheet.jsx';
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
 * - The inner header track aligns strictly with the chat column width (`--bb-chat-surface-width`),
 *   keeping the chat title pill (with embedded token chip) strictly centered at all times.
 */
export function TopBar({
  rightOpen = false,
  onToggleRight,
  rightTomeInset = 0,
  chatTitle = '',
  promptTokens = null,
  promptTokenBreakdown = null,
  participants = [],
  onToggleChatList,
  chatPopoverOpen = false,
  onChatPopoverOpenChange = null,
  chatPopoverTitle = 'Chat Info',
  chatPopoverContent = null,
  chatPopoverWidth = 420,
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
  const [leftActionsEl, setLeftActionsEl] = useState(null);
  const [rightActionsEl, setRightActionsEl] = useState(null);
  const [sideClearance, setSideClearance] = useState(0);
  const inlineRightToggle = useTopBarRightToggle(headerTrack, headerActionsTarget);

  const measureSideClearance = useCallback(() => {
    if (!headerTrack) {
      setSideClearance(0);
      return;
    }
    const trackRect = headerTrack.getBoundingClientRect();
    const leftRect = leftActionsEl?.getBoundingClientRect();
    const rightRect = rightActionsEl?.getBoundingClientRect();
    const leftClearance = leftRect && leftRect.width > 0 ? Math.max(0, leftRect.right - trackRect.left) : 0;
    const rightClearance = rightRect && rightRect.width > 0 ? Math.max(0, trackRect.right - rightRect.left) : 0;
    const maxSide = Math.max(leftClearance, rightClearance);
    const next = maxSide > 0 ? Math.ceil(maxSide + 8) : 0;
    setSideClearance((prev) => (prev === next ? prev : next));
  }, [headerTrack, leftActionsEl, rightActionsEl]);

  useLayoutEffect(() => {
    measureSideClearance();
  }, [measureSideClearance, showQrButton, isDemoCard, inlineRightToggle, timelinesOpen]);

  useEffect(() => {
    if (!headerTrack || typeof ResizeObserver === 'undefined') return undefined;
    let frame = null;
    const observer = new ResizeObserver(() => {
      if (frame !== null) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        measureSideClearance();
      });
    });
    observer.observe(headerTrack);
    if (leftActionsEl) observer.observe(leftActionsEl);
    if (rightActionsEl) observer.observe(rightActionsEl);
    return () => {
      observer.disconnect();
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [headerTrack, leftActionsEl, rightActionsEl, measureSideClearance]);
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
  const backButtonTooltip = chatPopoverContent
    ? fullTitle
      ? `Chat info & details — ${fullTitle}`
      : 'Chat info & details'
    : fullTitle
      ? `Open chats & branches in Left Tome — ${fullTitle}`
      : 'Open chats & branches in Left Tome';

  const resolvedRightInset = Math.max(0, Math.round(Number(rightTomeInset) || 0));
  const mergedStyle = {
    '--bb-topbar-right-inset': `${resolvedRightInset}px`,
    '--bb-topbar-side-clearance': `${sideClearance}px`,
    ...style,
  };

  const hasTokens = promptTokens !== null;
  const pillContent = (
    <>
      <Tooltip content={backButtonTooltip} placement="bottom">
        <span className="bb-top-back-main">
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
        </span>
      </Tooltip>
      {hasTokens && (
        <TokenCountChip tokens={promptTokens} variant="tonal" label="Total enabled prompt tokens (estimated)"
          tooltip={promptTokenBreakdown ? formatPromptTokenBreakdown(promptTokenBreakdown) : undefined} />
      )}
    </>
  );

  return (
    <header
      id="top-settings-holder"
      className={`bb-topbar ${inlineRightToggle ? 'has-inline-right-action' : 'has-workspace-edge-action'} ${timelinesOpen ? 'is-timelines-open' : ''} ${className}`.trim()}
      style={mergedStyle}
      role="banner"
    >
      {/* Chat-Width Aligned Inner Bar: Left (Timelines + QR), Center (AvatarStack + Chat Title + Tokens Pill), Right (New Chat) */}
      <div className="bb-topbar__center" ref={setHeaderTrack}>
        {/* Left Edge of Chat Width: Timelines / Back to chat + QR Pairing */}
        <div className="bb-topbar__left-actions" ref={setLeftActionsEl}>
          {!isDemoCard && (
            <Button
              variant="b1"
              size="sm"
              emphasis={timelinesOpen ? 'filled' : 'outlined'}
              icon={timelinesOpen ? 'arrowLeft' : 'timeline'}
              className="bb-topbar__action-btn"
              title={
                timelinesOpen
                  ? 'Return to the currently selected chat'
                  : 'Open horizontal timeline branch tree'
              }
              aria-label={timelinesOpen ? 'Back to chat' : 'Timelines'}
              aria-pressed={timelinesOpen ? undefined : false}
              onClick={timelinesOpen ? onBackToChat || onToggleTimelines : onToggleTimelines}
            >
              {timelinesOpen ? 'Back to chat' : 'Timelines'}
            </Button>
          )}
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
        </div>

        {/* Center: AvatarStack + Chat Title (opens Chat Info / Group Popover) or Back to Chat */}
        {(onToggleChatList || onBackToChat || chatPopoverContent) && (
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
              chatPopoverContent ? (
                <PopoverSheet
                  open={chatPopoverOpen}
                  onOpenChange={onChatPopoverOpenChange}
                  align="center"
                  width={chatPopoverWidth}
                  maxHeight="76vh"
                  title={chatPopoverTitle}
                  popoverClassName="bb-topbar-chat-popover"
                  renderTrigger={({ open, toggle }) => (
                    <button
                      type="button"
                      data-topbar-chat-trigger="true"
                      className={`bb-top-back-btn ${displayTitle ? 'has-title' : ''} ${hasTokens ? 'has-tokens' : ''} ${open ? 'is-open' : ''}`.trim()}
                      aria-label={backButtonTooltip}
                      aria-haspopup="dialog"
                      aria-expanded={open}
                      onClick={toggle}
                    >
                      {pillContent}
                      <Icon name="chevronDown" size={13} className="bb-top-back-chevron" />
                    </button>
                  )}
                >
                  {chatPopoverContent}
                </PopoverSheet>
              ) : (
                <button
                  type="button"
                  data-topbar-chat-trigger="true"
                  className={`bb-top-back-btn ${displayTitle ? 'has-title' : ''} ${hasTokens ? 'has-tokens' : ''}`.trim()}
                  aria-label={backButtonTooltip}
                  aria-expanded={false}
                  onClick={onToggleChatList}
                >
                  {pillContent}
                </button>
              )
            )}
          </div>
        )}

        {/* Right Edge of Chat Width: New Chat + Inline Right Toggle + Plugin Buttons */}
        <div className="bb-topbar__chat-actions" ref={setRightActionsEl}>
          {!isDemoCard && (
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
          )}
          {inlineRightToggle && rightToggle}
          <PluginButtons location="chat.header" />
        </div>
      </div>

      {!inlineRightToggle && headerActionsTarget && createPortal(rightToggle, headerActionsTarget)}
    </header>
  );
}

