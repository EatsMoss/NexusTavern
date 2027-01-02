import React, { useState, useMemo, useRef } from 'react';
import {
  Button,
  Dropdown,
  ImageCropModal,
  Input,
  LorebookCoverPlaceholder,
  Modal,
  OverlayScrollArea,
  SafeImage,
  UnsavedChangesModal,
  ViewTransitionStage,
  useImageCropQueue,
} from '@ui/index.js';
import { compressDataUrlForBookCover } from '@core/utils/imageCodec.js';
import { groupWorldsByLibraryFolder, buildWorldEntryHierarchy } from '@core/worlds/worldBookOrganization.js';
import { applyWorldOrganizationAction } from '@core/worlds/worldOrganizationActions.js';
import { JournalHubView } from './JournalHubView.jsx';
import { JournalBookView } from './JournalBookView.jsx';
import './JournalTomePanel.css';

const EMPTY_ARRAY = Object.freeze([]);

export function JournalTomePanel({
  worldsWs,
  onNotifyToast,
  cards = EMPTY_ARRAY,
  activeCharacter = null,
  activeCardFull = null,
  hasActiveCharacter = false,
  characterName = '',
  activeChatFile = '',
  activeChatWorld = '',
  activePersonaName = '',
  activePersonaLorebook = '',
  busyCharacterAction = false,
  onToggleBindActiveCharacter,
  onToggleBindCharacter,
  onSelectCharacter,
  onOpenBeforeEditor,
}) {
  const fileInputRef = useRef(null);
  const coverInputRef = useRef(null);
  const coverTargetRef = useRef(null);
  const [bookQuery, setBookQuery] = useState('');
  const [bookModal, setBookModal] = useState(null);
  const [folderModal, setFolderModal] = useState(null);
  const [moveFolderModal, setMoveFolderModal] = useState(null);
  const [organizationModal, setOrganizationModal] = useState(null);
  const [savingOrganization, setSavingOrganization] = useState(false);
  const [revealGroup, setRevealGroup] = useState(null);
  const [revealLibraryFolder, setRevealLibraryFolder] = useState(null);
  const [unsavedNavTarget, setUnsavedNavTarget] = useState(null);

  const { requestCropFile, cropModalProps } = useImageCropQueue({
    defaultTitle: 'Crop Lorebook Cover (1:1)',
  });

  const {
    worlds,
    scanSettings,
    selectedBookName,
    activeBookDoc,
    loadingBook,
    savingBook,
    isCurrentBookDirty,
    handleSaveActiveBook,
    handleRevertActiveBook,
    editingLoreTarget,
    draftLibraryFolders,
    libraryFolderOrders,
    openBook,
    handleToggleGlobalWorld,
    handleCreateBook,
    handlePatchBookOrganization,
    handleSetBookCoverImage,
    handleMoveBookToLibraryFolder,
    handleCreateLibraryFolder,
    handleRenameLibraryFolder,
    handleDissolveLibraryFolder,
    handleCommitLibraryLayout,
    handleRenameBook,
    handleDuplicateBook,
    handleDeleteBook,
    handleExportBook,
    handleExportAllBooks,
    exportingWorlds,
    handleImportBookFiles,
    openEntryEditor,
    handleStartNewEntry,
    handleToggleEntryEnabled,
    handleUpdateEntryOrder,
    handleMoveTreeNode,
    handleDuplicateEntry,
    handleDeleteEntries,
    handleBulkSetEntriesEnabled,
    handleBulkSetEntriesStrategy,
    handleTransferEntries,
  } = worldsWs;

  const handleOrganizationAction = (action) => {
    if (!activeBookDoc || loadingBook) return null;
    const patch = applyWorldOrganizationAction(activeBookDoc.organization, action);
    return handlePatchBookOrganization(activeBookDoc.name, patch);
  };

  const openOrganizationDialog = (kind, id = null, sectionId = null) => {
    if (!activeBookDoc || loadingBook) return;
    const key = kind === 'section' ? 'sections' : 'folders';
    const group = activeBookDoc.organization?.[key]?.find((item) => item.id === id);
    if (id && !group) return;
    setOrganizationModal({
      bookName: activeBookDoc.name, kind, id, sectionId,
      draft: group?.title || '',
    });
  };

  const handleOpenCreateSection = () => openOrganizationDialog('section');
  const handleOpenRenameSection = (id) => openOrganizationDialog('section', id);
  const handleOpenCreateFolder = ({ sectionId = null } = {}) =>
    openOrganizationDialog('folder', null, sectionId);
  const handleOpenRenameFolder = (id) => openOrganizationDialog('folder', id);
  const handleDeleteSection = (id) => handleOrganizationAction({ type: 'ungroup', kind: 'section', id });
  const handleDeleteFolder = (id) => handleOrganizationAction({ type: 'ungroup', kind: 'folder', id });
  const handleToggleGroupCollapsed = (action) =>
    handleOrganizationAction({ ...action, type: 'collapse' });
  const handleToggleGroupEnabled = ({ kind, id, enabled }) => {
    if (!activeBookDoc || loadingBook) return;
    const hierarchy = buildWorldEntryHierarchy(activeBookDoc.entries, activeBookDoc.organization);
    const groups = kind === 'section' ? hierarchy.sections
      : [...hierarchy.rootFolders, ...hierarchy.sections.flatMap((section) => section.folders)];
    const group = groups.find((item) => item.id === id);
    if (group) return handleBulkSetEntriesEnabled(group.allEntryUids, enabled);
  };

  const submitOrganizationModal = async (event) => {
    event?.preventDefault();
    if (!organizationModal?.draft.trim() || savingOrganization ||
      organizationModal.bookName !== activeBookDoc?.name) return;
    setSavingOrganization(true);
    try {
      const saved = await handleOrganizationAction({
        ...organizationModal,
        type: organizationModal.id ? 'rename' : 'create',
        title: organizationModal.draft,
      });
      if (saved) {
        if (!organizationModal.id) {
          const key = organizationModal.kind === 'section' ? 'sections' : 'folders';
          const previousIds = new Set((activeBookDoc.organization?.[key] || []).map((group) => group.id));
          const created = saved.organization?.[key]?.find((group) => !previousIds.has(group.id));
          if (created) setRevealGroup({ bookName: saved.name, key: `${organizationModal.kind}:${created.id}` });
        }
        setOrganizationModal(null);
      }
    } finally {
      setSavingOrganization(false);
    }
  };

  const availableFolderNames = useMemo(
    () =>
      groupWorldsByLibraryFolder(worlds, draftLibraryFolders, libraryFolderOrders).folders.map(
        (f) => f.name,
      ),
    [worlds, draftLibraryFolders, libraryFolderOrders],
  );

  const triggerPickCoverForBook = (bookName) => {
    coverTargetRef.current = { kind: 'book', name: bookName };
    coverInputRef.current?.click();
  };

  const triggerPickCoverForCreateModal = () => {
    coverTargetRef.current = { kind: 'create-modal' };
    coverInputRef.current?.click();
  };

  const handleCoverFileSelected = async (file) => {
    const target = coverTargetRef.current;
    coverTargetRef.current = null;
    if (!file || !target) return;
    const cropped = await requestCropFile(file, {
      aspectRatio: 1,
      title: 'Crop Lorebook Cover',
      subtitle: 'Square cover stored directly inside the lorebook .json file',
    });
    if (!cropped?.dataUrl) return;
    const compressed = await compressDataUrlForBookCover(cropped.dataUrl, {
      maxWidth: 256,
      aspectRatio: 1,
    });
    if (target.kind === 'book' && target.name) {
      await handleSetBookCoverImage(target.name, compressed);
    } else if (target.kind === 'create-modal') {
      setBookModal((prev) => (prev ? { ...prev, coverImage: compressed } : null));
    }
  };

  const linkedCharactersByWorld = useMemo(() => {
    const cardByAvatar = new Map();
    for (const c of Array.isArray(cards) ? cards : EMPTY_ARRAY) {
      if (!c) continue;
      const av = String(c.avatar || c.id || '').trim();
      if (!av) continue;
      cardByAvatar.set(av.toLowerCase(), c);
      cardByAvatar.set(av.replace(/\.(png|json)$/i, '').toLowerCase(), c);
      if (c.name) cardByAvatar.set(String(c.name).toLowerCase(), c);
    }

    const activeAvLower = String(activeCardFull?.avatar || '').trim().toLowerCase();
    const activePrimaryLower = String(activeCardFull?.extensions?.world || '').trim().toLowerCase();
    const activeAuxLowers = new Set(
      (Array.isArray(activeCardFull?.auxWorlds) ? activeCardFull.auxWorlds : []).map((x) =>
        String(x || '').trim().toLowerCase(),
      ),
    );

    const out = new Map();
    for (const w of worlds) {
      if (!w?.name) continue;
      const wLower = w.name.toLowerCase();
      const rawRefs = Array.isArray(w.boundCharacterAvatars) ? w.boundCharacterAvatars : [];
      const seenAv = new Set();
      const list = [];

      const pushCardObj = (cardObj, fallbackId = '') => {
        const key = String(cardObj?.avatar || cardObj?.id || fallbackId).toLowerCase();
        if (!key || seenAv.has(key)) return;
        seenAv.add(key);
        if (cardObj) {
          list.push(cardObj);
        } else if (fallbackId) {
          list.push({
            id: fallbackId,
            avatar: fallbackId,
            name: fallbackId.replace(/\.(png|json)$/i, ''),
          });
        }
      };

      for (const ref of rawRefs) {
        const refLower = String(ref || '').trim().toLowerCase();
        if (!refLower) continue;
        // Reflect live activeCardFull state immediately before server refresh settles
        if (activeAvLower && refLower === activeAvLower) {
          if (activePrimaryLower !== wLower && !activeAuxLowers.has(wLower)) {
            continue;
          }
        }
        pushCardObj(cardByAvatar.get(refLower), ref);
      }

      if (
        activeAvLower &&
        (activePrimaryLower === wLower || activeAuxLowers.has(wLower))
      ) {
        pushCardObj(cardByAvatar.get(activeAvLower) || activeCharacter, activeCardFull.avatar);
      }

      if (list.length > 0) out.set(wLower, list);
    }
    return out;
  }, [worlds, cards, activeCardFull, activeCharacter]);

  const qLower = bookQuery.trim().toLowerCase();
  const filteredWorlds = useMemo(
    () =>
      worlds.filter((w) => (!qLower ? true : String(w.name || '').toLowerCase().includes(qLower))),
    [worlds, qLower],
  );

  const primaryWorld = String(activeCardFull?.extensions?.world || '').trim();
  const auxWorlds = Array.isArray(activeCardFull?.auxWorlds)
    ? activeCardFull.auxWorlds
    : EMPTY_ARRAY;

  const activeContextItems = useMemo(() => {
    const items = [];
    const seen = new Set();
    const pushWorldRef = (name, roleLabel, iconName) => {
      const clean = String(name || '').trim();
      if (!clean) return;
      const key = `${roleLabel}:${clean.toLowerCase()}`;
      if (seen.has(key)) return;
      seen.add(key);
      const found = worlds.find((w) => w.name.toLowerCase() === clean.toLowerCase());
      items.push({
        name: found?.name || clean,
        exists: Boolean(found),
        entriesCount: found?.entriesCount ?? 0,
        coverImage: found?.coverImage || '',
        roleLabel,
        icon: iconName,
      });
    };

    if (hasActiveCharacter && primaryWorld) {
      pushWorldRef(primaryWorld, `Character · ${characterName || 'Primary'}`, 'addressCard');
    }
    if (hasActiveCharacter) {
      for (const aux of auxWorlds) pushWorldRef(aux, 'Character Aux', 'link');
    }
    if (activeChatFile && activeChatWorld) {
      pushWorldRef(activeChatWorld, 'Current Chat', 'comments');
    }
    if (activePersonaLorebook) {
      pushWorldRef(activePersonaLorebook, `Persona · ${activePersonaName || 'User'}`, 'user');
    }
    for (const gw of scanSettings?.globalSelect || []) {
      pushWorldRef(gw, 'Global', 'globe');
    }
    return items;
  }, [
    worlds,
    hasActiveCharacter,
    characterName,
    primaryWorld,
    auxWorlds,
    activeChatFile,
    activeChatWorld,
    activePersonaLorebook,
    activePersonaName,
    scanSettings?.globalSelect,
  ]);

  const currentViewKey = selectedBookName
    ? `book:${selectedBookName}`
    : 'hub';
  const currentDepth = selectedBookName ? 1 : 0;

  const submitBookModal = async (e) => {
    e?.preventDefault?.();
    if (!bookModal) return;
    const clean = String(bookModal.draft || '').trim();
    if (bookModal.mode === 'create' && clean) {
      const chosenFolder =
        bookModal.folderChoice === '__custom__'
          ? String(bookModal.customFolder || '').trim()
          : String(bookModal.folderChoice || '').trim();
      await handleCreateBook(clean, {
        libraryFolder: chosenFolder,
        coverImage: bookModal.coverImage || '',
      });
    } else if (bookModal.mode === 'rename' && clean && bookModal.targetName) {
      await handleRenameBook(bookModal.targetName, clean);
    } else if (bookModal.mode === 'delete' && bookModal.targetName) {
      await handleDeleteBook(bookModal.targetName);
    }
    setBookModal(null);
  };

  const submitFolderModal = async (e) => {
    e?.preventDefault?.();
    if (!folderModal) return;
    const clean = String(folderModal.draft || '').trim();
    if (!clean) return;
    if (folderModal.mode === 'create') {
      if (handleCreateLibraryFolder(clean)) {
        setBookQuery('');
        setRevealLibraryFolder({ id: clean.slice(0, 120).toLowerCase() });
      }
    } else if (folderModal.targetName) {
      await handleRenameLibraryFolder(folderModal.targetName, clean);
    }
    setFolderModal(null);
  };

  const submitMoveFolderModal = async (e) => {
    e?.preventDefault?.();
    if (!moveFolderModal) return;
    const targetFolder =
      moveFolderModal.folderChoice === '__custom__'
        ? String(moveFolderModal.customDraft || '').trim()
        : String(moveFolderModal.folderChoice || '').trim();
    await handleMoveBookToLibraryFolder(moveFolderModal.bookName, targetFolder);
    setMoveFolderModal(null);
  };

  const openMoveBookFolderDialog = (bookOrName) => {
    const bookObj =
      typeof bookOrName === 'string'
        ? worlds.find((w) => w.name === bookOrName)
        : bookOrName;
    const bookName = bookObj?.name || String(bookOrName || '');
    if (!bookName) return;
    const currentFolder =
      bookObj?.libraryFolder ||
      (activeBookDoc?.name === bookName
        ? activeBookDoc?.organization?.libraryFolder || ''
        : '');
    setMoveFolderModal({
      bookName,
      folderChoice: currentFolder || '',
      customDraft: '',
    });
  };

  const folderDropdownOptions = useMemo(
    () => [
      { value: '', label: 'Library Root (No Folder)' },
      ...availableFolderNames.map((f) => ({ value: f, label: f })),
      { value: '__custom__', label: '+ Create New Folder...' },
    ],
    [availableFolderNames],
  );

  const handleRequestOpenBook = (nextBookName) => {
    const cleanNext = String(nextBookName || '').trim();
    if (selectedBookName && isCurrentBookDirty && cleanNext !== selectedBookName) {
      setUnsavedNavTarget({ targetBook: cleanNext });
      return;
    }
    openBook(cleanNext);
  };

  return (
    <div className="bb-journal-tome">
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        multiple
        style={{ display: 'none' }}
        onChange={async (e) => {
          if (e.target.files?.length) await handleImportBookFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={coverInputRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleCoverFileSelected(file);
          e.target.value = '';
        }}
      />

      <OverlayScrollArea
        className="bb-journal-tome__scroll-wrap"
        disabled={Boolean(selectedBookName)}
        viewportClassName="bb-journal-tome__scroll"
        watchValue={`${currentViewKey}:${worlds.length}:${activeBookDoc?.entries?.length || 0}`}
      >
        <ViewTransitionStage
          viewKey={currentViewKey}
          depth={currentDepth}
          fill={Boolean(selectedBookName)}
          className="bb-journal-tome__stage"
        >
          {selectedBookName ? (
            <JournalBookView
              onNotifyToast={onNotifyToast}
              revealGroup={revealGroup?.bookName === selectedBookName ? revealGroup : null}
              bookDoc={activeBookDoc || { name: selectedBookName, entries: [] }}
              worlds={worlds}
              linkedCharacters={
                linkedCharactersByWorld.get(selectedBookName.toLowerCase()) || EMPTY_ARRAY
              }
              activeCharacter={hasActiveCharacter ? activeCharacter : null}
              availableCharacters={cards}
              bindingBusy={busyCharacterAction}
              loading={loadingBook}
              saving={savingBook}
              isDirty={isCurrentBookDirty}
              isGlobal={Boolean((scanSettings?.globalSelect || []).includes(selectedBookName))}
              editingEntryUid={
                editingLoreTarget?.bookName === selectedBookName
                  ? editingLoreTarget.entry?.uid
                  : null
              }
              onBack={() => handleRequestOpenBook('')}
              onSaveBook={handleSaveActiveBook}
              onRevertBook={handleRevertActiveBook}
              onBindCharacter={(avatar) => onToggleBindCharacter?.(avatar, selectedBookName, true)}
              onUnbindCharacter={(avatar) => onToggleBindCharacter?.(avatar, selectedBookName, false)}
              onSelectCharacter={onSelectCharacter}
              onToggleGlobal={handleToggleGlobalWorld}
              onStartNewEntry={() => handleStartNewEntry(onOpenBeforeEditor)}
              onSelectEntry={(entry) =>
                openEntryEditor(selectedBookName, entry, false, onOpenBeforeEditor)
              }
              onToggleEntryEnabled={handleToggleEntryEnabled}
              onUpdateEntryOrder={handleUpdateEntryOrder}
              onMoveTreeNode={handleMoveTreeNode}
              onDuplicateEntry={handleDuplicateEntry}
              onDeleteEntries={handleDeleteEntries}
              onOpenCreateSection={handleOpenCreateSection}
              onOpenRenameSection={handleOpenRenameSection}
              onDeleteSection={handleDeleteSection}
              onOpenCreateFolder={handleOpenCreateFolder}
              onOpenRenameFolder={handleOpenRenameFolder}
              onDeleteFolder={handleDeleteFolder}
              onToggleGroupEnabled={handleToggleGroupEnabled}
              onToggleGroupCollapsed={handleToggleGroupCollapsed}
              onBulkSetEntriesEnabled={handleBulkSetEntriesEnabled}
              onBulkSetEntriesStrategy={handleBulkSetEntriesStrategy}
              onTransferEntries={handleTransferEntries}
              onExportBook={() => handleExportBook(selectedBookName)}
              onOpenRenameBook={() =>
                setBookModal({ mode: 'rename', targetName: selectedBookName, draft: selectedBookName })
              }
              onDuplicateBook={() => handleDuplicateBook(selectedBookName)}
              onOpenDeleteBook={() =>
                setBookModal({ mode: 'delete', targetName: selectedBookName, draft: '' })
              }
              onTriggerSetCover={() => triggerPickCoverForBook(selectedBookName)}
              onRemoveCover={() => handleSetBookCoverImage(selectedBookName, '')}
              onOpenMoveBookFolder={() => openMoveBookFolderDialog(selectedBookName)}
            />
          ) : (
            <JournalHubView
              revealLibraryFolder={revealLibraryFolder}
              worlds={worlds}
              filteredWorlds={filteredWorlds}
              draftLibraryFolders={draftLibraryFolders}
              libraryFolderOrders={libraryFolderOrders}
              linkedCharactersByWorld={linkedCharactersByWorld}
              activeCharacter={hasActiveCharacter ? activeCharacter : null}
              bookQuery={bookQuery}
              onChangeBookQuery={setBookQuery}
              activeContextItems={activeContextItems}
              busyCharacterAction={busyCharacterAction}
              onToggleBindActiveCharacter={onToggleBindActiveCharacter}
              onCommitLibraryLayout={handleCommitLibraryLayout}
              onOpenBook={openBook}
              onOpenCreateBookModal={(initialFolder = '') =>
                setBookModal({
                  mode: 'create',
                  targetName: '',
                  draft: 'New Lorebook',
                  folderChoice: typeof initialFolder === 'string' ? initialFolder : '',
                  customFolder: '',
                  coverImage: '',
                })
              }
              onOpenCreateFolderModal={() =>
                setFolderModal({ mode: 'create', targetName: '', draft: '' })
              }
              onOpenRenameFolderModal={(name) =>
                setFolderModal({ mode: 'rename', targetName: name, draft: name })
              }
              onDissolveFolder={handleDissolveLibraryFolder}
              onTriggerImportFiles={() => fileInputRef.current?.click()}
              onToggleGlobalWorld={handleToggleGlobalWorld}
              onTriggerSetBookCover={triggerPickCoverForBook}
              onRemoveBookCover={(name) => handleSetBookCoverImage(name, '')}
              onOpenMoveBookFolderModal={openMoveBookFolderDialog}
              onOpenRenameBookModal={(name) =>
                setBookModal({ mode: 'rename', targetName: name, draft: name })
              }
              onDuplicateBook={handleDuplicateBook}
              onExportBook={handleExportBook}
              onExportAllBooks={handleExportAllBooks}
              exportingWorlds={exportingWorlds}
              onOpenDeleteBookModal={(name) =>
                setBookModal({ mode: 'delete', targetName: name, draft: '' })
              }
            />
          )}
        </ViewTransitionStage>
      </OverlayScrollArea>
      <Modal
        open={Boolean(bookModal)}
        onClose={() => setBookModal(null)}
        size="sm"
        title={
          bookModal?.mode === 'create'
            ? 'Create New Lorebook'
            : bookModal?.mode === 'rename'
              ? 'Rename Lorebook'
              : 'Delete Lorebook'
        }
        footer={
          <div className="bb-journal-modal-footer">
            <Button variant="b2" size="sm" onClick={() => setBookModal(null)}>
              Cancel
            </Button>
            <Button
              variant={bookModal?.mode === 'delete' ? 'b4' : 'b1'}
              emphasis="filled"
              size="sm"
              icon={bookModal?.mode === 'delete' ? 'trash' : 'check'}
              onClick={submitBookModal}
            >
              {bookModal?.mode === 'create'
                ? 'Create'
                : bookModal?.mode === 'rename'
                  ? 'Rename'
                  : 'Delete'}
            </Button>
          </div>
        }
      >
        {bookModal?.mode === 'delete' ? (
          <p className="bb-body-text" style={{ margin: 0 }}>
            Permanently delete <strong>{bookModal.targetName}</strong> from{' '}
            <code>worlds/</code>? This action cannot be undone.
          </p>
        ) : (
          <form
            onSubmit={submitBookModal}
            style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
          >
            <Input
              label="Lorebook Name"
              autoFocus
              value={bookModal?.draft || ''}
              onChange={(e) =>
                setBookModal((prev) => (prev ? { ...prev, draft: e.target.value } : null))
              }
              placeholder="e.g. Kingdom of Eldoria"
            />
            {bookModal?.mode === 'create' && (
              <>
                <Dropdown
                  label="Library Folder (Optional)"
                  searchable={false}
                  allowStars={false}
                  value={bookModal.folderChoice ?? ''}
                  onChange={(val) =>
                    setBookModal((prev) => (prev ? { ...prev, folderChoice: val } : null))
                  }
                  options={folderDropdownOptions}
                />
                {bookModal.folderChoice === '__custom__' && (
                  <Input
                    label="New Folder Name"
                    value={bookModal.customFolder || ''}
                    onChange={(e) =>
                      setBookModal((prev) =>
                        prev ? { ...prev, customFolder: e.target.value } : null,
                      )
                    }
                    placeholder="e.g. Dark Fantasy"
                  />
                )}
                <div className="bb-journal-cover-picker-row">
                  <div className="bb-journal-cover-picker-row__preview">
                    <SafeImage
                      src={bookModal.coverImage || ''}
                      alt="Cover preview"
                      className="bb-journal-cover-picker-row__img"
                      fallback={<LorebookCoverPlaceholder compact />}
                    />
                  </div>
                  <div className="bb-journal-cover-picker-row__actions">
                    <Button
                      variant="b1"
                      emphasis="tonal"
                      size="sm"
                      icon="image"
                      onClick={triggerPickCoverForCreateModal}
                    >
                      {bookModal.coverImage ? 'Change Cover' : 'Choose Cover'}
                    </Button>
                    {bookModal.coverImage && (
                      <Button
                        variant="b2"
                        size="sm"
                        icon="close"
                        onClick={() =>
                          setBookModal((prev) => (prev ? { ...prev, coverImage: '' } : null))
                        }
                      >
                        Remove Cover
                      </Button>
                    )}
                  </div>
                </div>
              </>
            )}
          </form>
        )}
      </Modal>
      <Modal
        open={Boolean(folderModal)}
        onClose={() => setFolderModal(null)}
        size="sm"
        title={folderModal?.mode === 'rename' ? 'Rename Lorebook Folder' : 'New Lorebook Folder'}
        footer={
          <div className="bb-journal-modal-footer">
            <Button variant="b2" size="sm" onClick={() => setFolderModal(null)}>
              Cancel
            </Button>
            <Button
              variant="b1"
              emphasis="filled"
              size="sm"
              icon="check"
              onClick={submitFolderModal}
            >
              {folderModal?.mode === 'rename' ? 'Rename' : 'Create Folder'}
            </Button>
          </div>
        }
      >
        <form onSubmit={submitFolderModal}>
          <Input
            label="Folder Name"
            autoFocus
            value={folderModal?.draft || ''}
            onChange={(e) =>
              setFolderModal((prev) => (prev ? { ...prev, draft: e.target.value } : null))
            }
            placeholder="e.g. Sci-Fi Settings"
          />
        </form>
      </Modal>

      <Modal
        open={Boolean(moveFolderModal)}
        onClose={() => setMoveFolderModal(null)}
        size="sm"
        title="Move Lorebook to Folder"
        footer={
          <div className="bb-journal-modal-footer">
            <Button variant="b2" size="sm" onClick={() => setMoveFolderModal(null)}>
              Cancel
            </Button>
            <Button
              variant="b1"
              emphasis="filled"
              size="sm"
              icon="check"
              onClick={submitMoveFolderModal}
            >
              Save Folder
            </Button>
          </div>
        }
      >
        {moveFolderModal && (
          <form
            onSubmit={submitMoveFolderModal}
            style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
          >
            <Dropdown
              label={`Folder for "${moveFolderModal.bookName}"`}
              searchable={false}
              allowStars={false}
              value={moveFolderModal.folderChoice}
              onChange={(val) =>
                setMoveFolderModal((prev) => (prev ? { ...prev, folderChoice: val } : null))
              }
              options={folderDropdownOptions}
            />
            {moveFolderModal.folderChoice === '__custom__' && (
              <Input
                label="New Folder Name"
                autoFocus
                value={moveFolderModal.customDraft || ''}
                onChange={(e) =>
                  setMoveFolderModal((prev) =>
                    prev ? { ...prev, customDraft: e.target.value } : null,
                  )
                }
                placeholder="e.g. Campaign Worlds"
              />
            )}
          </form>
        )}
      </Modal>

      <Modal
        open={Boolean(organizationModal)}
        onClose={() => { if (!savingOrganization) setOrganizationModal(null); }}
        size="sm"
        title={`${organizationModal?.id ? 'Rename' : 'New'} ${organizationModal?.kind === 'section' ? 'Section' : 'Entry Folder'}`}
        footer={
          <div className="bb-journal-modal-footer">
            <Button variant="b2" size="sm" disabled={savingOrganization}
              onClick={() => setOrganizationModal(null)}>Cancel</Button>
            <Button variant="b1" emphasis="filled" size="sm" icon="check"
              disabled={savingOrganization || !organizationModal?.draft.trim()}
              onClick={submitOrganizationModal}>Save</Button>
          </div>
        }
      >
        <form onSubmit={submitOrganizationModal}>
          <Input label="Name" autoFocus disabled={savingOrganization}
            value={organizationModal?.draft || ''}
            onChange={(event) => setOrganizationModal((prev) => prev
              ? { ...prev, draft: event.target.value } : null)} />
        </form>
      </Modal>
      <UnsavedChangesModal
        open={Boolean(unsavedNavTarget)}
        title="Unsaved Lorebook Changes"
        subtitle={`You have unsaved edits in "${selectedBookName}"`}
        saveLabel={unsavedNavTarget?.targetBook ? 'Save & Switch' : 'Save & Leave'}
        discardLabel={unsavedNavTarget?.targetBook ? 'Discard & Switch' : 'Discard & Leave'}
        onCancel={() => setUnsavedNavTarget(null)}
        onDiscard={() => {
          const target = unsavedNavTarget;
          setUnsavedNavTarget(null);
          if (target) openBook(target.targetBook, { discardDraft: true });
        }}
        onSave={async () => {
          const target = unsavedNavTarget;
          setUnsavedNavTarget(null);
          const saved = await handleSaveActiveBook();
          if (saved && target) openBook(target.targetBook);
        }}
        message={
          unsavedNavTarget?.targetBook ? (
            <>
              Would you like to save your changes to <strong>{selectedBookName}</strong> before switching to{' '}
              <strong>{unsavedNavTarget.targetBook}</strong>?
            </>
          ) : (
            <>
              Would you like to save your changes to <strong>{selectedBookName}</strong> before leaving?
            </>
          )
        }
      />
      <ImageCropModal {...cropModalProps} />
    </div>
  );
}


