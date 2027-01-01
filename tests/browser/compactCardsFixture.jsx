import React from 'react';
import { SettingsCard, SettingsGroup } from '../../src/ui/molecules/SettingsCard/SettingsCard.jsx';

export function CompactCardsFixture() {
  return <main>
    <SettingsGroup spacing="compact" className="fixture-compact-group">
      <SettingsCard title="Iconless field"><input aria-label="Iconless field" /></SettingsCard>
      <SettingsCard><span>Body-only content</span></SettingsCard>
    </SettingsGroup>
    <SettingsGroup spacing="compact" padded className="fixture-compact-padded">
      <span>Padded content</span>
    </SettingsGroup>
    <SettingsGroup>
      <SettingsCard spacing="compact" title="Standalone compact field" className="fixture-compact-card" />
      <SettingsCard icon="sliders" title="Settings row" className="fixture-settings-card">
        <span>Settings content</span>
      </SettingsCard>
    </SettingsGroup>
  </main>;
}