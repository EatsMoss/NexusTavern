import React from 'react';
import { Button, Icon, Input, OverlayScrollArea, Tooltip } from '@ui/index.js';

/**
 * Renders the M3 sub-popover body (`folder` | `tags` | `export`) inside `CharacterTome`'s
 * `MultiSelectBar` when multi-select mode is active.
 */
export function MultiSelectPopoverContent({
  subpopover,
  selectedCount,
  userFolders,
  folderInput,
  onChangeFolderInput,
  onMoveToFolder,
  tagInput,
  onChangeTagInput,
  tags,
  selectedCharacterCards,
  onCreateAndAssignTag,
  onToggleTagOnSelected,
  onBulkExport,
  onClose,
}) {
  if (!subpopover || selectedCount === 0) {
    return null;
  }

  if (subpopover === 'folder') {
    return (
      <>
        <div className="bb-m3-ms-pop__header">
          <span className="bb-m3-ms-pop__title">
            <Icon name="folderPlus" size={14} />
            <span>Move to folder · {selectedCount} selected</span>
          </span>
          <Button
            variant="b2"
            size="sm"
            icon="close"
            title="Close"
            aria-label="Close"
            onClick={onClose}
          />
        </div>

        <div className="bb-m3-ms-pop__input-row">
          <Input
            size="sm"
            value={folderInput}
            placeholder="New folder name..."
            maxLength={40}
            onChange={(e) => onChangeFolderInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && folderInput.trim()) {
                e.preventDefault();
                onMoveToFolder(null, folderInput);
              }
            }}
          />
          <Button
            variant="b1"
            emphasis={folderInput.trim() ? 'filled' : 'tonal'}
            size="sm"
            icon="plus"
            disabled={!folderInput.trim()}
            title={
              selectedCount < 2
                ? 'Select at least 2 cards to form a new folder (1 card will be pinned)'
                : 'Create new folder in Pinned with selected cards'
            }
            onClick={() => onMoveToFolder(null, folderInput)}
          >
            Create
          </Button>
        </div>

        {userFolders.length > 0 ? (
          <OverlayScrollArea viewportClassName="bb-m3-ms-pop__chips" variant="compact">
            {userFolders.map((folder) => (
              <Tooltip key={folder.id} content={`Move selected cards into "${folder.name}"`}>
                <button
                  type="button"
                  className="bb-m3-ms-pop__chip"
                  onClick={() => onMoveToFolder(folder.id)}
                >
                  <Icon name="folder" size={12} />
                  <span>{folder.name}</span>
                  <span className="bb-m3-ms-pop__chip-meta">
                    {(folder.items || []).length}
                  </span>
                </button>
              </Tooltip>
            ))}
          </OverlayScrollArea>
        ) : (
          <div className="bb-m3-ms-pop__empty">
            No existing folders in Pinned yet — enter a name above to create one.
          </div>
        )}
      </>
    );
  }

  if (subpopover === 'tags') {
    const charCount = selectedCharacterCards.length;
    const q = tagInput.trim().toLowerCase();
    const filteredTags = q
      ? tags.filter((t) => String(t.name || '').toLowerCase().includes(q))
      : tags;

    return (
      <>
        <div className="bb-m3-ms-pop__header">
          <span className="bb-m3-ms-pop__title">
            <Icon name="tags" size={14} />
            <span>Manage tags · {charCount} selected</span>
          </span>
          <Button
            variant="b2"
            size="sm"
            icon="close"
            title="Close"
            aria-label="Close"
            onClick={onClose}
          />
        </div>

        {charCount === 0 ? (
          <div className="bb-m3-ms-pop__empty">
            Select at least one character card to manage tags.
          </div>
        ) : (
          <>
            <div className="bb-m3-ms-pop__input-row">
              <Input
                size="sm"
                value={tagInput}
                placeholder="Filter or create new tag..."
                maxLength={40}
                onChange={(e) => onChangeTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && tagInput.trim()) {
                    e.preventDefault();
                    onCreateAndAssignTag(tagInput);
                  }
                }}
              />
              <Button
                variant="b1"
                emphasis={tagInput.trim() ? 'filled' : 'tonal'}
                size="sm"
                icon="plus"
                disabled={!tagInput.trim()}
                onClick={() => onCreateAndAssignTag(tagInput)}
              >
                Add
              </Button>
            </div>

            {filteredTags.length > 0 ? (
              <OverlayScrollArea viewportClassName="bb-m3-ms-pop__chips" variant="compact">
                {filteredTags.map((tag) => {
                  const tid = String(tag.id);
                  const assignedCount = selectedCharacterCards.filter((c) =>
                    (c.tagIds || c.tags || []).map(String).includes(tid),
                  ).length;
                  const state =
                    assignedCount === 0
                      ? 'none'
                      : assignedCount === charCount
                        ? 'all'
                        : 'partial';
                  return (
                    <Tooltip
                      key={tid}
                      content={
                        state === 'all'
                          ? `Assigned to all ${charCount} selected — click to remove from all`
                          : state === 'partial'
                            ? `Assigned to ${assignedCount} of ${charCount} selected — click to add to all`
                            : `Click to add "${tag.name}" to all ${charCount} selected`
                      }
                    >
                      <button
                        type="button"
                        className={[
                          'bb-m3-ms-pop__chip',
                          state === 'all' ? 'is-all' : '',
                          state === 'partial' ? 'is-partial' : '',
                        ]
                          .filter(Boolean)
                          .join(' ')}
                        onClick={() => onToggleTagOnSelected(tid)}
                      >
                        {state === 'all' ? (
                          <Icon name="check" size={12} />
                        ) : (
                          <Icon name="tags" size={11} />
                        )}
                        <span>{tag.name}</span>
                        {state === 'partial' && (
                          <span className="bb-m3-ms-pop__chip-meta">
                            {assignedCount}/{charCount}
                          </span>
                        )}
                      </button>
                    </Tooltip>
                  );
                })}
              </OverlayScrollArea>
            ) : (
              <div className="bb-m3-ms-pop__empty">
                No matching tags — press Add to create &ldquo;{tagInput.trim()}&rdquo;.
              </div>
            )}
          </>
        )}
      </>
    );
  }

  if (subpopover === 'export') {
    const charCount = selectedCharacterCards.length;
    return (
      <>
        <div className="bb-m3-ms-pop__header">
          <span className="bb-m3-ms-pop__title">
            <Icon name="fileExport" size={14} />
            <span>Export ZIP archive · {charCount} selected</span>
          </span>
          <Button
            variant="b2"
            size="sm"
            icon="close"
            title="Close"
            aria-label="Close"
            onClick={onClose}
          />
        </div>

        <div className="bb-m3-ms-pop__grid-2">
          <Tooltip content="Download selected characters packed as a PNG .zip archive">
            <button
              type="button"
              className="bb-m3-ms-pop__tile-btn"
              disabled={charCount === 0}
              onClick={() => onBulkExport('png')}
            >
              <Icon name="fileExport" size={15} />
              <span>PNG Archive (.zip)</span>
            </button>
          </Tooltip>
          <Tooltip content="Download selected characters packed as a JSON .zip archive">
            <button
              type="button"
              className="bb-m3-ms-pop__tile-btn"
              disabled={charCount === 0}
              onClick={() => onBulkExport('json')}
            >
              <Icon name="fileExport" size={15} />
              <span>JSON Archive (.zip)</span>
            </button>
          </Tooltip>
        </div>
      </>
    );
  }

  return null;
}
