import React from 'react';
import './Divider.css';

/** Material 3 horizontal divider with optional container-edge alignment. */
export function Divider({ fullBleed = false, className = '' }) {
  return <hr className={`bb-divider ${fullBleed ? 'bb-divider--full-bleed' : ''} ${className}`.trim()} />;
}