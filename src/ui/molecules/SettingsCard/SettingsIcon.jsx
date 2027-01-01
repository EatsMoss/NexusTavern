import React from 'react';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import './SettingsIcon.css';

export function SettingsIcon({ name, className = '' }) {
  return <span className={`bb-settings-row-icon ${className}`.trim()} aria-hidden="true">
    <Icon name={name} />
  </span>;
}