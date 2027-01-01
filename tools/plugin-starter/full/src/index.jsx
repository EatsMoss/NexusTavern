import React, { useEffect, useState } from 'react';
import { mountPluginPanel, Button, Input, PluginModelPicker } from '@nexustavern/plugin-sdk/ui';
import '@nexustavern/plugin-sdk/ui.css';

function Panel({ api }) {
  const [note, setNote] = useState(''); const [status, setStatus] = useState('');
  const [targets, setTargets] = useState([]); const [target, setTarget] = useState(null);
  useEffect(() => {
    let active = true;
    const refresh = () => api.history.sceneRead('note').then((snapshot) => { if (active) setNote(String(snapshot.value ?? '')); });
    void refresh().catch((error) => setStatus(error.code));
    void api.generation.listTargets().then((value) => { if (active) setTargets(value); }).catch((error) => setStatus(error.code));
    const subscriptions = [api.events.onStorageChanged(() => refresh()), api.runtime.onMessage((message) => {
      if (active) setStatus(String(message.command ?? 'Message received'));
    })];
    return () => { active = false; for (const subscription of subscriptions) void subscription.then((off) => off()); };
  }, [api]);
  const save = async () => {
    try { const current = await api.history.sceneRead('note'); await api.history.sceneWrite('note', note, current.revision); setStatus('Saved'); }
    catch (error) { setStatus(error.code ?? 'Save failed'); }
  };
  return <section>
    <h2>{api.ui.surface === 'message.island' ? 'Message note' : `Scene note · ${api.ui.surface}`}</h2>
    {api.ui.message && <p>{api.ui.message.text}</p>}
    <Input label="Scene note" value={note} onChange={(event) => setNote(event.target.value)} />
    <Button onClick={() => void save()}>Save scene note</Button>
    <Button onClick={() => void api.ui.openModal().catch((error) => setStatus(error.code))}>Open note modal</Button>
    <PluginModelPicker targets={targets} value={target} onChange={setTarget} />
    <output>{status}</output>
  </section>;
}
export async function activate(api, element) { await mountPluginPanel(api, element, Panel); }