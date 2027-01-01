import React, { createContext, useContext, useSyncExternalStore } from 'react';
import { Button } from '../../atoms/Button/Button.jsx';
import { Badge } from '../../atoms/Badge/Badge.jsx';
import { Icon, hasIcon } from '../../atoms/Icon/Icon.jsx';
import { Tooltip } from '../../atoms/Tooltip/Tooltip.jsx';
import './PluginButtons.css';

export const PluginButtonContext = createContext(null);
const noop = () => () => {};
const zero = () => 0;

/** Own subscription bypasses the message card's memo comparator without subscribing the text renderer. */
export function PluginButtons({ location, messageId, disabled = false, presentation = 'buttons', onInvoked }) {
  const host = useContext(PluginButtonContext);
  useSyncExternalStore(host?.subscribe ?? noop, host?.getRevision ?? zero, zero);
  const entries = host?.list(location) ?? [];
  if (!entries.length) return null;
  return <div role="group" aria-label={`Plugin ${location} actions`}
    className={`bb-plugin-buttons bb-plugin-buttons--${presentation}`} data-plugin-button-location={location}>
    {entries.map((entry) => {
      const icon = hasIcon(entry.icon) ? <Icon name={entry.icon} size={20} />
        : <span aria-hidden="true" className="bb-plugin-buttons__symbol">{entry.icon}</span>;
      const badge = entry.badge !== undefined && entry.badge !== ''
        ? <Badge size="xs" variant="tonal" className="bb-plugin-buttons__badge">{entry.badge}</Badge> : null;
      const invoke = () => { try { host.invoke(entry.key, entry.version, messageId); onInvoked?.(); } catch { /* Stale or revoked click. */ } };
      if (presentation === 'rail' || presentation === 'drawer') return <Tooltip key={entry.key} content={entry.tooltip ?? entry.label}>
        <button type="button" disabled={disabled} aria-label={entry.label} onClick={invoke}
          className={presentation === 'rail' ? 'bb-navigation-rail__item' : 'bb-nav-drawer__item'}>
          <span className={presentation === 'rail' ? 'bb-navigation-rail__indicator' : 'bb-nav-drawer__item-icon'}>{icon}{badge}</span>
          <span className={presentation === 'rail' ? 'bb-navigation-rail__label' : 'bb-nav-drawer__item-label'}>{entry.label}</span>
        </button>
      </Tooltip>;
      return <span key={entry.key} className="bb-plugin-buttons__control">
        <Button type="button" variant="b2" size={presentation === 'floating' ? 'lg' : 'sm'}
          className={presentation === 'floating' ? 'bb-plugin-buttons__fab' : ''}
          icon={icon} disabled={disabled} aria-label={entry.label} title={entry.tooltip ?? entry.label} onClick={invoke} />
        {badge}
      </span>;
    })}
  </div>;
}