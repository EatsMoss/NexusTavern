import React from 'react';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { OverlayScrollArea } from '../../atoms/OverlayScrollArea/OverlayScrollArea.jsx';
import { EditorModal } from '../../organisms/EditorModal/EditorModal.jsx';
import './CategoryWorkspace.css';

const classes = (base, extra) => `${base} ${extra || ''}`.trim();

/** Composable category workspace. Navigation state and domain content belong to callers. */
export function CategoryWorkspace({ className, children, ...props }) {
  return <div {...props} className={classes('bb-category-workspace', className)}>{children}</div>;
}

export function CategoryWorkspaceSidebar({ as: Element = 'aside', className, children, ...props }) {
  return <Element {...props} className={classes('bb-category-workspace__sidebar', className)}>{children}</Element>;
}

export function CategoryWorkspaceTitle({ icon, children, actions, className }) {
  return <div className={classes('bb-category-workspace__title', className)}>
    {icon && <Icon name={icon} className="bb-category-workspace__title-icon" />}
    <h2>{children}</h2>{actions}
  </div>;
}

export function CategoryWorkspaceItem({ active, className, children, ...props }) {
  return <button type="button" {...props} className={classes(`bb-category-workspace__item${active ? ' is-active' : ''}`, className)}>{children}</button>;
}

export function CategoryWorkspaceMain({ className, children, ...props }) {
  return <section {...props} className={classes('bb-category-workspace__main', className)}>{children}</section>;
}

export function CategoryWorkspacePath({ className, children }) {
  return <div className={classes('bb-category-workspace__path', className)}>{children}</div>;
}

export function CategoryWorkspaceHeader({ title, description, titleRef, className }) {
  return <header className={classes('bb-category-workspace__header', className)}>
    <h2 ref={titleRef} tabIndex={-1}>{title}</h2>{description && <p>{description}</p>}
  </header>;
}

export function CategoryWorkspaceScroll({ className, viewportClassName, children, ...props }) {
  return <OverlayScrollArea {...props} className={classes('bb-category-workspace__scroll-wrap', className)}
    viewportClassName={classes('bb-category-workspace__scroll', viewportClassName)}>{children}</OverlayScrollArea>;
}

export function CategoryWorkspaceModal({ className = '', ...props }) {
  return <EditorModal {...props} className={classes('bb-category-workspace-modal', className)} />;
}

export function CategoryWorkspaceDestination({ item, trail, onClick, className }) {
  return <button type="button" className={classes('bb-category-workspace__destination', className)} onClick={onClick}>
    <span className="bb-category-workspace__destination-icon"><Icon name={item.icon} /></span>
    <span className="bb-category-workspace__destination-copy">
      {trail && <span className="bb-category-workspace__destination-trail">{trail}</span>}
      <span className="bb-category-workspace__destination-title">{item.title}</span>
      <span className="bb-category-workspace__destination-description">{item.description}</span>
    </span>
    <Icon name="chevronRight" className="bb-category-workspace__destination-chevron" />
  </button>;
}