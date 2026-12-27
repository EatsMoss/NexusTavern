import { useCallback, useRef } from 'react';

/**
 * Keeps gallery command identities stable across scenario updates.
 * Dependencies and returned commands are explicit; no global workspace store.
 */
export function useCharacterStableCommands({ navigation, libraryView, bulkActions, menus, libraryActions }) {
  const { handleSelectCard, handleGalleryOpenCard } = navigation;
  const { handleGalleryTogglePin } = libraryView;
  const { handleToggleMultiSelectCard } = bulkActions;
  const { kebabItemsForCard } = menus;
  const { handleImportCharacterFiles } = libraryActions;

  const galleryHandlersRef = useRef({});

  galleryHandlersRef.current = {
      selectCard: handleSelectCard,
      openCard: handleGalleryOpenCard,
      togglePin: handleGalleryTogglePin,
      toggleMultiSelect: handleToggleMultiSelectCard,
      kebabForCard: kebabItemsForCard,
      importFiles: handleImportCharacterFiles,
    };

  const stableHandleSelectCard = useCallback(
      (id) => galleryHandlersRef.current.selectCard(id),
      [],
    );

  const stableHandleGalleryOpenCard = useCallback(
      (id) => galleryHandlersRef.current.openCard(id),
      [],
    );

  const stableHandleGalleryTogglePin = useCallback(
      (id, forcePin) => galleryHandlersRef.current.togglePin(id, forcePin),
      [],
    );

  const stableHandleToggleMultiSelectCard = useCallback(
      (id, ev) => galleryHandlersRef.current.toggleMultiSelect(id, ev),
      [],
    );

  const stableKebabItemsForCard = useCallback(
      (card) => galleryHandlersRef.current.kebabForCard(card),
      [],
    );

  const stableHandleDropImportGalleryFiles = useCallback(
      (files) => galleryHandlersRef.current.importFiles(files, { importEmbeddedTags: true }),
      [],
    );

  return {
    stableHandleSelectCard,
    stableHandleGalleryOpenCard,
    stableHandleGalleryTogglePin,
    stableHandleToggleMultiSelectCard,
    stableKebabItemsForCard,
    stableHandleDropImportGalleryFiles,
  };
}
