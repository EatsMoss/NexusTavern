import { useState, useCallback, useRef } from 'react';
import { serializeCardEditableSnapshot } from '@core/cards/cardEditorModel.js';
import { useCharacterGallery } from './useCharacterGallery.js';

/**
 * Owns library selection, the editable card, clean baseline, and dialog state.
 * Dependencies and returned commands are explicit; no global workspace store.
 */
export function useCharacterSessionState({ onPersonasLoaded, onPersonasUpdated, onRefreshOpenaiPresets, onResetActiveCardChatSession }) {

  const [cards, setCards] = useState([]);

  const [loadingCards, setLoadingCards] = useState(true);

  const [selectedCardId, setSelectedCardId] = useState('');

  const selectedCardIdRef = useRef(selectedCardId);

  selectedCardIdRef.current = selectedCardId;

  const [activeCardFull, setActiveCardFull] = useState(null);

  const [cleanCardSnapshot, setCleanCardSnapshot] = useState('');

  const cleanCardObjRef = useRef(null);

  const [busyPortrait, setBusyPortrait] = useState(false);

  const [busyLinksAction, setBusyLinksAction] = useState(false);

  const [worlds, setWorlds] = useState([]);

  const [activeIntroIdx, setActiveIntroIdx] = useState(0);

  const [editingIntroTarget, setEditingIntroTarget] = useState(null);

  const [cardSaveStatus, setCardSaveStatus] = useState('');

  const [cardSaving, setCardSaving] = useState(false);

  const [tags, setTags] = useState([]);

  const [groups, setGroups] = useState([]);

  const [hiddenTagIds, setHiddenTagIds] = useState(() => {
      try {
        const raw = localStorage.getItem('nexustavern_hidden_tags_v1');
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed.map(String) : [];
      } catch {
        return [];
      }
    });

  const [galleryStatus, setGalleryStatus] = useState('');

  const [exportingCharacters, setExportingCharacters] = useState(false);

  const gallery = useCharacterGallery();

  const [multiSelectActive, setMultiSelectActive] = useState(false);

  const [multiSelectedIds, setMultiSelectedIds] = useState([]);

  const [multiSelectSubpopover, setMultiSelectSubpopover] = useState(null);

  const [multiFolderInput, setMultiFolderInput] = useState('New Folder');

  const [multiTagInput, setMultiTagInput] = useState('');

  const [lastMultiClick, setLastMultiClick] = useState({ id: null, selected: true });

  const [renameDialog, setRenameDialog] = useState(null);

  const [renameDialogUnsavedOpen, setRenameDialogUnsavedOpen] = useState(false);

  const [deleteDialog, setDeleteDialog] = useState(null);

  const [createGroupDialog, setCreateGroupDialog] = useState(null);

  const [createGroupUnsavedOpen, setCreateGroupUnsavedOpen] = useState(false);

  const [bulkDeleteDialog, setBulkDeleteDialog] = useState(null);

  const [createCharacterModalOpen, setCreateCharacterModalOpen] = useState(false);

  const [createCharacterModalMode, setCreateCharacterModalMode] = useState('create');

  const [creatingCharacter, setCreatingCharacter] = useState(false);

  const [createCharacterStatus, setCreateCharacterStatus] = useState('');

  const commitLoadedActiveCard = useCallback((cardObj, { resetIntroState = false } = {}) => {
      setActiveCardFull(cardObj || null);
      cleanCardObjRef.current = cardObj || null;
      setCleanCardSnapshot(cardObj ? serializeCardEditableSnapshot(cardObj) : '');
      if (resetIntroState) {
        setActiveIntroIdx(0);
        setCardSaveStatus('');
      }
    }, []);

  const onPersonasLoadedRef = useRef(onPersonasLoaded);

  onPersonasLoadedRef.current = onPersonasLoaded;

  const onPersonasUpdatedRef = useRef(onPersonasUpdated);

  onPersonasUpdatedRef.current = onPersonasUpdated;

  const onRefreshOpenaiPresetsRef = useRef(onRefreshOpenaiPresets);

  onRefreshOpenaiPresetsRef.current = onRefreshOpenaiPresets;

  const onResetActiveCardChatSessionRef = useRef(onResetActiveCardChatSession);

  onResetActiveCardChatSessionRef.current = onResetActiveCardChatSession;

  return {
    cards,
    setCards,
    loadingCards,
    setLoadingCards,
    selectedCardId,
    setSelectedCardId,
    selectedCardIdRef,
    activeCardFull,
    setActiveCardFull,
    cleanCardSnapshot,
    setCleanCardSnapshot,
    cleanCardObjRef,
    busyPortrait,
    setBusyPortrait,
    busyLinksAction,
    setBusyLinksAction,
    worlds,
    setWorlds,
    activeIntroIdx,
    setActiveIntroIdx,
    editingIntroTarget,
    setEditingIntroTarget,
    cardSaveStatus,
    setCardSaveStatus,
    cardSaving,
    setCardSaving,
    tags,
    setTags,
    groups,
    setGroups,
    hiddenTagIds,
    setHiddenTagIds,
    galleryStatus,
    setGalleryStatus,
    exportingCharacters,
    setExportingCharacters,
    gallery,
    multiSelectActive,
    setMultiSelectActive,
    multiSelectedIds,
    setMultiSelectedIds,
    multiSelectSubpopover,
    setMultiSelectSubpopover,
    multiFolderInput,
    setMultiFolderInput,
    multiTagInput,
    setMultiTagInput,
    lastMultiClick,
    setLastMultiClick,
    renameDialog,
    setRenameDialog,
    renameDialogUnsavedOpen,
    setRenameDialogUnsavedOpen,
    deleteDialog,
    setDeleteDialog,
    createGroupDialog,
    setCreateGroupDialog,
    createGroupUnsavedOpen,
    setCreateGroupUnsavedOpen,
    bulkDeleteDialog,
    setBulkDeleteDialog,
    createCharacterModalOpen,
    setCreateCharacterModalOpen,
    createCharacterModalMode,
    setCreateCharacterModalMode,
    creatingCharacter,
    setCreatingCharacter,
    createCharacterStatus,
    setCreateCharacterStatus,
    commitLoadedActiveCard,
    onPersonasLoadedRef,
    onPersonasUpdatedRef,
    onRefreshOpenaiPresetsRef,
    onResetActiveCardChatSessionRef,
  };
}
