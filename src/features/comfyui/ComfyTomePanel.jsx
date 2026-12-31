import React, { useEffect, useState } from 'react';
import { Badge, Button, FileImportField, Input, PanelScreenHeader, ProgressIndicator, SettingsCard, SettingsGroup, Switch, Textarea } from '@ui/index.js';
import './ComfyTomePanel.css';
import { ComfyWorkflowFields } from './ComfyWorkflowFields.jsx';
import { ComfyPrefixSettings } from './ComfyPrefixSettings.jsx';

export function ComfyTomePanel({ workspace, onBack, hideBackButton = false }) {
  const { config, connection, busy, ready } = workspace;
  const [address, setAddress] = useState(config.address);
  useEffect(() => { setAddress(config.address); }, [config.address]);
  const connected = Boolean(connection && connection.address === address.trim().replace(/\/+$/, ''));
  const imported = config.imported;
  return (
    <section className="bb-comfy-panel is-subscreen">
      <PanelScreenHeader
        title="ComfyUI"
        icon="images"
        onBack={onBack}
        hideBackButton={hideBackButton}
        backLabel="Back to Plugins"
        subtitle={connected ? `ComfyUI ${connection.version} · ${connection.nodeDefinitionCount} node types` : 'Connect and import a workflow PNG or API JSON'}
        badge={<Badge variant={connected ? 'tonal' : 'neutral'} size="sm" mono>{connected ? 'Connected' : 'Offline'}</Badge>}
        actions={<Switch bare checked={config.enabled} disabled={busy || !ready} onChange={workspace.toggle} title="Enable ComfyUI" />}
      />
      {busy && <ProgressIndicator variant="linear" size="sm" overlay="top" ariaLabel="Checking ComfyUI" />}
      <div className="bb-comfy-panel__body">
      <SettingsGroup title="Connection" icon="plug" padded>
        <form className="bb-comfy-panel__connection" onSubmit={(event) => { event.preventDefault(); workspace.connect(address); }}>
          <Input id="comfy-address" aria-label="ComfyUI server address" icon="plug" value={address} onChange={(event) => setAddress(event.target.value)} disabled={busy || !ready} placeholder="http://127.0.0.1:8188" />
          <Button type="submit" variant="b1" emphasis="tonal" icon="plug" disabled={busy || !ready}>Connect</Button>
        </form>
      </SettingsGroup>
      <SettingsGroup title="Workflow" icon="fileCode" surface="plain">
        <FileImportField
          label={imported ? 'Replace' : 'Import'}
          icon="codeBranch"
          title={imported ? imported.filename : 'No workflow imported'}
          description={imported ? '' : 'Import an original ComfyUI PNG or API Format JSON.'}
          badge={imported && !imported.prompt ? <Badge variant="neutral" size="sm">Editor only</Badge> : null}
          accept=".png,image/png,.json,application/json"
          disabled={busy || !connected}
          hint={connected ? 'Drop or paste a file · PNG up to 20 MB · API JSON up to 8 MB.' : 'Connect to ComfyUI to import a PNG or API JSON.'}
          onFile={workspace.importFile}
          onError={(message) => workspace.notify(message, 'error')}
        />
      </SettingsGroup>
      <ComfyPrefixSettings workspace={workspace} />
      <SettingsGroup title="Generation" icon="images">
        <SettingsCard title="Use Function Tool" description="Allow image requests in saved chats when global Tools is on. Requires a valid imported workflow."
          control={<Switch bare checked={config.useFunctionTool === true} disabled={busy || !ready}
            onChange={workspace.toggleFunctionTool} title="Use Function Tool" />} />
        <SettingsCard title="Image Prompt Instructions" description="Tell the chat model how to write image prompts. No additional model request is made.">
          <Textarea id="comfy-prompt-instruction" aria-label="Image prompt instructions" value={config.promptInstruction || ''}
            rows={4} maxLength={16000} disabled={!ready} placeholder="Describe the scene using concise visual tags…"
            onChange={(event) => workspace.saveInstruction(event.target.value)} />
        </SettingsCard>
        <SettingsCard title="Review Prompt Before Generation" description="Edit the final prompts, including prefixes, before submitting the workflow."
          control={<Switch bare checked={config.reviewPromptBeforeGeneration === true} disabled={busy || !ready}
            onChange={workspace.toggleReview} title="Review Prompt Before Generation" />} />
      </SettingsGroup>
      {connected && imported?.prompt && <ComfyWorkflowFields key={`${imported.importedAt}-${connection.checkedAt}`} workspace={workspace} />}
      </div>
    </section>
  );
}