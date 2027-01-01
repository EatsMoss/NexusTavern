import React, { useSyncExternalStore } from 'react';
import { Tooltip } from '../../atoms/Tooltip/Tooltip.jsx';
import {
  cycleMessageMetadataDisplay,
  getMessageMetadataDisplaySnapshot,
  getMessageMetadataDisplayServerSnapshot,
  subscribeMessageMetadataDisplay,
} from '@core/messages/messageMetadataDisplayStore.js';
import './MessageMetadataButton.css';

const subscribeStaticDisplay = () => () => {};
const DISPLAY_LABELS = {
  time: ['time', 'time and tokens'],
  'time-tokens': ['time and tokens', 'time, tokens and response duration'],
  'time-tokens-duration': ['time, tokens and response duration', 'time'],
};

/** A semantic timestamp with optional, shared cycling of permanently visible metadata. */
export function MessageMetadataButton({
  timestamp,
  messageNumber,
  tokens = 0,
  durationLabel = null,
  tooltip,
  cycleDisplay = false,
  className = '',
  timeClassName = '',
}) {
  const display = useSyncExternalStore(
    cycleDisplay ? subscribeMessageMetadataDisplay : subscribeStaticDisplay,
    cycleDisplay ? getMessageMetadataDisplaySnapshot : getMessageMetadataDisplayServerSnapshot,
    getMessageMetadataDisplayServerSnapshot,
  );
  const [currentLabel, nextLabel] = DISPLAY_LABELS[display];
  const tokenCount = typeof tokens === 'number' && Number.isFinite(tokens) ? Math.max(0, tokens) : 0;

  return (
    <Tooltip content={tooltip} placement="bottom" toggleOnTap={!cycleDisplay} rich>
      <button
        type="button"
        className={`bb-message-metadata ${className}`.trim()}
        data-metadata-display={cycleDisplay ? display : undefined}
        aria-label={cycleDisplay
          ? `Message #${messageNumber} metadata. Showing ${currentLabel}. Click to show ${nextLabel}.`
          : `Message #${messageNumber} metadata`}
        onClick={(event) => {
          event.stopPropagation();
          if (cycleDisplay) cycleMessageMetadataDisplay();
        }}
        onDoubleClick={(event) => event.stopPropagation()}
      >
        <time
          className={timeClassName || undefined}
          dateTime={timestamp.dateTime || undefined}
          aria-label={timestamp.fullLabel || undefined}
        >
          {timestamp.label}
        </time>
        {cycleDisplay && display !== 'time' && (
          <span className="bb-message-metadata__detail">
            <span className="bb-message-metadata__separator" aria-hidden="true">·</span>
            {tokenCount} tok
          </span>
        )}
        {cycleDisplay && display === 'time-tokens-duration' && durationLabel && (
          <span className="bb-message-metadata__detail">
            <span className="bb-message-metadata__separator" aria-hidden="true">·</span>
            {durationLabel}
          </span>
        )}
      </button>
    </Tooltip>
  );
}