import React from 'react';
import { MessageRecapBox } from '../MessageRecapBox/MessageRecapBox.jsx';

/** Final image prompt with the shared collapsed presentation and optional inline editing. */
export function ImagePromptBox({ prompt = '', onSavePrompt, disabled = false, className = '' }) {
  return (
    <MessageRecapBox
      recapText={prompt}
      label="Image Prompt"
      icon="images"
      onSaveRecap={disabled ? undefined : onSavePrompt}
      editLabel="Edit Image Prompt"
      saveLabel="Save Prompt"
      editorPlaceholder="Final positive prompt for the next image swipe..."
      helpTooltip="Final positive prompt, including prefixes and review edits. Save changes to use this exact text for the next image swipe."
      className={className}
    />
  );
}