import React from 'react';
import { PopoverSheet } from '../PopoverSheet/PopoverSheet.jsx';
import './ImageGenerationSettingsControl.css';

export function ImageGenerationSettingsControl({ disabled = false, children }) {
  return <PopoverSheet icon="settings" title="Generation Settings" size="sm"
    align="left" width={420} disabled={disabled} appearance="picker"
    maxHeight="min(500px, calc(var(--bb-visual-viewport-height, 100dvh) - 16px))"
    triggerClassName="bb-image-generation-settings-trigger"
    popoverClassName="bb-image-generation-settings">
    {children}
  </PopoverSheet>;
}