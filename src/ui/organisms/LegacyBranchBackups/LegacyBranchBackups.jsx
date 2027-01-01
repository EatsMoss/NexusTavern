import React, { useState } from 'react';
import { CollapsibleTreeGroup } from '../../molecules/CollapsibleTreeGroup/CollapsibleTreeGroup.jsx';
import { Button } from '../../atoms/Button/Button.jsx';
import { Modal } from '../Modal/Modal.jsx';
import './LegacyBranchBackups.css';

export function LegacyBranchBackups({ backups, busy = false, onRestore, onDelete }) {
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(() => new Set());
  const [confirmation, setConfirmation] = useState(null);
  const [error, setError] = useState('');
  const request = (action, batchId, fileNames = null) => {
    setError('');
    setConfirmation({ action, batchId, fileNames });
  };
  const confirm = async () => {
    try {
      if (confirmation.action === 'restore') await onRestore?.(confirmation.batchId, confirmation.fileNames);
      else await onDelete?.(confirmation.batchId);
      setConfirmation(null);
    } catch (err) { setError(err.message || 'Backup operation failed'); }
  };
  if (!backups?.batches?.length) return null;
  return (
    <div className="bb-legacy-backups">
      <CollapsibleTreeGroup title="Legacy Branch Backups" variant="folder" count={backups.totalFiles}
        open={open} onToggleOpen={setOpen} kebabItems={[{ id: 'delete-all', label: 'Delete All Backups', icon: 'trash', danger: true,
          disabled: busy || !onDelete, onClick: () => request('delete', null) }]}>
        {backups.batches.map((batch) => <CollapsibleTreeGroup key={batch.batchId} level={2} title={new Date(batch.createdAt).toLocaleString()}
          count={batch.fileCount} open={expanded.has(batch.batchId)} onToggleOpen={(value) => setExpanded((prev) => {
            const next = new Set(prev);
            if (value) next.add(batch.batchId); else next.delete(batch.batchId);
            return next;
          })} kebabItems={[
            { id: 'restore', label: 'Restore Originals', icon: 'refresh', disabled: busy || !onRestore, onClick: () => request('restore', batch.batchId) },
            { id: 'delete', label: 'Delete Backup', icon: 'trash', danger: true, disabled: busy || !onDelete, onClick: () => request('delete', batch.batchId) },
          ]}>
          {batch.files.map((file) => <div key={file.fileName} className="bb-legacy-backups__file">
            <div className="bb-legacy-backups__details"><strong>{file.displayTitle}</strong><span>{file.fileName}</span>
              <span>{file.messageCount ?? 'Unknown'} messages · {Math.ceil(file.fileSize / 1024)} KB · {file.role}</span></div>
            <Button variant="b2" icon="refresh" title="Restore this original file" disabled={busy || !onRestore}
              onClick={() => request('restore', batch.batchId, [file.fileName])} />
          </div>)}
        </CollapsibleTreeGroup>)}
      </CollapsibleTreeGroup>
      <Modal open={Boolean(confirmation)} title={confirmation?.action === 'restore' ? 'Restore Original Chats' : 'Delete Legacy Backup'}
        subtitle={confirmation?.batchId || `All ${backups.totalFiles} archived files`}
        icon={confirmation?.action === 'restore' ? 'refresh' : 'trash'} width={440} onClose={() => !busy && setConfirmation(null)}
        footer={<><Button variant="b1" emphasis="outlined" disabled={busy} onClick={() => setConfirmation(null)}>Cancel</Button>
          <Button variant={confirmation?.action === 'restore' ? 'b1' : 'b4'} disabled={busy} onClick={confirm}>
            {busy ? 'Working...' : confirmation?.action === 'restore' ? 'Restore Originals' : 'Delete Backup'}</Button></>}>
        <p>{confirmation?.action === 'restore'
          ? 'Original files will replace chats with matching filenames, including merged chats. The archive is kept; current files receive rotating chat backups.'
          : confirmation?.batchId ? 'Permanently delete this backup batch? Current chats will not be changed.' : 'Permanently delete all legacy branch backups for this character? Current chats will not be changed.'}</p>
        {confirmation?.fileNames && <p className="bb-legacy-backups__details">{confirmation.fileNames.join(', ')}</p>}
        {error && <p role="alert">{error}</p>}
      </Modal>
    </div>
  );
}