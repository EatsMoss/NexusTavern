import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { Badge } from '../../atoms/Badge/Badge.jsx';
import { TokenCountChip } from '../TokenCountChip/TokenCountChip.jsx';
import { Button } from '../../atoms/Button/Button.jsx';
import { Textarea } from '../../atoms/Input/Input.jsx';
import { Tooltip } from '../../atoms/Tooltip/Tooltip.jsx';
import { OverlayScrollArea } from '../../atoms/OverlayScrollArea/OverlayScrollArea.jsx';
import { estimateTextTokens } from '@core/presets/tokenEstimator.js';
import { normalizeMessageDisclosureWidth } from '@core/messages/messageDisclosurePresentation.js';
import './MessageRecapBox.css';

/**
 * MessageRecapBox — shared M3 Think and Scene Recap surface.
 * Displays token footprint, optional metadata and compression state,
 * a collapsible body, and an independent inline editor.
 * The reading variant keeps token counts and help inside the expanded state.
 */
export function MessageRecapBox({
  recapText = '',
  editorText = recapText,
  isStreaming = false,
  isCompressed = false,
  compressedTooltip = 'Full <story> block is stripped at this depth — only this recap is sent in prompt context.',
  defaultOpen = false,
  open,
  onOpenChange,
  tokenContext = null,
  onSaveRecap,
  editLabel = 'Quick-edit scene recap',
  saveLabel = 'Save Recap',
  editorPlaceholder = 'Concise past-tense English recap...',
  label = 'Scene Recap',
  icon = 'scissors',
  streamingLabel = 'Writing recap…',
  animateStreamingLabel = false,
  emptyLabel = 'Writing English recap…',
  tokenLabel = 'Estimated recap tokens',
  metaLabel,
  helpTooltip,
  children,
  extraContent = null,
  variant = 'boxed',
  disclosureWidth = null,
  className = '',
}) {
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const isOpen = open ?? internalOpen;
  const setIsOpen = (nextOpen) => {
    if (open === undefined) setInternalOpen(nextOpen);
    onOpenChange?.(nextOpen);
  };
  const [isEditing, setIsEditing] = useState(false);
  const [draftRecap, setDraftRecap] = useState(editorText);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  useEffect(() => {
    if (!isEditing) {
      setDraftRecap(editorText);
    }
  }, [editorText, isEditing]);

  const recapTokens = useMemo(
    () => estimateTextTokens(recapText, tokenContext),
    [recapText, tokenContext],
  );

  const canEdit = Boolean(onSaveRecap) && !isStreaming;
  const effectiveOpen = isOpen || isEditing;
  const isReading = variant === 'reading';
  const showDetails = !isReading || effectiveOpen;

  const handleStartEdit = (e) => {
    e.stopPropagation();
    if (!canEdit) return;
    setDraftRecap(editorText);
    setIsEditing(true);
    setIsOpen(true);
  };

  const handleCancelEdit = () => {
    setDraftRecap(editorText);
    setIsEditing(false);
  };

  const handleSaveEdit = async () => {
    if (!onSaveRecap || savingRef.current || isStreaming) return;
    savingRef.current = true;
    setSaving(true);
    try {
      const ok = await onSaveRecap(draftRecap);
      if (ok !== false) {
        setIsEditing(false);
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const barTooltipContent = useMemo(
    () => (
      <div className="bb-m3-tooltip-detail">
        <div className="bb-m3-tooltip-detail__head">
          <Icon name="scissors" size={11} />
          <span>Scene Recap • Context Saver</span>
        </div>
        <div className="bb-m3-tooltip-detail__row">
          <span className="bb-m3-tooltip-detail__label">Purpose</span>
          <span className="bb-m3-tooltip-detail__value">
            Concise English summary of this turn used to save context tokens in long roleplay chats.
          </span>
        </div>
        <div className="bb-m3-tooltip-detail__row">
          <span className="bb-m3-tooltip-detail__label">Status</span>
          <span className="bb-m3-tooltip-detail__value">
            {isStreaming
              ? 'Generating English recap for this reply…'
              : isCompressed
                ? compressedTooltip
                : 'Recent turn — full <story> prose is still active; once deeper in history, only this recap will be sent.'}
          </span>
        </div>
      </div>
    ),
    [isStreaming, isCompressed, compressedTooltip],
  );

  if (!recapText && !isStreaming && !extraContent) return null;

  const toggleOpen = () => {
    if (saving) return;
    if (isEditing) {
      handleCancelEdit();
    }
    setIsOpen(!isOpen);
  };

  return (
    <div
      className={[
        'bb-recap-box',
        isReading ? 'bb-recap-box--reading' : '',
        effectiveOpen ? 'bb-recap-box--open' : '',
        isStreaming ? 'bb-recap-box--streaming' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      data-collapsed-width={normalizeMessageDisclosureWidth(disclosureWidth) || undefined}
      onClick={(e) => e.stopPropagation()}
    >
      <div
        className="bb-recap-box__bar"
        role="button"
        tabIndex={0}
        aria-expanded={effectiveOpen}
        aria-label={isStreaming ? streamingLabel : label}
        onClick={toggleOpen}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            toggleOpen();
          }
        }}
      >
        <span className="bb-recap-box__toggle">
          <Icon name={icon} size={18} className="bb-recap-box__icon" />
          <span className="bb-recap-box__label">
            {isStreaming && animateStreamingLabel ? (
              <span key={streamingLabel} className="bb-recap-box__live-heading">
                {streamingLabel}
              </span>
            ) : isStreaming ? streamingLabel : label}
          </span>
          {showDetails && recapTokens > 0 && (
            <TokenCountChip tokens={recapTokens} prefix="~" label={tokenLabel} />
          )}
          {metaLabel && (
            isReading ? (
              <span className="bb-recap-box__meta">{metaLabel}</span>
            ) : (
              <Badge size="xs" variant="tonal" mono>{metaLabel}</Badge>
            )
          )}
          {isCompressed && !isStreaming && (
            <Badge
              size="xs"
              variant="tonal"
              mono
              className="bb-recap-box__chip bb-recap-box__chip--compressed"
            >
              Compressed
            </Badge>
          )}
          {showDetails && (
            <Tooltip content={helpTooltip ?? barTooltipContent} rich placement="top" delayMs={80}>
              <span
                className="bb-recap-box__help bb-m3-help-indicator"
                tabIndex={0}
                aria-label={`What is ${label}?`}
                onClick={(e) => e.stopPropagation()}
              >
                <Icon name="helpCircle" size={17} />
              </span>
            </Tooltip>
          )}
        </span>

        <div className="bb-recap-box__actions">
          {effectiveOpen && canEdit && !isEditing && (
            <Tooltip content={editLabel} placement="top">
              <Button
                variant="b2"
                size="sm"
                icon={<Icon name="edit" size={15} />}
                className="bb-recap-box__icon-btn"
                aria-label={editLabel}
                onClick={handleStartEdit}
              />
            </Tooltip>
          )}
          <span
            className={`bb-recap-box__chevron-wrap ${effectiveOpen ? 'is-open' : ''}`}
            aria-hidden="true"
          >
            <Icon name="chevronDown" size={19} />
          </span>
        </div>
      </div>

      {effectiveOpen &&
        (children != null ? children : isEditing ? (
          <div className="bb-recap-box__editor">
            <Textarea
              rows={4}
              value={draftRecap}
              onChange={(e) => setDraftRecap(e.target.value)}
              placeholder={editorPlaceholder}
              aria-label={label}
              disabled={saving}
            />
            <div className="bb-recap-box__editor-actions">
              <Button
                variant="b1"
                emphasis="outlined"
                size="sm"
                disabled={saving}
                onClick={handleCancelEdit}
              >
                Cancel
              </Button>
              <Button
                variant="b1"
                emphasis="filled"
                size="sm"
                icon="check"
                disabled={saving}
                onClick={handleSaveEdit}
              >
                {saveLabel}
              </Button>
            </div>
          </div>
        ) : (
          <OverlayScrollArea
            viewportClassName="bb-recap-box__body"
            variant="compact"
            watchValue={recapText}
          >
            {recapText || emptyLabel}
          </OverlayScrollArea>
        ))}
      {effectiveOpen && extraContent}
    </div>
  );
}
