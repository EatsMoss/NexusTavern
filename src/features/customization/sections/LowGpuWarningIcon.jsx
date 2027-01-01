import React from 'react';
import { Icon, Tooltip } from '@ui/index.js';
import './LowGpuWarningIcon.css';

export const LOW_GPU_WARNING_TOOLTIP =
  'Enabling this while Low-GPU Mode is active may increase GPU usage';

export function LowGpuWarningIcon({
  visible = false,
  content = LOW_GPU_WARNING_TOOLTIP,
}) {
  if (!visible) return null;

  return (
    <Tooltip content={content} placement="top">
      <span
        className="bb-low-gpu-warning-icon"
        role="img"
        aria-label={content}
        tabIndex={0}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <Icon name="warning" size={15} />
      </span>
    </Tooltip>
  );
}
