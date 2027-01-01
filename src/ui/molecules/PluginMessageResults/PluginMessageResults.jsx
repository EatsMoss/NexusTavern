import React from 'react';
import { Button } from '../../atoms/Button/Button.jsx';
import './PluginMessageResults.css';

export function PluginMessageResults({ tasks, onCancel }) {
  if (!tasks?.length) return null;
  return <aside className="bb-plugin-message-results" aria-label="Plugin message results" aria-live="polite">
    {tasks.map((task) => <section key={task.id} className="bb-plugin-message-results__item">
      <header><strong>{task.label}</strong><span>{task.pluginId} · {task.status}</span>
        {['queued', 'running'].includes(task.status) && <Button variant="b2" size="sm" onClick={() => onCancel(task.id)}>Cancel</Button>}
      </header>
      {task.text && <p>{task.text}</p>}
      {task.status === 'failed' && <p>The plugin action failed. The original message was not changed.</p>}
    </section>)}
  </aside>;
}