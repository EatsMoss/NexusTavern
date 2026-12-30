import React from 'react';
import { ConnectionModelPicker, Input, SegmentedGroup, SettingsExpander, SettingsSubRow, Slider } from '@ui/index.js';
import { JournalEmbeddingStatus } from './JournalEmbeddingStatus.jsx';

export function JournalRetrievalProviders({ cfg, apiHub = {}, settingsPending = false, patch }) {
  const hub = apiHub.apiHubState || {};
  const connections = hub.connections || [];
  const pickerProps = {
    connections, customFamilies: hub.customFamilies || [], fullWidth: true, showConnectionName: true, placement: 'bottom',
    allowConnectionFallback: false,
    onUpdateConnection: apiHub.handleUpdateHubProvider,
    onFetchConnectionModels: apiHub.handleFetchHubModels,
    onDeleteConnection: apiHub.handleDeleteCustomHubConn,
    onRevealConnectionKey: apiHub.handleRevealHubKey,
    onPingConnections: apiHub.handlePingHubConnections,
    onFetchTelemetry: apiHub.handleFetchHubTelemetry,
    onAddCustomFamily: apiHub.handleAddHubCustomFamily,
    onDeleteCustomFamily: apiHub.handleDeleteHubCustomFamily,
    onOpenAddConnection: apiHub.setApiModalOpen ? () => apiHub.setApiModalOpen(true) : undefined,
  };
  const target = (kind) => {
    const settings = cfg[kind];
    const connection = connections.find((item) => item.id === settings.connectionId);
    return <>
      <SettingsSubRow title={kind === 'router' ? 'Router Model' : 'Embedding Model'}
        description="Select an API Hub connection and model without changing the main chat selection.">
        <ConnectionModelPicker {...pickerProps} activeConnectionId={settings.connectionId}
          activeModelId={settings.modelId} activeModelName={settings.modelId || 'Select Model'}
          onSelectConnection={(connectionId, modelId) => patch({ [kind]: { connectionId, modelId } })} />
      </SettingsSubRow>
      {!connection && <SettingsSubRow title="Connection required"
        description={settings.connectionId ? 'The saved connection is no longer available. Select another explicitly; the main model will not be substituted.'
          : 'Select a dedicated connection. Credentials are managed in API Hub, never in lore settings.'} />}
      {connection?.isConfigured === false && <SettingsSubRow title="Check API Hub credentials"
        description="This connection has no usable key configured. Add or repair its keys in API Hub; local keyless endpoints may not need one." />}
    </>;
  };
  const mainConnection = connections.find((item) => item.id === hub.activeConnectionId);
  const mainModel = mainConnection?.models?.find((item) => item.id === hub.activeModelId);
  return <>
    <SettingsExpander title="Retrieval Mix" icon="sliders" description="Relative passage-level RRF weights, not percentages or activation gates. Zero removes a mechanism from ranking.">
      {[[ 'bm25Weight', 'BM25 Weight', false ], [ 'routerWeight', 'Router Weight', !cfg.router.enabled ],
        [ 'embeddingWeight', 'Embedding Weight', !cfg.embeddings.enabled ]].map(([key, label, disabled]) =>
        <Slider key={key} variant="row" label={label} value={cfg[key]} min={0} max={10} step={0.1}
          defaultValue={1} disabled={disabled} zeroLabel="Off"
          description={disabled ? 'Enable this mechanism below to change its weight.' : 'Relative ranking contribution. Default: 1.'}
          onChange={(value) => patch({ [key]: value })} />)}
      {cfg.bm25Weight === 0 && (!cfg.router.enabled || cfg.routerWeight === 0)
        && (!cfg.embeddings.enabled || cfg.embeddingWeight === 0) && <SettingsSubRow title="No weighted retrieval mechanism"
          description="All enabled ranking weights are zero. Keyword and constant activation rules remain, but semantic ranking has no contribution." />}
    </SettingsExpander>

    <SettingsExpander title="LLM Router" icon="filter" description="Ask a model to select lore entries; failures fall back to BM25."
      checked={cfg.router.enabled} onToggle={(enabled) => patch({ router: { enabled } })} defaultOpen={cfg.router.enabled}>
      <SettingsSubRow title="Use Main Model" description="Follow the current chat model, including per-request selection. Turning this off uses a dedicated target."
        checked={cfg.router.useMainModel} onToggle={(useMainModel) => patch({ router: { useMainModel } })} />
      {cfg.router.useMainModel ? <SettingsSubRow title="Current Main Model"
        description={mainConnection ? `${mainConnection.name} / ${mainModel?.name || hub.activeModelId || 'No model selected'}`
          : 'No main model available. Configure the main selection in API Hub.'} /> : target('router')}
      {cfg.routerWeight === 0 && <SettingsSubRow title="Router paused by weight" description="Set Router Weight above zero to make Router requests." />}
      <SettingsSubRow title="Router Privacy & Cost" description="Prompt preparation (including Lore Inspector preview) may send the retrieval query and a short lore catalog to the selected provider. Additional requests may be charged. Keys remain on the server." />
    </SettingsExpander>

    <SettingsExpander title="Embeddings" icon="database" description="Semantic passage ranking with a recoverable local vector cache."
      checked={cfg.embeddings.enabled} onToggle={(enabled) => patch({ embeddings: { enabled } })} defaultOpen={cfg.embeddings.enabled}>
      {target('embeddings')}
      <SettingsSubRow title="Embedding Model ID" description="Use an embedding model, not a chat model. Enter an exact ID if it is missing from the provider catalog.">
        <Input key={`${cfg.embeddings.connectionId}:${cfg.embeddings.modelId}`} aria-label="Embedding Model ID" mono
          defaultValue={cfg.embeddings.modelId} onBlur={(event) => {
            const modelId = event.target.value.trim();
            if (modelId) patch({ embeddings: { modelId } });
            else event.target.value = cfg.embeddings.modelId;
          }} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
      </SettingsSubRow>
      <Slider variant="row" label="Embedding Dimensions" description="Must be supported by the model (128–3072). Model, connection or dimension changes invalidate cache compatibility; active books are reindexed on prompt preparation."
        value={cfg.embeddings.dimensions} min={128} max={3072} step={1} defaultValue={768}
        onChange={(dimensions) => patch({ embeddings: { dimensions } })} />
      <SettingsSubRow title="Embedding Rate Limit Mode" description="Choose requests per minute (default) or a fixed delay. Shared by indexing, search and key retries on the same connection. Save before a new run. Provider 429 / Retry-After protection applies in both modes.">
        <SegmentedGroup fullWidth value={cfg.embeddings.rateLimitMode}
          options={[{ value: 'rpm', label: 'Requests per minute' }, { value: 'interval', label: 'Fixed delay' }]}
          onChange={(rateLimitMode) => patch({ embeddings: { rateLimitMode } })} />
      </SettingsSubRow>
      {cfg.embeddings.rateLimitMode === 'rpm'
        ? <Slider variant="row" label="Embedding Requests per Minute" description="Maximum starts per rolling minute (1–600). Default: 30, paced evenly at about 2 seconds between starts. This is an app limit, not a guarantee of your provider quota."
          value={cfg.embeddings.requestsPerMinute} min={1} max={600} step={1} defaultValue={30}
          onChange={(requestsPerMinute) => patch({ embeddings: { requestsPerMinute } })} />
        : <Slider variant="row" label="Embedding Request Interval (seconds)" description="Minimum time between request starts (0–60 s). Default: 2 s. Lower values may cause 429; provider cooldown still applies."
          value={cfg.embeddings.requestIntervalMs / 1000} min={0} max={60} step={1} defaultValue={2}
          onChange={(seconds) => patch({ embeddings: { requestIntervalMs: seconds * 1000 } })} />}
      <SettingsSubRow title="Provider & Key Guidance" description="Supported: Gemini and OpenAI-compatible embedding endpoints. For Gemini, use gemini-embedding-001 with 768 dimensions as a starting point. Configure a dedicated API Hub connection and its key; free-tier availability and quotas depend on your provider account, not this app." />
      <SettingsSubRow title="Embedding Privacy & Cost" description="Active lore passage text is sent to the selected provider for indexing; retrieval queries are sent for search, including Lore Inspector previews. Vectors are cached locally. Provider charges and data policies apply. Opening settings, saving options and status polling do not start indexing." />
      {cfg.embeddingWeight > 0 ? <JournalEmbeddingStatus key={JSON.stringify([settingsPending, cfg.embeddings, cfg.chunkTargetTokens,
        cfg.chunkMaxTokens, cfg.facets.respectStructuralBreaks, cfg.embeddingWeight])} settingsKey={JSON.stringify([cfg.embeddings, cfg.chunkTargetTokens,
        cfg.chunkMaxTokens, cfg.facets.respectStructuralBreaks, cfg.embeddingWeight])} paused={settingsPending} />
        : <SettingsSubRow title="Embeddings paused by weight" description="No indexing or query requests while Embedding Weight is zero. Set it above zero to participate." />}
    </SettingsExpander>
  </>;
}