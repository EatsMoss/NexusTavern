import React, { useState } from 'react';
import { LayoutAndSurfacesSection } from '../../src/features/customization/sections/LayoutAndSurfacesSection.jsx';
import { normalizeCustomizationConfig } from '../../src/core/customization/customizationDefaults.js';
import { buildDerivedTavernPalette } from '../../src/core/customization/paletteEngine.js';
import { resolveMessageSurfaceDomVars } from '../../src/core/customization/customizationDom.js';
import { ChatMessageCard } from '../../src/ui/organisms/ChatMessageCard/ChatMessageCard.jsx';
import '../../src/ui/atoms/PearlescentShader/PearlescentShader.css';

export function MessageOpacityFixture() {
  const [config, setConfig] = useState(() => normalizeCustomizationConfig({ mesBgOpacity: 100 }));
  const derivedPalette = buildDerivedTavernPalette(config);
  const { vars } = resolveMessageSurfaceDomVars(config, derivedPalette, { lowGpu: config.system.lowGpu });
  const message = { id: 'opacity', text: 'Readable message text', name: 'Fixture', attachments: [] };
  return <main style={{ ...vars, '--bb-page-border-subtle': 'rgba(100, 120, 140, 0.4)',
    '--bb-page-border-strong': 'rgba(100, 120, 140, 0.8)', '--bb-accent-border': 'rgb(100, 120, 140)',
    '--bb-page-card-bg': '#202030', '--bb-accent-surface-top': '#304050', maxWidth: 720, margin: '12px auto' }}>
    <LayoutAndSurfacesSection visibleKeys={new Set(['stage-message-glass'])}
      customization={{ config, derivedPalette, updateConfig: (patch) => setConfig((previous) => normalizeCustomizationConfig({ ...previous, ...patch })) }} />
    <section aria-label="History card"><ChatMessageCard message={message} multiSelectActive /></section>
    <section aria-label="Selected card"><ChatMessageCard message={message} multiSelectActive multiSelected /></section>
    <section aria-label="Latest reply" className="bb-pearl-shader bb-pearl-shader--last-message bb-pearl-shader--off">
      <ChatMessageCard message={message} isLast />
    </section>
    <section aria-label="Standalone last card"><ChatMessageCard message={message} isLast /></section>
    <section aria-label="Latest effect" className="bb-pearl-shader bb-pearl-shader--last-message">
      <div className="bb-pearl-shader__fallback" />
      <div className="bb-pearl-shader__content">Reply effect preview</div>
    </section>
    <button onClick={() => setConfig((previous) => normalizeCustomizationConfig({ ...previous, system: { ...previous.system, lowGpu: true } }))}>Low GPU mode</button>
    <output aria-label="Opacity config">{config.mesBgOpacity}</output>
  </main>;
}