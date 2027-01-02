import React, { useState, useSyncExternalStore } from 'react';
import { Button, Modal } from '@ui/index.js';

export function PluginConnectionTasks({ owner }) {
  const bridge = useSyncExternalStore(owner.subscribe, owner.getConnectionTasks ?? (() => null), () => null);
  useSyncExternalStore(bridge?.subscribe ?? (() => () => {}), bridge?.getRevision ?? (() => 0), () => 0);
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const [oneShot, setOneShot] = useState(null);
  const tasks = bridge?.list() ?? []; const task = tasks.find((item) => item.status === 'awaiting-consent');
  return <>
    {tasks.length > 0 && <aside aria-label="Plugin endpoint tasks" style={{ position: 'fixed', bottom: 16, left: 16, zIndex: 100, maxWidth: '90vw' }}>{tasks.map((item) => <div key={item.id}>
      {item.pluginId} · {item.request.method} {item.request.path} · {item.status}
      <Button size="sm" variant="b2" onClick={() => bridge.cancel(item.id)}>Cancel endpoint request</Button>
    </div>)}</aside>}
    {task && <Modal open title={`Endpoint request · ${task.pluginId}`} onClose={() => bridge.cancel(task.id)}>
      <p>This plugin requests sending exactly the following data. Credentials remain on the server; no chat data is added automatically.</p>
      <p>Destination: <strong>{task.destination?.baseUrl}{task.request.path}</strong></p>
      {task.destination?.local && <p>Local network access: this request may contact your computer or LAN service.</p>}
      <p>Method: {task.request.method}. Response: {task.request.responseType}. Request: {task.request.requestId}.</p>
      <details><summary>Review query, headers and complete request body</summary>
        <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: '40vh', overflow: 'auto' }}>{JSON.stringify({
          query: task.request.query ?? {}, headers: task.request.headers ?? {}, bodyType: task.request.bodyType ?? 'json', body: task.request.body ?? null,
        }, null, 2)}</pre>
      </details>
      <p>May consume paid resources or modify the service. Cancellation does not imply rollback. No automatic retries.</p>
      <label><input type="checkbox" checked={oneShot !== task.id} onChange={(event) => setOneShot(event.target.checked ? null : task.id)} />
        Always allow this connection for this plugin</label>
      <Button variant="b2" onClick={() => bridge.cancel(task.id)}>Deny endpoint request</Button>
      <Button disabled={busy} onClick={async () => {
        setBusy(true); try { await bridge.approve(task.id, oneShot !== task.id); }
        catch { setError('Endpoint request refused or unavailable. A submitted operation may still complete.'); }
        finally { setBusy(false); }
      }}>Approve exact endpoint request</Button>
    </Modal>}
    {error && <Modal open title="Endpoint request failed" onClose={() => setError('')}><p>{error}</p></Modal>}
  </>;
}