import React, { useEffect, useRef, useState } from 'react';
import { definePlugin } from '@nexustavern/plugin-sdk';
import { Button, Textarea, Switch, mountPluginPanel } from '@nexustavern/plugin-sdk/ui';
import '@nexustavern/plugin-sdk/ui.css';
import { emptyNotebook, readNotebook, saveScene } from './model.js';
import './scene.css';

const noteKey = 'test-note';

/** Minimal storage/settings smoke test; no selected chat is needed. */
export function SceneNotesPanel({ api }) {
  const [notebook, setNotebook] = useState(emptyNotebook);
  const [revision, setRevision] = useState(0);
  const [text, setText] = useState('');
  const [status, setStatus] = useState('Loading');
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(true);
  const mounted = useRef(false);
  const saving = useRef(false);

  useEffect(() => {
    let live = true;
    mounted.current = true;
    void (async () => {
      try {
        const saved = await api.storage.read('notebook');
        const value = readNotebook(saved.value);
        if (!live) return;
        setNotebook(value);
        setRevision(saved.revision);
        setText(value.notes[noteKey] ?? '');
        setReady(true);
        setStatus('Ready');
      } catch (error) {
        if (live) setStatus(error.code ?? 'Unable to read note');
      } finally {
        if (live) setBusy(false);
      }
    })();
    return () => { live = false; mounted.current = false; };
  }, [api]);

  const persist = async (value) => {
    if (!ready || saving.current) return;
    saving.current = true;
    setBusy(true);
    try {
      const result = await api.storage.write('notebook', value, revision);
      if (!mounted.current) return;
      setNotebook(value);
      setRevision(result.revision);
      setStatus('Saved');
    } catch (error) {
      if (mounted.current) setStatus(error.code ?? 'Save failed');
    } finally {
      saving.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  const save = () => {
    if (!ready || busy) return;
    try { void persist(saveScene(notebook, noteKey, text)); }
    catch (error) { setStatus(error.message); }
  };

  return <main className={`scene-notes ${notebook.compact ? 'scene-notes--compact' : ''}`}>
    <p>Test plugin: one private note, saved only when you choose Save note. No chat selection required.</p>
    <section className="scene-notes__card">
      <Textarea id="scene-note" label="Scene note" value={text} maxLength={3000} disabled={!ready || busy}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if ((event.ctrlKey || event.metaKey) && event.key === 's') { event.preventDefault(); save(); }
        }} />
      <div className="scene-notes__actions">
        <Button emphasis="filled" disabled={!ready || busy} onClick={save}>Save note</Button>
      </div>
      <p role="status" aria-live="polite">{status}</p>
    </section>
    <section aria-label="Scene Notes settings">
      <h2>Settings</h2>
      <Switch label="Compact layout" checked={notebook.compact} disabled={!ready || busy}
        onChange={(compact) => void persist({ ...notebook, compact })} />
    </section>
  </main>;
}

export const activate = definePlugin((api, element) => mountPluginPanel(api, element, SceneNotesPanel));