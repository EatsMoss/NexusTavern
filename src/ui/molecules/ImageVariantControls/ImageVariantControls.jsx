import React from 'react';
import { Button } from '../../atoms/Button/Button.jsx';
import { IconToggleButton } from '../IconToggleGroup/IconToggleGroup.jsx';
import './ImageVariantControls.css';

/** Independent image navigation; the caller owns persistence and generation. */
export function ImageVariantControls({ index = 0, count = 1, randomSeed = true,
  limitHeight = true, disabled = false, seedDisabled = false, optionsBusy = false,
  onHeightLimitChange, onSeedChange, onSelect, onGenerate }) {
  const hasNext = index + 1 < count;
  return (
    <div className="bb-image-variant-controls" role="group" aria-label="Image variants">
      <IconToggleButton icon={limitHeight ? 'frameLock' : 'frameUnlock'} variant="ghost" size="md"
        label="Limit Generated Image Height" active={limitHeight}
        disabled={disabled || seedDisabled || !onHeightLimitChange} busy={optionsBusy}
        onToggle={onHeightLimitChange} />
      <IconToggleButton icon="seedRotation" variant="ghost" size="md"
        label="Random Seed on Swipe" active={randomSeed}
        disabled={disabled || seedDisabled || !onSeedChange} busy={optionsBusy} onToggle={onSeedChange} />
      <Button variant="b2" size="md" icon="chevronLeft" className="bb-chat-msg-card__ctrl-btn" aria-label="Previous image variant"
        disabled={disabled || index <= 0 || !onSelect} onClick={() => onSelect?.(index - 1)} />
      <span className="bb-chat-msg-card__swipe-count">{index + 1} / {count}</span>
      <Button variant="b2" size="md" icon="chevronRight"
        className={`bb-chat-msg-card__ctrl-btn${hasNext ? '' : ' is-generate-next'}`}
        aria-label={hasNext ? 'Next image variant' : 'Generate image variant'}
        disabled={disabled || (hasNext ? !onSelect : !onGenerate)}
        onClick={() => hasNext ? onSelect?.(index + 1) : onGenerate?.()} />
    </div>
  );
}