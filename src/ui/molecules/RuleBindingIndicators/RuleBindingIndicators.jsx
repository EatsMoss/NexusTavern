import React from 'react';
import { AvatarStack } from '../AvatarStack/AvatarStack.jsx';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { Tooltip } from '../../atoms/Tooltip/Tooltip.jsx';
import './RuleBindingIndicators.css';

/** Compact, reusable character and prompt-preset binding indicators. */
export function RuleBindingIndicators({ characters = [], presets = [], size = 20 }) {
  if (!characters.length && !presets.length) return null;
  return (
    <span className="bb-rule-bindings" style={{ '--bb-rule-binding-size': `${size}px` }}>
      <AvatarStack size={size} maxVisible={3} overlap={0.35}
        items={characters.map((character) => ({
          id: character.avatar || character.id,
          name: character.name || character.avatar,
          avatarUrl: character.thumbnailUrl || character.avatarUrl,
          title: `Linked to ${character.name || character.avatar}`,
        }))} />
      {presets.length > 0 && (
        <Tooltip content={`Linked presets: ${presets.join(', ')}`}>
          <span className="bb-rule-bindings__preset" role="img"
            aria-label={`Linked presets: ${presets.join(', ')}`} tabIndex={0}>
            <Icon name="sliders" size={Math.round(size * 0.65)} />
          </span>
        </Tooltip>
      )}
    </span>
  );
}