import React from 'react';
import { Badge } from '../../atoms/Badge/Badge.jsx';
import { formatCompactTokens } from './tokenCountMath.js';
import './TokenCountChip.css';

export function TokenCountChip({ tokens = 0, variant = 'neutral', label = 'Estimated tokens', tooltip: tooltipOverride, prefix = '', icon = 'tokenStack', className = '' }) {
  const count = Math.max(0, Number(tokens) || 0);
  const tooltip = tooltipOverride ?? `${label}: ${count.toLocaleString('en-US')}`;
  return (
    <Badge size="sm" mono counter icon={icon} iconSize={11 * 1.15} variant={variant === 'text' || variant === 'tonal' ? 'neutral' : variant}
      title={tooltip} aria-label={tooltip} className={`bb-token-count-chip ${className}`.trim()}>
      {prefix}{formatCompactTokens(count)}
    </Badge>
  );
}

export function CharacterCountChip({ count = 0 }) {
  const value = Math.max(0, Number(count) || 0);
  const label = `Characters: ${value.toLocaleString('en-US')}`;
  return (
    <Badge size="sm" mono counter icon="font" iconSize={11 * 1.15} title={label} aria-label={label} className="bb-character-count-chip">
      {formatCompactTokens(value)}
    </Badge>
  );
}