import React, { useState, useSyncExternalStore } from 'react';
import { Button, Modal } from '@ui/index.js';

function Consent({ task, bridge, onError }) {
  const [target, setTarget] = useState(task.targets[0]?.id ?? '');
  const [positive, setPositive] = useState(''); const [negative, setNegative] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = task.request.operation === 'comfyui.submit';
  return <Modal open title={`Server integration · ${task.pluginId}`} onClose={() => bridge.cancel(task.id)}>
    <p>Requested operation: {task.request.operation}. Request: {task.request.requestId}.</p>
    <p>Only this fixed operation is allowed. Credentials remain on the server. No chat context is added.</p>
    <label>Approved connection<select aria-label="Integration connection" value={target} onChange={(event) => setTarget(event.target.value)}>
      {task.targets.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
    </select></label>
    {submit && <>
      <p>This submits the currently configured ComfyUI workflow with the prompts you enter below. It may consume resources. Cancellation does not roll back a submitted job. No automatic retries.</p>
      <label>Positive prompt<textarea aria-label="Integration positive prompt" maxLength={8192} value={positive} onChange={(event) => setPositive(event.target.value)} /></label>
      <label>Negative prompt<textarea aria-label="Integration negative prompt" maxLength={8192} value={negative} onChange={(event) => setNegative(event.target.value)} /></label>
    </>}
    <Button variant="b2" onClick={() => bridge.cancel(task.id)}>Cancel integration</Button>
    <Button disabled={busy || !target || submit && !positive.trim()} onClick={async () => {
      setBusy(true); try { await bridge.approve(task.id, target, submit ? { positive, negative } : undefined); }
      catch { onError('Integration refused or unavailable. A previously submitted job may still complete.'); } finally { setBusy(false); }
    }}>{submit ? 'Confirm job submission' : 'Allow integration read'}</Button>
  </Modal>;
}
export function PluginIntegrationTasks({ owner }) {
  const bridge = useSyncExternalStore(owner.subscribe, owner.getIntegrationTasks ?? (() => null), () => null);
  useSyncExternalStore(bridge?.subscribe ?? (() => () => {}), bridge?.getRevision ?? (() => 0), () => 0);
  const [error, setError] = useState(''); const tasks = bridge?.list() ?? [];
  const consent = tasks.find((task) => task.status === 'awaiting-consent');
  return <>
    {tasks.length > 0 && <aside aria-label="Plugin integration tasks">{tasks.map((task) => <div key={task.id}>{task.pluginId} · {task.request.operation} · {task.status} {task.code}
      <Button size="sm" variant="b2" onClick={() => bridge.cancel(task.id)}>Dismiss integration</Button></div>)}</aside>}
    {consent && <Consent key={consent.id} task={consent} bridge={bridge} onError={setError} />}
    {error && <Modal open title="Server integration" onClose={() => setError('')}><p>{error}</p></Modal>}
  </>;
}