import React from 'react';
import { Tooltip } from '../../atoms/Tooltip/Tooltip.jsx';
import { formatCompactTokens } from './tokenCountMath.js';
import './TokenCountChip.css';

export function TokenCountChip({ tokens = 0, variant = 'text' }) {
  const count = Math.max(0, Number(tokens) || 0);
  const label = `${count.toLocaleString('en-US')} total enabled tokens (estimated)`;
  return (
    <Tooltip content={label}>
      <span className={`bb-token-count-chip${variant === 'tonal' ? ' bb-token-count-chip--tonal' : ''}`} aria-label={label}>
        {formatCompactTokens(count)}
      </span>
    </Tooltip>
  );
}