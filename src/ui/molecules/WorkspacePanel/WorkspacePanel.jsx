import React from 'react';
import './WorkspacePanel.css';

export function WorkspacePanel({ as: Component = 'section', rounded = true, className = '', children, ...props }) {
  return (
    <Component className={`${rounded ? 'bb-workspace-panel ' : ''}${className}`.trim()} {...props}>
      {children}
    </Component>
  );
}