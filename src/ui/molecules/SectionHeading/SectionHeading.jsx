import React from 'react';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import './SectionHeading.css';

/** Shared section title; page titles and individual setting labels use their own type roles. */
export function SectionHeading({
  title,
  icon = 'folder',
  as: Component = 'span',
  children,
  className = '',
}) {
  return (
    <Component className={`bb-section-heading ${className}`.trim()}>
      {icon !== false && <Icon name={icon || 'folder'} size={13} className="bb-section-heading__icon" />}
      <span className="bb-section-heading__text">{title}</span>
      {children}
    </Component>
  );
}