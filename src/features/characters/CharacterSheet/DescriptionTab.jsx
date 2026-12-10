import React from 'react';
import {
  Button,
  Icon,
  MarkdownEditor,
} from '@ui/index.js';

export function DescriptionTab({
  description = '',
  spoilerBlur = false,
  onChangeDescription,
  onToggleSpoilerBlur,
}) {
  const isBlurredNow = Boolean(spoilerBlur);

  const spoilerActions = (
    <Button
      variant="b2"
      size="sm"
      icon={spoilerBlur ? 'eyeOff' : 'eye'}
      active={spoilerBlur}
      onClick={() => onToggleSpoilerBlur?.(!spoilerBlur)}
      title={
        spoilerBlur
          ? 'Spoiler Shield is ON for this character — click to disable'
          : 'Enable Spoiler Shield to blur description for blind roleplay'
      }
    >
      Spoiler Blur
    </Button>
  );

  return (
    <div className="bb-cs-fill-tab">
      <div className={`bb-cs-desc-stage ${isBlurredNow ? 'is-blurred' : ''}`}>
        <div className="bb-cs-desc-editor-holder">
          <MarkdownEditor
            label="Character Description"
            labelIcon="addressCard"
            headerActions={spoilerActions}
            fillHeight
            value={description}
            onChange={onChangeDescription}
            placeholder="Write {{char}}'s core persona, appearance, lore, and behavioral traits..."
          />
        </div>

        {isBlurredNow && (
          <div className="bb-cs-spoiler-veil">
            <div className="bb-cs-spoiler-veil__card">
              <Icon name="eyeOff" size={20} />
              <div className="bb-cs-spoiler-veil__title">Spoiler Shield Active</div>
              <div className="bb-cs-spoiler-veil__sub">
                Character description is blurred for blind roleplay.
              </div>
              <div className="bb-cs-spoiler-veil__actions">
                <Button
                  variant="b1"
                  size="sm"
                  emphasis="tonal"
                  icon="eye"
                  onClick={() => onToggleSpoilerBlur?.(false)}
                >
                  Disable Blur
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
