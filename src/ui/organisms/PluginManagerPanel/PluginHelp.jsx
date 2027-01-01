import React from 'react';
import { Tooltip } from '../../atoms/Tooltip/Tooltip.jsx';
import { Icon } from '../../atoms/Icon/Icon.jsx';

export function PluginHelp({ label, children }) {
  const content = <div className="bb-m3-tooltip-detail">
    <div className="bb-m3-tooltip-detail__head"><Icon name="helpCircle" size={11} /><span>{label}</span></div>
    <div className="bb-m3-tooltip-detail__row">
      <span className="bb-m3-tooltip-detail__label">Info</span>
      <span className="bb-m3-tooltip-detail__value">{children}</span>
    </div>
  </div>;
  return <Tooltip content={content} rich placement="top" delayMs={80}>
    <button type="button" className="bb-m3-help-indicator" aria-label={label} onClick={(event) => event.stopPropagation()}>
      <Icon name="helpCircle" size={17} />
    </button>
  </Tooltip>;
}
