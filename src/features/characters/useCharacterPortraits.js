import { useCallback } from 'react';
import { fetchCharacterCard, replaceCharacterCardAvatar, updateCharacterMeta, uploadCharacterGalleryPortrait, removeCharacterGalleryPortrait, applyCharacterGalleryPortrait } from '@core/cards/cardsApi.js';
import { useImageCropQueue } from '@ui/index.js';

/**
 * Crops, replaces, and manages gallery and intro portraits.
 * Dependencies and returned commands are explicit; no global workspace store.
 */
export function useCharacterPortraits({ sessionState, library }) {
  const { activeCardFull, busyPortrait, setBusyPortrait, commitLoadedActiveCard, setCardSaveStatus, setActiveCardFull, cleanCardObjRef } = sessionState;
  const { loadCardsAndPersonas } = library;

  const {
      requestCropFile: requestCharacterCropFile,
      requestCropFiles: requestCharacterCropFiles,
      cropModalProps: portraitCropModalProps,
    } = useImageCropQueue({ defaultTitle: 'Crop Portrait' });

  const handlePickMainPortraitFile = useCallback(
      async (file) => {
        if (!activeCardFull?.avatar || !file || busyPortrait) return;
        const cropped = await requestCharacterCropFile(file, {
          title: 'Crop Character Portrait',
        });
        if (!cropped?.dataUrl) return;
        setBusyPortrait(true);
        try {
          const label = file.name.replace(/\.[^.]+$/, '') || 'Portrait';
          const updated = await replaceCharacterCardAvatar(activeCardFull.avatar, cropped.dataUrl);
          if (updated) {
            commitLoadedActiveCard(updated);
            setCardSaveStatus(`Main portrait updated (${label})`);
            await loadCardsAndPersonas();
            setTimeout(() => setCardSaveStatus(''), 2500);
          }
        } catch (err) {
          setCardSaveStatus(`Portrait error: ${err.message}`);
        } finally {
          setBusyPortrait(false);
        }
      },
      [activeCardFull?.avatar, busyPortrait, requestCharacterCropFile, setBusyPortrait, commitLoadedActiveCard, setCardSaveStatus, loadCardsAndPersonas],
    );

  const handleUploadGalleryPortraits = useCallback(
      async (files) => {
        if (!activeCardFull?.avatar || !files?.length || busyPortrait) return;
        const croppedItems = await requestCharacterCropFiles(files, {
          title: files.length > 1 ? 'Crop Alternate Portraits' : 'Crop Alternate Portrait',
        });
        if (!croppedItems.length) return;
        setBusyPortrait(true);
        try {
          let latestMeta = null;
          for (const item of croppedItems) {
            const srcName = item.file?.name || 'Portrait.png';
            const label = srcName.replace(/\.[^.]+$/, '') || 'Portrait';
            const res = await uploadCharacterGalleryPortrait(activeCardFull.avatar, {
              imageBase64: item.dataUrl,
              fileName: `${label}.png`,
              label,
            });
            if (res?.characterMeta) latestMeta = res.characterMeta;
          }
          if (latestMeta) {
            setActiveCardFull((prev) => (prev ? { ...prev, characterMeta: latestMeta } : prev));
            if (cleanCardObjRef.current?.avatar === activeCardFull.avatar) {
              cleanCardObjRef.current = { ...cleanCardObjRef.current, characterMeta: latestMeta };
            }
            setCardSaveStatus(`Added ${croppedItems.length} portrait(s) to gallery`);
            setTimeout(() => setCardSaveStatus(''), 2500);
          }
        } catch (err) {
          setCardSaveStatus(`Upload error: ${err.message}`);
        } finally {
          setBusyPortrait(false);
        }
      },
      [activeCardFull?.avatar, busyPortrait, cleanCardObjRef, requestCharacterCropFiles, setActiveCardFull, setBusyPortrait, setCardSaveStatus],
    );

  const handleSelectGalleryPortrait = useCallback(
      async (item) => {
        if (!activeCardFull?.avatar || !item?.id || busyPortrait) return;
        setBusyPortrait(true);
        try {
          const updated = await applyCharacterGalleryPortrait(activeCardFull.avatar, item.id);
          if (updated) {
            commitLoadedActiveCard(updated);
            await loadCardsAndPersonas();
            setCardSaveStatus(`Switched portrait to "${item.label || 'Selected'}"`);
            setTimeout(() => setCardSaveStatus(''), 2200);
          }
        } catch (err) {
          setCardSaveStatus(`Switch failed: ${err.message}`);
        } finally {
          setBusyPortrait(false);
        }
      },
      [activeCardFull?.avatar, busyPortrait, commitLoadedActiveCard, loadCardsAndPersonas, setBusyPortrait, setCardSaveStatus],
    );

  const handleDeleteGalleryPortrait = useCallback(
      async (item) => {
        if (!activeCardFull?.avatar || !item?.id || busyPortrait) return;
        const galleryLen = activeCardFull?.characterMeta?.avatarGallery?.length || 0;
        if (galleryLen <= 1) {
          setCardSaveStatus('Cannot remove the only remaining portrait');
          setTimeout(() => setCardSaveStatus(''), 2400);
          return;
        }
        setBusyPortrait(true);
        try {
          const res = await removeCharacterGalleryPortrait(activeCardFull.avatar, item.id);
          if (res?.card) {
            commitLoadedActiveCard(res.card);
            await loadCardsAndPersonas();
          } else if (res?.characterMeta) {
            setActiveCardFull((prev) =>
              prev ? { ...prev, characterMeta: res.characterMeta } : prev,
            );
            if (cleanCardObjRef.current?.avatar === activeCardFull.avatar) {
              cleanCardObjRef.current = {
                ...cleanCardObjRef.current,
                characterMeta: res.characterMeta,
              };
            }
          }
        } catch (err) {
          setCardSaveStatus(`Remove failed: ${err.message}`);
        } finally {
          setBusyPortrait(false);
        }
      },
      [activeCardFull?.avatar, activeCardFull?.characterMeta?.avatarGallery?.length, busyPortrait, cleanCardObjRef, commitLoadedActiveCard, loadCardsAndPersonas, setActiveCardFull, setBusyPortrait, setCardSaveStatus],
    );

  const handleRefreshChatPortraits = useCallback(async () => {
      if (!activeCardFull?.avatar) return;
      try {
        const fresh = await fetchCharacterCard(activeCardFull.avatar);
        if (fresh) {
          const stamp = Date.now();
          const bust = (u) => (u ? `${u.split('?')[0]}?v=${stamp}` : u);
          const refreshed = {
            ...fresh,
            thumbnailUrl: bust(fresh.thumbnailUrl),
            avatarUrl: bust(fresh.avatarUrl),
          };
          commitLoadedActiveCard(refreshed);
        }
        await loadCardsAndPersonas();
        setCardSaveStatus('Refreshed chat portraits');
        setTimeout(() => setCardSaveStatus(''), 2000);
      } catch {
        // ignore
      }
    }, [activeCardFull?.avatar, commitLoadedActiveCard, loadCardsAndPersonas, setCardSaveStatus]);

  const handleUploadIntroPortrait = useCallback(
      async (kind, introIdx, file, { applyImmediately = true } = {}) => {
        if (!activeCardFull?.avatar || !file || busyPortrait) return null;
        const cropped = await requestCharacterCropFile(file, {
          title: `Crop Intro #${introIdx + 1} Portrait`,
        });
        if (!cropped?.dataUrl) return null;
        setBusyPortrait(true);
        try {
          const label = file.name.replace(/\.[^.]+$/, '') || `Intro #${introIdx + 1}`;
          const res = await uploadCharacterGalleryPortrait(activeCardFull.avatar, {
            imageBase64: cropped.dataUrl,
            fileName: `${label}.png`,
            label,
          });
          const entry = res?.entry || null;
          let finalMeta = res?.characterMeta || null;

          if (applyImmediately && entry?.rawUrl && finalMeta) {
            const metaKey = kind === 'group' ? 'groupIntrosMeta' : 'introsMeta';
            const totalLen =
              kind === 'group'
                ? Math.max(introIdx + 1, (activeCardFull.group_only_greetings || []).length)
                : Math.max(introIdx + 1, 1 + (activeCardFull.alternate_greetings || []).length);
            const curList = Array.isArray(finalMeta[metaKey]) ? finalMeta[metaKey] : [];
            const nextPayload = Array.from({ length: totalLen }, (_, i) => ({
              title: String(curList[i]?.title || ''),
              portraitUrl:
                i === introIdx
                  ? entry.rawUrl
                  : curList[i]?.rawPortraitUrl || curList[i]?.portraitUrl || null,
            }));
            const updatedMeta = await updateCharacterMeta(activeCardFull.avatar, {
              [metaKey]: nextPayload,
            });
            if (updatedMeta) finalMeta = updatedMeta;
          }

          if (finalMeta) {
            setActiveCardFull((prev) => (prev ? { ...prev, characterMeta: finalMeta } : prev));
            if (cleanCardObjRef.current?.avatar === activeCardFull.avatar) {
              cleanCardObjRef.current = { ...cleanCardObjRef.current, characterMeta: finalMeta };
            }
            setCardSaveStatus(`Assigned portrait to Intro #${introIdx + 1}`);
            setTimeout(() => setCardSaveStatus(''), 2200);
          }
          return entry;
        } catch (err) {
          setCardSaveStatus(`Intro portrait error: ${err.message}`);
          return null;
        } finally {
          setBusyPortrait(false);
        }
      },
      [activeCardFull?.avatar, activeCardFull?.group_only_greetings, activeCardFull?.alternate_greetings, busyPortrait, requestCharacterCropFile, setBusyPortrait, setActiveCardFull, cleanCardObjRef, setCardSaveStatus],
    );

  return {
    portraitCropModalProps,
    handlePickMainPortraitFile,
    handleUploadGalleryPortraits,
    handleSelectGalleryPortrait,
    handleDeleteGalleryPortrait,
    handleRefreshChatPortraits,
    handleUploadIntroPortrait,
  };
}
