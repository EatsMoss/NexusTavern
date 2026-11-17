import React, { useState, useEffect } from 'react';
import './PersonaChip.css';

/**
 * M3 Inline Persona Selector Trigger — clean label + circular 1:1 avatar.
 */
export function PersonaChip({
  name = 'User',
  avatarUrl = null,
  initials = '',
  title = 'Persona Management',
  disabled = false,
  className = '',
  onClick,
  ...rest
}) {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [avatarUrl]);

  const resolvedInitials =
    initials || String(name || 'ME').trim().slice(0, 2).toUpperCase() || 'ME';
  const showImage = Boolean(avatarUrl) && !imgError;

  return (
    <button
      type="button"
      disabled={disabled}
      title={title}
      aria-label={title ? `${title}: ${name}` : name}
      onClick={onClick}
      className={`bb-persona-chip ${className}`.trim()}
      {...rest}
    >
      <span className="bb-persona-chip__label">{name}</span>
      <span className="bb-persona-chip__avatar" aria-hidden="true">
        {showImage ? (
          <img
            src={avatarUrl}
            alt=""
            draggable={false}
            className="bb-persona-chip__img"
            onError={() => setImgError(true)}
          />
        ) : (
          <span className="bb-persona-chip__initials">{resolvedInitials}</span>
        )}
      </span>
    </button>
  );
}


