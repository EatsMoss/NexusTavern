import React, { useState, useSyncExternalStore } from 'react';
import { Button, Modal } from '@ui/index.js';
import { PluginIntegrationTasks } from './PluginIntegrationTasks.jsx';

function Consent({ task, bridge, onError }) {
  const [targetKey, setTargetKey] = useState(`${task.selected?.connectionId}\n${task.selected?.modelId}`);
  const [automatic, setAutomatic] = useState(false);
  const [busy, setBusy] = useState(false);
  const target = task.targets?.find((t) => `${t.connectionId}\n${t.modelId}` === targetKey);
  return <Modal open title={`Independent generation · ${task.pluginId}`} onClose={() => bridge.cancel(task.id)}>
    <p>Only the instruction and messages below will be sent to the selected API Hub provider. Any explicitly selected history, character, persona or lore is included below; no other context or main preset is added. Requests already sent may be charged even after cancellation.</p>
    <label>Provider and model<select aria-label="Generation provider and model" value={targetKey} onChange={(event) => setTargetKey(event.target.value)}>
      {task.targets?.map((t) => <option key={`${t.connectionId}\n${t.modelId}`} value={`${t.connectionId}\n${t.modelId}`}>{t.label}</option>)}
    </select></label>
    <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: '40vh', overflow: 'auto' }}>{task.instruction}{task.messages.map((m) => `\n\n${m.role}:\n${m.content}`).join('')}</pre>
    <label><input type="checkbox" checked={automatic} onChange={(event) => setAutomatic(event.target.checked)} />Allow automatic generation with this exact profile/model, including after restart (requires separate permission).</label>
    <Button variant="b2" onClick={() => bridge.cancel(task.id)}>Cancel</Button>
    <Button disabled={busy || !target} onClick={async () => { setBusy(true); try { await bridge.approve(task.id, target, automatic); }
      catch { onError('Independent generation was refused or could not start. No unapproved request was sent.'); } finally { setBusy(false); } }}>Allow and send</Button>
  </Modal>;
}

export function PluginGenerationTasks({ owner }) {
  const bridge = useSyncExternalStore(owner.subscribe, owner.getGenerationTasks, () => null);
  const writes = useSyncExternalStore(owner.subscribe, owner.getHistoryWrites ?? (() => null), () => null);
  useSyncExternalStore(writes?.subscribe ?? (() => () => {}), writes?.getRevision ?? (() => 0), () => 0);
  useSyncExternalStore(bridge?.subscribe ?? (() => () => {}), bridge?.getRevision ?? (() => 0), () => 0);
  const [error, setError] = useState('');
  const [allowEditId, setAllowEditId] = useState(null);
  const tasks = bridge?.list() ?? [];
  const consent = tasks.find((t) => t.status === 'awaiting-consent');
  const edits = writes?.list() ?? [];
  const edit = edits.find((task) => task.status === 'awaiting-consent');
  return <>
    <PluginIntegrationTasks owner={owner} />
    {edit && <Modal open title={`History edit · ${edit.pluginId}`} onClose={() => writes.cancel(edit.id)}>
      <p>This changes persisted history only after your confirmation. Conflicting revisions are refused.</p>
      <h3>Before</h3><pre style={{ whiteSpace: 'pre-wrap', maxHeight: '25vh', overflow: 'auto' }}>{edit.review.before}</pre>
      <h3>After</h3><pre style={{ whiteSpace: 'pre-wrap', maxHeight: '25vh', overflow: 'auto' }}>{edit.review.after}</pre>
      <label><input type="checkbox" checked={allowEditId === edit.id} onChange={(event) => setAllowEditId(event.target.checked ? edit.id : null)} />
        Always allow background message edits from this plugin</label>
      <Button variant="b2" onClick={() => writes.cancel(edit.id)}>Cancel</Button>
      <Button variant="b2" onClick={() => { void writes.approve(edit.id, true).catch(() => setError('Draft insertion was refused.')); }}>Insert draft instead</Button>
      <Button onClick={() => { void writes.approve(edit.id, false, allowEditId === edit.id).catch(() => setError('History changed or permission was revoked. No conflicting edit was saved.')); }}>Confirm history edit</Button>
    </Modal>}
    {edits.some((task) => task.status === 'saved') && <aside aria-label="Plugin history undo">
      {edits.filter((task) => task.status === 'saved').map((task) => <div key={task.id}>{task.pluginId}
        <Button onClick={() => { void writes.undo(task.id).catch(() => setError('Undo conflicts with a newer change. Newer history was preserved.')); }}>Undo history edit</Button>
        <Button variant="b2" onClick={() => writes.cancel(task.id)}>Dismiss</Button>
      </div>)}
    </aside>}
    {tasks.length > 0 && <aside aria-label="Active plugin generation tasks" style={{ position: 'fixed', bottom: 16, right: 16, zIndex: 100, maxWidth: '90vw' }}>
      {tasks.map((task) => <div key={task.id}>{task.pluginId} · {task.selected?.label} · {task.status} <Button size="sm" variant="b2" onClick={() => bridge.cancel(task.id)}>Cancel</Button></div>)}
    </aside>}
    {consent && <Consent key={consent.id} task={consent} bridge={bridge} onError={setError} />}
    {error && <Modal open title="Independent generation" onClose={() => setError('')}><p>{error}</p></Modal>}
  </>;
}