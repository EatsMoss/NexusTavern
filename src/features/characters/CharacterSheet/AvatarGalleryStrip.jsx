import React, { useRef, useState, useMemo } from 'react';
import { Badge, Button, Icon, SafeImage, Tooltip } from '@ui/index.js';

/**
 * AvatarGalleryStrip — Collapsible M3 character portrait strip, closed by default.
 * Shows the current main portrait even when no alternate portraits have been
 * uploaded yet, alongside a 1-click "+ Add" tile and drag-and-drop upload.
 */
export function AvatarGalleryStrip({
  gallery = [],
  activePortraitId = null,
  defaultPortraitUrl = null,
  fallbackInitials = 'CH',
  cardName = 'Portrait',
  busy = false,
  onSelectPortrait,
  onUploadPortraits,
  onDeletePortrait,
}) {
  const fileInputRef = useRef(null);
  const [collapsed, setCollapsed] = useState(true);
  const [dragOver, setDragOver] = useState(false);

  const items = useMemo(() => {
    if (Array.isArray(gallery) && gallery.length > 0) {
      return gallery;
    }
    return [
      {
        id: '__default_main__',
        url: defaultPortraitUrl,
        label: `${cardName} (Main Portrait)`,
        isOriginal: true,
        isVirtualMain: true,
      },
    ];
  }, [gallery, defaultPortraitUrl, cardName]);

  const canDeletePortraits = Array.isArray(gallery) && gallery.length > 1;
  const effectiveActiveId = activePortraitId || items[0]?.id || null;

  const handleFiles = (fileList) => {
    const files = Array.from(fileList || []).filter((f) => f.type.startsWith('image/'));
    if (files.length > 0) onUploadPortraits?.(files);
  };

  const onDragOver = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!dragOver) setDragOver(true);
  };

  const onDragLeave = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);
  };

  const onDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);
    handleFiles(e.dataTransfer?.files);
  };

  return (
    <section
      className={`bb-cs-gallery ${collapsed ? 'is-collapsed' : ''} ${dragOver ? 'is-drag-over' : ''}`.trim()}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          handleFiles(e.target.files);
          e.target.value = '';
        }}
      />

      <div className="bb-cs-gallery__head">
        <Tooltip content={collapsed ? 'Expand portrait gallery' : 'Collapse portrait gallery'}>
          <button
            type="button"
            className="bb-cs-gallery__toggle"
            aria-expanded={!collapsed}
            onClick={() => setCollapsed((v) => !v)}
          >
            <Icon name="images" size={14} className="bb-cs-gallery__head-icon" />
            <span className="bb-cs-gallery__head-title">Character Portraits</span>
            <Badge variant="neutral" size="sm" mono>
              {items.length}
            </Badge>
            <Icon
              name="chevronDown"
              size={15}
              className={`bb-cs-gallery__chevron ${!collapsed ? 'is-open' : ''}`.trim()}
            />
          </button>
        </Tooltip>

        {collapsed && (
          <Button
            variant="b2"
            size="sm"
            icon="plus"
            disabled={busy}
            title="Upload alternate portraits (click or drop images)"
            onClick={() => fileInputRef.current?.click()}
          >
            {busy ? 'Uploading...' : 'Add'}
          </Button>
        )}
      </div>

      {!collapsed && (
        <div className="bb-cs-gallery__strip">
          {items.map((item, idx) => {
            const isActive = item.id === effectiveActiveId;
            const titleText = item.isVirtualMain
              ? 'Current main character portrait — upload more portraits to switch in 1 click'
              : item.isOriginal
                ? 'Original card portrait — click to restore as main portrait'
                : `${item.label || `Portrait #${idx + 1}`} — click to set as main portrait`;

            return (
              <div key={item.id} className={`bb-cs-gallery__thumb ${isActive ? 'is-active' : ''}`}>
                <Tooltip content={titleText}>
                  <button
                    type="button"
                    className="bb-cs-gallery__thumb-btn"
                    disabled={busy}
                    onClick={() => {
                      if (!isActive && !item.isVirtualMain) onSelectPortrait?.(item);
                    }}
                  >
                    <SafeImage portrait
                      src={item.url}
                      alt={item.label || `Portrait ${idx + 1}`}
                      draggable={false}
                      fallback={
                        <span className="bb-cs-gallery__thumb-fallback">{fallbackInitials}</span>
                      }
                    />
                    {isActive && (
                      <span className="bb-cs-gallery__active-badge" aria-label="Active portrait">
                        <Icon name="check" size={10} />
                      </span>
                    )}
                  </button>
                </Tooltip>

                {!item.isVirtualMain && (
                  <Tooltip
                    content={
                      canDeletePortraits
                        ? 'Remove portrait from gallery'
                        : 'Cannot remove the only remaining portrait'
                    }
                  >
                    <button
                      type="button"
                      className={`bb-cs-gallery__del-btn ${!canDeletePortraits ? 'is-disabled' : ''}`.trim()}
                      disabled={busy || !canDeletePortraits}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!canDeletePortraits) return;
                        onDeletePortrait?.(item);
                      }}
                    >
                      <Icon name="close" size={11} />
                    </button>
                  </Tooltip>
                )}
              </div>
            );
          })}

          <Tooltip content="Upload alternate portrait (or drop image files here)">
            <button
              type="button"
              className="bb-cs-gallery__add-tile"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
            >
              <Icon name="plus" size={15} />
              <span>Add</span>
            </button>
          </Tooltip>
        </div>
      )}
    </section>
  );
}
