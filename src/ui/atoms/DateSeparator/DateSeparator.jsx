import React from 'react';
import './DateSeparator.css';

/** A calendar boundary for chronological feeds, separate from message surfaces. */
export function DateSeparator({ label, dateTime, className = '' }) {
  return (
    <div className={`bb-date-separator ${className}`.trim()} role="separator" aria-label={label}>
      <time dateTime={dateTime}>{label}</time>
    </div>
  );
}