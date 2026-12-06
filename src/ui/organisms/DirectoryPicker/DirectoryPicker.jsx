import React, { useEffect, useState } from 'react';
import { Modal } from '../Modal/Modal.jsx';
import { Button } from '../../atoms/Button/Button.jsx';
import { Input } from '../../atoms/Input/Input.jsx';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { ProgressIndicator } from '../../atoms/ProgressIndicator/ProgressIndicator.jsx';
import './DirectoryPicker.css';

/** Presentation-only directory picker; the caller supplies an abortable listing provider. */
export function DirectoryPicker({ open = false, initialPath = '', loadDirectory, onSelect, onClose }) {
  return open ? (
    <DirectoryPickerSession
      initialPath={initialPath} loadDirectory={loadDirectory} onSelect={onSelect} onClose={onClose}
    />
  ) : null;
}

function DirectoryPickerSession({ initialPath, loadDirectory, onSelect, onClose }) {
  const [target, setTarget] = useState({ path: initialPath });
  const [draft, setDraft] = useState(initialPath);
  const [directory, setDirectory] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    Promise.resolve().then(() => loadDirectory(target.path, { signal: controller.signal }))
      .then((result) => {
        if (controller.signal.aborted) return;
        setDirectory(result);
        setDraft(result.path);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err.message || 'Unable to read directory.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [target, loadDirectory]);

  const navigate = (nextPath) => {
    setLoading(true);
    setTarget({ path: nextPath });
  };

  return (
    <Modal
      open onClose={onClose} title="Select Folder" icon="folder" width={560} height={560}
      subtitle="Choose a directory accessible to the local server"
      scrollWatchValue={directory}
      footer={<>
        <Button variant="b2" onClick={onClose}>Cancel</Button>
        <Button variant="b1" disabled={loading || Boolean(error) || !directory}
          onClick={() => onSelect?.(directory.path)}>Select Folder</Button>
      </>}
    >
      <form className="bb-directory-picker__path" onSubmit={(event) => {
        event.preventDefault();
        navigate(draft);
      }}>
        <Button variant="b2" icon="arrowLeft" title="Parent directory" aria-label="Parent directory"
          disabled={loading || !directory?.parentPath} onClick={() => navigate(directory.parentPath)} />
        <Input value={draft} onChange={(event) => setDraft(event.target.value)}
          aria-label="Directory path" placeholder="Directory path" />
        <Button type="submit" variant="b2" disabled={loading}>Go</Button>
      </form>
      <div aria-live="polite" aria-busy={loading}>
        {loading ? <div className="bb-directory-picker__status"><ProgressIndicator size="sm" /> Loading folders...</div>
          : error ? <div className="bb-directory-picker__status" role="alert">{error}</div>
            : <>
              <div className="bb-directory-picker__current">{directory?.path}</div>
              <ul className="bb-directory-picker__list" aria-label="Folders">
                {directory?.directories.map((entry) => (
                  <li key={entry.path}>
                    <button type="button" className="bb-directory-picker__folder" onClick={() => navigate(entry.path)}>
                      <Icon name="folder" size={20} /><span>{entry.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
              {!directory?.directories.length && <div className="bb-directory-picker__status">No subfolders in this directory.</div>}
            </>}
      </div>
    </Modal>
  );
}