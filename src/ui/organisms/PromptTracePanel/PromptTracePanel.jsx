import React from 'react';
import { Button } from '../../atoms/Button/Button.jsx';
import { SettingsGroup } from '../../molecules/SettingsCard/SettingsCard.jsx';
import './PromptTracePanel.css';

/** Detached inspection data only. Text is rendered as text, never plugin HTML. */
export function PromptTracePanel({ preview, loading = false, error = '', refresh, cancel }) {
  return <SettingsGroup title="Prompt Preview" icon="eye" padded spacing="compact"
    description="Server-compiled prompt and plugin trace. Does not call a provider or save changes."
    actions={<><Button size="sm" variant="b1" emphasis="outlined" onClick={refresh} disabled={loading}>Preview</Button>
      {loading && <Button size="sm" variant="b1" onClick={cancel}>Cancel</Button>}</>}>
    <div className="bb-prompt-trace" aria-label="Prompt preview" aria-busy={loading}>
      {loading && <p role="status">Preparing prompt…</p>}
      {error && <p role="alert">{error}</p>}
      {preview && <>
        <p>{preview.stats?.totalTokens || 0} estimated tokens · {preview.messages?.length || 0} blocks</p>
        <p>Preview is a snapshot. Changed chat, model or plugin data requires refresh; provider role conversion and caching remain provider-owned.</p>
        <details><summary>Plugin trace ({preview.pluginTrace?.length || 0})</summary>
          {(preview.pluginTrace || []).map((item, index) => <p key={index}>{item.pluginId}/{item.id} · {item.stage} · {item.status}{item.code ? ` · ${item.code}` : ''}</p>)}
          {!preview.pluginTrace?.length && <p>No active plugin contributions.</p>}
        </details>
        {(preview.messages || []).map((message, index) => <details key={index}>
          <summary>{index + 1}. {message.role} · {message.label || message.source || 'Message'} · {message.tokens || 0} tokens</summary>
          <pre>{message.content}</pre>
        </details>)}
      </>}
    </div>
  </SettingsGroup>;
}
