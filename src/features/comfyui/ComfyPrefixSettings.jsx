import React from 'react';
import { SettingsCard, SettingsGroup, Textarea } from '@ui/index.js';

export function ComfyPrefixSettings({ workspace }) {
  const { config, ready, savePrefixes } = workspace;
  const prefixes = { positive: '', negative: '', ...config.prefixes };
  return (
    <SettingsGroup title="Prompt Prefixes" icon="paragraph">
      {['positive', 'negative'].map((role) => (
        <SettingsCard key={role} title={role === 'positive' ? 'Positive Prefix' : 'Negative Prefix'}
          description={role === 'positive' ? 'Style and details to prepend to generated prompts' : 'Exclusions to prepend to generated negative prompts'}>
          <Textarea id={`comfy-prefix-${role}`} aria-label={`${role === 'positive' ? 'Positive' : 'Negative'} prefix`}
            value={prefixes[role]} rows={3} maxLength={1000000} disabled={!ready}
            placeholder={role === 'positive' ? 'Image style, lighting, quality…' : 'Unwanted details, artifacts…'}
            onChange={(event) => savePrefixes({ ...prefixes, [role]: event.target.value })} />
        </SettingsCard>
      ))}
    </SettingsGroup>
  );
}