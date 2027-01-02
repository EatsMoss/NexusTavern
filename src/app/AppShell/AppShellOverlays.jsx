import React, { lazy, Suspense, useState } from 'react';
import {
  Badge,
  BookmarkRibbons,
  Icon,
  SafeImage,
  Button,
  Dropdown,
  Tooltip,
  Input,
  SettingsGroup,
  SettingsCard,
  Modal,
  UnsavedChangesModal,
  SplashScreen,
  OverlayScrollArea,
} from '@ui/index.js';
import { formatGroupName } from '@core/groups/groupPromptModel.js';

const LazyGroupCardCatalogGrid = lazy(() =>
  import('@features/groups/GroupCardCatalogModal.jsx').then((m) => ({
    default: m.GroupCardCatalogGrid,
  })),
);

const LazyDuplicateBranchesModal = lazy(() =>
  import('@ui/organisms/DuplicateBranchesModal/DuplicateBranchesModal.jsx').then((m) => ({
    default: m.DuplicateBranchesModal,
  })),
);

const LazyMergeBranchesModal = lazy(() =>
  import('@ui/organisms/MergeBranchesModal/MergeBranchesModal.jsx').then((m) => ({
    default: m.MergeBranchesModal,
  })),
);

const LazyDeadEndCleanupModal = lazy(() =>
  import('@ui/organisms/DeadEndCleanupModal/DeadEndCleanupModal.jsx').then((m) => ({
    default: m.DeadEndCleanupModal,
  })),
);

const LazyChatRenameModal = lazy(() =>
  import('@ui/organisms/ChatRenameModal/ChatRenameModal.jsx').then((m) => ({
    default: m.ChatRenameModal,
  })),
);

const LazyWelcomeModal = lazy(() =>
  import('@ui/organisms/WelcomeModal/WelcomeModal.jsx').then((m) => ({
    default: m.WelcomeModal,
  })),
);

const LazyApiHubModal = lazy(() =>
  import('@features/api-hub/ApiHubModal.jsx').then((m) => ({ default: m.ApiHubModal })),
);

const LazyRemoteAccessModal = lazy(() =>
  import('@ui/organisms/RemoteAccessModal/RemoteAccessModal.jsx').then((m) => ({ default: m.RemoteAccessModal })),
);
const LazyImageCropModal = lazy(() =>
  import('@ui/organisms/ImageCropModal/ImageCropModal.jsx').then((m) => ({ default: m.ImageCropModal })),
);

/**
 * Top-layer modal and splash overlays composed at the `src/app/AppShell/` boundary.
 */
export function AppShellOverlays({
  viewMode,
  boot,
  onFocusWelcomeTourStep,
  characterWs,
  chat,
  personasWs,
  apiHub,
  sheetDismiss,
  lowGpu,
  splashExitStyle = 'mist',
  splashExitResolution = 'medium',
  stImporter,
  qrModalOpen,
  onCloseQrModal,
  serverStatus,
  tunnelBusy,
  keyRotating,
  onRefreshStatus,
  onToggleTunnelWithToast,
  onRotatePairingKeyWithToast,
  onNotifyToast,
}) {
  // Load on first use, then retain modal state and its existing close animation.
  const [remoteAccessLoaded, setRemoteAccessLoaded] = useState(false);
  const [imageCropLoaded, setImageCropLoaded] = useState(false);
  if (qrModalOpen && !remoteAccessLoaded) setRemoteAccessLoaded(true);
  if (characterWs.portraitCropModalProps?.open && !imageCropLoaded) setImageCropLoaded(true);
  const {
    welcomeModalOpen,
    bootSplashOpen,
    bootSplashExiting,
    bootStage,
    markOnboardingDismissed,
  } = boot;
  const bootStageStepLabel = bootStage.stepLabel;
  const bootStageProgress = bootStage.progress;
  const onOpenCreatePersonaModal = personasWs.handleOpenCreatePersonaModal;
  const {
    apiModalOpen,
    apiHubState,
    handleCreateCustomHubConn: onCreateCustomHubConn,
    setApiModalOpen,
  } = apiHub;
  const onCloseApiModal = () => {
    setApiModalOpen(false);
    if (boot.onboardingSetupPending) {
      boot.finishOnboardingSetup();
      onOpenCreatePersonaModal();
    }
  };
  const {
    renameDialog,
    setRenameDialog,
    renameDialogUnsavedOpen,
    setRenameDialogUnsavedOpen,
    handleConfirmRenameDialog: onConfirmRenameDialog,
    deleteDialog,
    setDeleteDialog,
    handleDeleteTag: onDeleteTag,
    handleDeleteCard: onDeleteCard,
    createGroupDialog,
    setCreateGroupDialog,
    createGroupUnsavedOpen,
    setCreateGroupUnsavedOpen,
    handleConfirmCreateGroup: onConfirmCreateGroup,
    bulkDeleteDialog,
    setBulkDeleteDialog,
    handleConfirmBulkDelete: onConfirmBulkDelete,
  } = characterWs;
  const {
    workspaceUnsavedGuard,
    handleCancelWorkspaceGuard: onCancelWorkspaceGuard,
    handleDiscardWorkspaceGuard: onDiscardWorkspaceGuard,
    handleConfirmSaveWorkspaceGuard: onSaveWorkspaceGuard,
  } = sheetDismiss;
  return (
    <>
      {welcomeModalOpen && !bootSplashOpen && viewMode === 'tavern' && (
        <Suspense fallback={null}>
          <LazyWelcomeModal
            open
            onClose={markOnboardingDismissed}
            onStartEmpty={() => {
              markOnboardingDismissed();
              boot.beginOnboardingSetup();
              setApiModalOpen(true);
            }}
            onFocusTourStep={onFocusWelcomeTourStep}
            importer={stImporter}
          />
        </Suspense>
      )}

      {apiModalOpen && (
        <Suspense fallback={null}>
          <LazyApiHubModal
            open
            hubState={apiHubState}
            onClose={onCloseApiModal}
            onCreateCustomProvider={onCreateCustomHubConn}
            skipLabel={boot.onboardingSetupPending ? 'Skip' : ''}
          />
        </Suspense>
      )}

      {remoteAccessLoaded && <Suspense fallback={null}><LazyRemoteAccessModal
        open={qrModalOpen}
        onClose={onCloseQrModal}
        serverStatus={serverStatus}
        tunnelBusy={tunnelBusy}
        keyRotating={keyRotating}
        onToggleTunnel={onToggleTunnelWithToast}
        onRotateKey={onRotatePairingKeyWithToast}
        onRefreshStatus={onRefreshStatus}
        onNotify={onNotifyToast}
      /></Suspense>}

      {/* Rename Card / Tag / Folder Modal */}
      <Modal
        open={Boolean(renameDialog)}
        onClose={() => {
          if (
            renameDialog &&
            String(renameDialog.name || '').trim() !==
              String(renameDialog.initialName ?? '').trim()
          ) {
            setRenameDialogUnsavedOpen(true);
            return;
          }
          setRenameDialogUnsavedOpen(false);
          setRenameDialog(null);
        }}
        title={
          renameDialog?.kind === 'tag'
            ? 'Rename Tag'
            : renameDialog?.kind === 'folder'
              ? 'Rename Folder'
              : 'Rename Character'
        }
        subtitle={renameDialog?.initialName ? `Current: ${renameDialog.initialName}` : undefined}
        icon="edit"
        width={420}
        footer={
          <>
            <Button
              variant="b1"
              emphasis="outlined"
              onClick={() => {
                if (
                  renameDialog &&
                  String(renameDialog.name || '').trim() !==
                    String(renameDialog.initialName ?? '').trim()
                ) {
                  setRenameDialogUnsavedOpen(true);
                  return;
                }
                setRenameDialogUnsavedOpen(false);
                setRenameDialog(null);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="b1"
              emphasis="filled"
              icon="check"
              disabled={!renameDialog?.name?.trim()}
              onClick={onConfirmRenameDialog}
            >
              Save
            </Button>
          </>
        }
      >
        {renameDialog && (
          <div
            onKeyDown={(e) => {
              if (e.key === 'Enter' && renameDialog.name.trim()) {
                e.preventDefault();
                onConfirmRenameDialog();
              }
            }}
          >
            <Input
              label="Name"
              value={renameDialog.name}
              onChange={(e) =>
                setRenameDialog((prev) => (prev ? { ...prev, name: e.target.value } : null))
              }
              placeholder="Enter new name..."
            />
          </div>
        )}
      </Modal>

      {/* Confirm Delete Card / Tag Modal */}
      <Modal
        open={Boolean(deleteDialog)}
        onClose={() => setDeleteDialog(null)}
        title={
          deleteDialog?.kind === 'tag'
            ? 'Delete Tag'
            : deleteDialog?.isGroup
              ? 'Delete Group'
              : 'Delete Character'
        }
        subtitle="This action cannot be undone"
        icon="trash"
        width={420}
        footer={
          <>
            <Button variant="b1" emphasis="outlined" onClick={() => setDeleteDialog(null)}>
              Cancel
            </Button>
            <Button
              variant="b4"
              icon="trash"
              onClick={() => {
                if (!deleteDialog) return;
                if (deleteDialog.kind === 'tag') {
                  onDeleteTag(deleteDialog.id);
                } else {
                  onDeleteCard(deleteDialog.id, {
                    deleteChats: Boolean(deleteDialog.deleteChats),
                    isGroup: Boolean(deleteDialog.isGroup),
                  });
                }
                setDeleteDialog(null);
              }}
            >
              Delete
            </Button>
          </>
        }
      >
        {deleteDialog && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="bb-unsaved-modal__message">
              {deleteDialog.kind === 'tag' ? (
                <>
                  Delete tag <strong>&ldquo;{deleteDialog.name}&rdquo;</strong>? Character cards will
                  remain intact.
                </>
              ) : (
                <>
                  Permanently delete <strong>&ldquo;{deleteDialog.name}&rdquo;</strong>?
                </>
              )}
            </div>

            {deleteDialog.kind !== 'tag' && (
              <SettingsGroup>
                <SettingsCard
                  icon="comments"
                  title="Also delete chat files"
                  description="Remove all associated .jsonl chat histories from disk"
                  checked={Boolean(deleteDialog.deleteChats)}
                  onToggle={(checked) =>
                    setDeleteDialog((prev) =>
                      prev ? { ...prev, deleteChats: Boolean(checked) } : null,
                    )
                  }
                />
              </SettingsGroup>
            )}
          </div>
        )}
      </Modal>

      {/* Create Group Chat Modal (Multi-Select) */}
      <Modal
        open={Boolean(createGroupDialog)}
        onClose={() => {
          if (
            createGroupDialog &&
            String(createGroupDialog.name || '').trim() !==
              String(createGroupDialog.initialName ?? '').trim()
          ) {
            setCreateGroupUnsavedOpen(true);
            return;
          }
          setCreateGroupUnsavedOpen(false);
          setCreateGroupDialog(null);
        }}
        title="Create Group Chat"
        badge={
          createGroupDialog ? (
            <Badge counter variant="tonal" size="sm" mono>
              {(createGroupDialog.members || []).length} selected
            </Badge>
          ) : null
        }
        icon="users"
        width={640}
        footer={
          <>
            <Button
              variant="b1"
              emphasis="outlined"
              onClick={() => {
                if (
                  createGroupDialog &&
                  String(createGroupDialog.name || '').trim() !==
                    String(createGroupDialog.initialName ?? '').trim()
                ) {
                  setCreateGroupUnsavedOpen(true);
                  return;
                }
                setCreateGroupUnsavedOpen(false);
                setCreateGroupDialog(null);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="b1"
              emphasis="filled"
              icon="check"
              disabled={
                !createGroupDialog?.name?.trim() ||
                (createGroupDialog?.members || []).length === 0
              }
              onClick={onConfirmCreateGroup}
            >
              Create Group
            </Button>
          </>
        }
      >
        {createGroupDialog && (
          <div
            style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
            onKeyDown={(e) => {
              if (
                e.key === 'Enter' &&
                createGroupDialog.name.trim() &&
                (createGroupDialog.members || []).length > 0
              ) {
                e.preventDefault();
                onConfirmCreateGroup();
              }
            }}
          >
            <Input
              label="Group Name"
              value={createGroupDialog.name}
              onChange={(e) =>
                setCreateGroupDialog((prev) =>
                  prev
                    ? { ...prev, name: e.target.value, customNameEdited: true }
                    : null,
                )
              }
              placeholder="Auto-generated from scenario & characters..."
            />

            <div className="bb-m3-field">
              <div className="bb-m3-field__label-row">
                <label className="bb-m3-field__label">Lorebook (optional)</label>
              </div>
              <Dropdown
                options={[
                  { value: '', label: '— None —' },
                  ...(Array.isArray(characterWs.worlds) ? characterWs.worlds : [])
                    .map((w) => {
                      const name = typeof w === 'string' ? w.trim() : String(w?.name || '').trim();
                      if (!name) return null;
                      const count =
                        typeof w === 'object' && w?.entriesCount !== undefined
                          ? `${w.entriesCount}`
                          : undefined;
                      return {
                        value: name,
                        label: name,
                        ...(count !== undefined ? { meta: count } : {}),
                      };
                    })
                    .filter(Boolean),
                ]}
                value={String(createGroupDialog.lorebook || '').trim()}
                onChange={(nextLorebook) =>
                  setCreateGroupDialog((prev) =>
                    prev ? { ...prev, lorebook: String(nextLorebook || '').trim() } : null,
                  )
                }
                allowStars={false}
                placeholder="— None —"
                searchPlaceholder="Search lorebooks…"
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {(createGroupDialog.scenarioCard || (createGroupDialog.members || []).length > 0) && (
                <OverlayScrollArea viewportClassName="bb-m3-ms-modal-members" variant="compact">
                  {createGroupDialog.scenarioCard && (
                    <span className="bb-m3-ms-modal-member-pill">
                      <Icon name="bookOpen" size={12} />
                      <SafeImage
                        portrait
                        src={
                          createGroupDialog.scenarioCard.thumbnailUrl ||
                          createGroupDialog.scenarioCard.avatarUrl ||
                          null
                        }
                        alt={createGroupDialog.scenarioCard.name}
                        className="bb-m3-ms-modal-member-avatar"
                        fallback={
                          <span className="bb-m3-ms-modal-member-avatar">
                            {createGroupDialog.scenarioCard.initials ||
                              createGroupDialog.scenarioCard.name?.[0] ||
                              'SC'}
                          </span>
                        }
                      />
                      <span className="bb-m3-ms-modal-member-name">
                        {createGroupDialog.scenarioCard.name}
                      </span>
                      <Tooltip content="Remove scenario card">
                        <button
                          type="button"
                          className="bb-m3-ms-modal-member-remove"
                          aria-label="Remove scenario card"
                          onClick={() =>
                            setCreateGroupDialog((prev) => {
                              if (!prev) return null;
                              const nextName = prev.customNameEdited
                                ? prev.name
                                : formatGroupName({
                                    scenarioName: '',
                                    memberNames: (prev.members || []).map((m) => m.name),
                                  });
                              return { ...prev, scenarioCard: null, name: nextName };
                            })
                          }
                        >
                          <Icon name="close" size={11} />
                        </button>
                      </Tooltip>
                    </span>
                  )}
                  {(createGroupDialog.members || []).map((member) => {
                    const avatarSrc = member.thumbnailUrl || member.avatarUrl || null;
                    return (
                      <span key={member.id} className="bb-m3-ms-modal-member-pill">
                        <SafeImage portrait
                          src={avatarSrc}
                          alt={member.name}
                          className="bb-m3-ms-modal-member-avatar"
                          fallback={
                            <span className="bb-m3-ms-modal-member-avatar">
                              {member.initials || member.name?.[0] || 'CH'}
                            </span>
                          }
                        />
                        <span className="bb-m3-ms-modal-member-name">{member.name}</span>
                        <Tooltip content={`Remove ${member.name}`}>
                          <button
                            type="button"
                            className="bb-m3-ms-modal-member-remove"
                            aria-label={`Remove ${member.name}`}
                            onClick={() =>
                              setCreateGroupDialog((prev) => {
                                if (!prev) return null;
                                const nextMembers = (prev.members || []).filter(
                                  (m) => m.id !== member.id,
                                );
                                const nextName = prev.customNameEdited
                                  ? prev.name
                                  : nextMembers.length > 0 || prev.scenarioCard
                                    ? formatGroupName({
                                        scenarioName: prev.scenarioCard?.name || '',
                                        memberNames: nextMembers.map((m) => m.name),
                                      })
                                    : '';
                                return { ...prev, members: nextMembers, name: nextName };
                              })
                            }
                          >
                            <Icon name="close" size={11} />
                          </button>
                        </Tooltip>
                      </span>
                    );
                  })}
                </OverlayScrollArea>
              )}

              <BookmarkRibbons
                variant="secondary"
                activeId={createGroupDialog.pickerTab || 'members'}
                onChange={(nextTab) =>
                  setCreateGroupDialog((prev) => (prev ? { ...prev, pickerTab: nextTab, query: '' } : null))
                }
                tabs={[
                  {
                    id: 'members',
                    label: 'Characters',
                    icon: 'users',
                    count: (createGroupDialog.members || []).length,
                  },
                  {
                    id: 'scenario',
                    label: 'Scenario (optional)',
                    icon: 'bookOpen',
                    count: createGroupDialog.scenarioCard ? 1 : 0,
                  },
                ]}
              />

              {(createGroupDialog.pickerTab || 'members') === 'scenario' ? (
                <Suspense fallback={null}>
                  <LazyGroupCardCatalogGrid
                  cards={characterWs.cards || []}
                  mode="single"
                  selectedIds={createGroupDialog.scenarioCard ? [createGroupDialog.scenarioCard.id] : []}
                  query={createGroupDialog.query || ''}
                  onQueryChange={(nextQ) =>
                    setCreateGroupDialog((prev) => (prev ? { ...prev, query: nextQ } : null))
                  }
                  searchPlaceholder="Search scenario cards…"
                  emptyTitle="No scenario cards found"
                  onSelectCard={(picked) => {
                    if (!picked) return;
                    setCreateGroupDialog((prev) => {
                      if (!prev) return null;
                      const isSame = prev.scenarioCard?.id === picked.id;
                      const nextScenario = isSame ? null : picked;
                      const nextMembers = nextScenario
                        ? (prev.members || []).filter((m) => m.id !== nextScenario.id)
                        : prev.members || [];
                      const nextName = prev.customNameEdited
                        ? prev.name
                        : nextMembers.length > 0 || nextScenario
                          ? formatGroupName({
                              scenarioName: nextScenario?.name || '',
                              memberNames: nextMembers.map((m) => m.name),
                            })
                          : '';
                      return {
                        ...prev,
                        scenarioCard: nextScenario,
                        members: nextMembers,
                        name: nextName,
                      };
                    });
                  }}
                />
                </Suspense>
              ) : (
                <Suspense fallback={null}>
                  <LazyGroupCardCatalogGrid
                  cards={characterWs.cards || []}
                  mode="multi"
                  selectedIds={(createGroupDialog.members || []).map((m) => m.id)}
                  excludeIds={createGroupDialog.scenarioCard ? [createGroupDialog.scenarioCard.id] : []}
                  query={createGroupDialog.query || ''}
                  onQueryChange={(nextQ) =>
                    setCreateGroupDialog((prev) => (prev ? { ...prev, query: nextQ } : null))
                  }
                  searchPlaceholder="Search characters to add…"
                  emptyTitle="No characters found"
                  onToggleCard={(card) => {
                    setCreateGroupDialog((prev) => {
                      if (!prev) return null;
                      const exists = (prev.members || []).some((m) => m.id === card.id);
                      const nextMembers = exists
                        ? (prev.members || []).filter((m) => m.id !== card.id)
                        : [...(prev.members || []), card];
                      const nextName = prev.customNameEdited
                        ? prev.name
                        : nextMembers.length > 0 || prev.scenarioCard
                          ? formatGroupName({
                              scenarioName: prev.scenarioCard?.name || '',
                              memberNames: nextMembers.map((m) => m.name),
                            })
                          : '';
                      return { ...prev, members: nextMembers, name: nextName };
                    });
                  }}
                />
                </Suspense>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Bulk Delete Confirmation Modal (Multi-Select) */}
      <Modal
        open={Boolean(bulkDeleteDialog)}
        onClose={() => setBulkDeleteDialog(null)}
        title={`Delete ${bulkDeleteDialog?.items?.length || 0} Selected Item(s)`}
        subtitle="This action cannot be undone"
        icon="trash"
        width={460}
        footer={
          <>
            <Button
              variant="b1"
              emphasis="outlined"
              onClick={() => setBulkDeleteDialog(null)}
            >
              Cancel
            </Button>
            <Button
              variant="b4"
              icon="trash"
              onClick={onConfirmBulkDelete}
            >
              Delete ({bulkDeleteDialog?.items?.length || 0})
            </Button>
          </>
        }
      >
        {bulkDeleteDialog && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <OverlayScrollArea
              viewportClassName="bb-m3-ms-modal-members"
              variant="compact"
            >
              {bulkDeleteDialog.items.map((item) => {
                const avatarSrc = item.thumbnailUrl || item.avatarUrl || null;
                return (
                  <span key={item.id} className="bb-m3-ms-modal-member-pill">
                    <SafeImage portrait
                      src={avatarSrc}
                      alt={item.name}
                      className="bb-m3-ms-modal-member-avatar"
                      fallback={
                        <span className="bb-m3-ms-modal-member-avatar">
                          {item.initials || item.name?.[0] || 'CH'}
                        </span>
                      }
                    />
                    <span>{item.name}</span>
                  </span>
                );
              })}
            </OverlayScrollArea>

            <SettingsGroup>
              <SettingsCard
                icon="comments"
                title="Also delete chat files"
                description="Remove all associated .jsonl chat histories from disk"
                checked={Boolean(bulkDeleteDialog.deleteChats)}
                onToggle={(checked) =>
                  setBulkDeleteDialog((prev) =>
                    prev ? { ...prev, deleteChats: Boolean(checked) } : null,
                  )
                }
              />
            </SettingsGroup>
          </div>
        )}
      </Modal>

      <UnsavedChangesModal
        open={renameDialogUnsavedOpen && Boolean(renameDialog)}
        subtitle={
          renameDialog?.kind === 'tag'
            ? 'Rename Tag'
            : renameDialog?.kind === 'folder'
              ? 'Rename Folder'
              : 'Rename Character'
        }
        itemName={
          String(renameDialog?.name || '').trim() ||
          renameDialog?.initialName ||
          'Item'
        }
        saveLabel="Save"
        canSave={Boolean(renameDialog?.name?.trim())}
        cannotSaveReason="Name cannot be empty."
        onCancel={() => setRenameDialogUnsavedOpen(false)}
        onDiscard={() => {
          setRenameDialogUnsavedOpen(false);
          setRenameDialog(null);
        }}
        onSave={onConfirmRenameDialog}
      />

      <UnsavedChangesModal
        open={createGroupUnsavedOpen && Boolean(createGroupDialog)}
        subtitle="Create Group Chat"
        itemName={String(createGroupDialog?.name || '').trim() || 'New Group'}
        saveLabel="Create Group"
        canSave={Boolean(createGroupDialog?.name?.trim())}
        cannotSaveReason="Group name cannot be empty."
        onCancel={() => setCreateGroupUnsavedOpen(false)}
        onDiscard={() => {
          setCreateGroupUnsavedOpen(false);
          setCreateGroupDialog(null);
        }}
        onSave={onConfirmCreateGroup}
      />

      <UnsavedChangesModal
        open={Boolean(workspaceUnsavedGuard)}
        subtitle={workspaceUnsavedGuard?.subtitle || 'Your recent edits have not been saved yet'}
        itemName={workspaceUnsavedGuard?.itemName || ''}
        saveLabel={workspaceUnsavedGuard?.saveLabel || 'Save & Close'}
        canSave={Boolean(workspaceUnsavedGuard?.canSave)}
        cannotSaveReason={workspaceUnsavedGuard?.cannotSaveReason || ''}
        busy={Boolean(workspaceUnsavedGuard?.busy)}
        onCancel={onCancelWorkspaceGuard}
        onDiscard={onDiscardWorkspaceGuard}
        onSave={onSaveWorkspaceGuard}
      />

      {imageCropLoaded && <Suspense fallback={null}>
        <LazyImageCropModal {...(characterWs.portraitCropModalProps || {})} />
      </Suspense>}

      {chat?.duplicatePlanDialog && (
        <Suspense fallback={null}>
          <LazyDuplicateBranchesModal
            open
            plan={chat.duplicatePlanDialog}
            busy={Boolean(chat?.deduplicating)}
            onClose={() => !chat?.deduplicating && chat?.setDuplicatePlanDialog?.(null)}
            onConfirm={() => chat?.handleConfirmRemoveDuplicates?.()}
          />
        </Suspense>
      )}

      {chat?.mergePlanDialog && (
        <Suspense fallback={null}>
          <LazyMergeBranchesModal
            open
            plan={chat.mergePlanDialog}
            busy={chat.migrationBusy}
            onClose={() => !chat.migrationBusy && chat.setMergePlanDialog(null)}
            onConfirm={chat.handleConfirmLegacyMerge}
          />
        </Suspense>
      )}

      {chat?.deadEndPlanDialog && (
        <Suspense fallback={null}>
          <LazyDeadEndCleanupModal
            open
            plan={chat.deadEndPlanDialog}
            busy={Boolean(chat?.cleaningDeadEnds)}
            onClose={() => !chat?.cleaningDeadEnds && chat?.setDeadEndPlanDialog?.(null)}
            onConfirm={(selectedFiles) => chat?.handleConfirmCleanDeadEnds?.(selectedFiles)}
          />
        </Suspense>
      )}

      {chat?.chatRenameDialog && (
        <Suspense fallback={null}>
          <LazyChatRenameModal
            open
            target={chat.chatRenameDialog}
            saving={Boolean(chat?.savingChatRename)}
            onSave={(nextTitle) => chat?.handleSaveChatRename?.(nextTitle)}
            onRemove={(target) => chat?.handleRemoveCheckpointFromRenameDialog?.(target)}
            onClose={() => !chat?.savingChatRename && chat?.setChatRenameDialog?.(null)}
          />
        </Suspense>
      )}

      <SplashScreen
        open={bootSplashOpen}
        exiting={bootSplashExiting}
        stepLabel={bootStageStepLabel}
        progress={bootStageProgress}
        lowGpu={lowGpu}
        exitStyle={splashExitStyle}
        exitResolution={splashExitResolution}
      />
    </>
  );
}
