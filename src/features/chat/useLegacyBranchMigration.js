import { useCallback, useEffect, useRef, useState } from 'react';
import { isDemoCardId } from '@core/cards/cardsApi.js';
import { mergeLegacyCharacterBranches, fetchLegacyBranchBackups, restoreLegacyBranchBackup, deleteLegacyBranchBackup } from '@core/chats/chatsApi.js';

export function useLegacyBranchMigration({ avatar, activeChatFile, blocked, onRefresh, onForgetFiles, pushToast }) {
  const [mergePlanDialog, setMergePlanDialog] = useState(null);
  const [legacyBackups, setLegacyBackups] = useState(null);
  const [migrationBusy, setMigrationBusy] = useState(false);
  const currentAvatar = useRef(avatar);
  currentAvatar.current = avatar;
  const lock = useRef(false);

  useEffect(() => {
    let cancelled = false;
    setMergePlanDialog(null);
    setLegacyBackups(null);
    if (avatar && !isDemoCardId(avatar)) {
      fetchLegacyBranchBackups(avatar).then((result) => {
        if (!cancelled) setLegacyBackups(result);
      }).catch((error) => {
        if (!cancelled) pushToast({ variant: 'error', message: error.message });
      });
    }
    return () => { cancelled = true; };
  }, [avatar, pushToast]);

  const run = useCallback(async (operation) => {
    if (!avatar || isDemoCardId(avatar) || blocked || lock.current) {
      throw new Error('Finish the current chat operation before managing legacy branches.');
    }
    lock.current = true;
    setMigrationBusy(true);
    try {
      await operation();
    } catch (error) {
      pushToast({ variant: 'error', message: error.message || 'Legacy branch operation failed' });
      throw error;
    } finally {
      lock.current = false;
      setMigrationBusy(false);
    }
  }, [avatar, blocked, pushToast]);

  const handleInspectLegacyBranches = useCallback(({ rootFile = null } = {}) => run(async () => {
    const plan = await mergeLegacyCharacterBranches(avatar, { dryRun: true, rootFile, activeChatFile });
    if (currentAvatar.current === avatar) setMergePlanDialog({ ...plan, avatar, rootFile });
  }).catch(() => {}), [run, avatar, activeChatFile]);

  const handleConfirmLegacyMerge = useCallback((mode) => run(async () => {
    if (!mergePlanDialog || mergePlanDialog.avatar !== avatar) return;
    const result = await mergeLegacyCharacterBranches(avatar, {
      dryRun: false, mode, rootFile: mergePlanDialog.rootFile, activeChatFile,
      targetFiles: mergePlanDialog.mergeGroups.map((group) => group.targetFile),
    });
    onForgetFiles(avatar, result.absorbedDeletedFiles || []);
    if (currentAvatar.current !== avatar) return;
    setLegacyBackups(result.backups);
    setMergePlanDialog(null);
    await onRefresh(avatar, result.replacementActiveFile || activeChatFile);
    if (currentAvatar.current === avatar) {
      pushToast({ variant: 'success', message: `Merged ${result.mergedGroups?.length || 0} legacy timeline groups` });
    }
  }).catch(() => {}), [run, mergePlanDialog, avatar, activeChatFile, onForgetFiles, onRefresh, pushToast]);

  const handleRestoreLegacyBackup = useCallback((batchId, fileNames = null) => run(async () => {
    const result = await restoreLegacyBranchBackup(avatar, batchId, { fileNames });
    if (currentAvatar.current !== avatar) return;
    setLegacyBackups(result.backups);
    await onRefresh(avatar, activeChatFile);
    if (currentAvatar.current === avatar) {
      pushToast({ variant: 'success', message: `Restored ${result.restoredCount} original chat files` });
    }
  }), [run, avatar, activeChatFile, onRefresh, pushToast]);

  const handleDeleteLegacyBackup = useCallback((batchId = null) => run(async () => {
    const result = await deleteLegacyBranchBackup(avatar, batchId);
    if (currentAvatar.current === avatar) setLegacyBackups(result.backups);
  }), [run, avatar]);

  return { mergePlanDialog, setMergePlanDialog, legacyBackups, migrationBusy,
    handleInspectLegacyBranches, handleConfirmLegacyMerge, handleRestoreLegacyBackup, handleDeleteLegacyBackup };
}