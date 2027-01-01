import React from 'react';
import { AmbientSurfaceLight } from '../../atoms/AmbientStageLights/AmbientSurfaceLight.jsx';
import './WorkspacePanel.css';

export function WorkspacePanel({ as: Component = 'section', rounded = true, ambient = rounded, className = '', children, ...props }) {
  return (
    <Component className={`${rounded ? 'bb-workspace-panel ' : ''}${className}`.trim()} {...props}>
      {ambient && <AmbientSurfaceLight />}
      {children}
    </Component>
  );
}