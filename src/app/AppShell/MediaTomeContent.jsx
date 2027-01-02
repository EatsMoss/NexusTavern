import React, { lazy, Suspense } from 'react';
import { ProgressIndicator } from '@ui/index.js';

const LazyMediaGalleryStudio = lazy(() =>
  import('@features/media/MediaGalleryStudio.jsx').then((m) => ({
    default: m.MediaGalleryStudio,
  })),
);

export function MediaTomeContent({
  scenarioFolder = '',
  onAttachFiles,
  onNotifyToast,
}) {
  return (
    <Suspense
      fallback={
        <ProgressIndicator
          variant="linear"
          size="sm"
          overlay="top"
          ariaLabel="Loading media gallery"
        />
      }
    >
      <LazyMediaGalleryStudio
        active
        scenarioFolder={scenarioFolder}
        onAttachFiles={onAttachFiles}
        onNotifyToast={onNotifyToast}
      />
    </Suspense>
  );
}
