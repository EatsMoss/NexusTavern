import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  Icon,
  Button,
  OverlayScrollArea,
  KebabMenu,
  Tooltip,
  Checkbox,
  MultiSelectBar,
} from '@ui/index.js';
import './AssistantChatsPanel.css';

const FOLDERS_STORAGE_KEY = 'nexustavern_assistant_folders_v1';

function loadFolderState() {
  try {
    const raw = localStorage.getItem(FOLDERS_STORAGE_KEY);
    if (!raw) return { folders: [], assignments: {} };
    const parsed = JSON.parse(raw);
    const folders = Array.isArray(parsed?.folders)
      ? parsed.folders
          .filter((f) => f && typeof f.id === 'string' && typeof f.name === 'string')
          .map((f) => ({
            id: f.id,
            name: f.name.trim() || 'Folder',
            collapsed: Boolean(f.collapsed),
          }))
      : [];
    const assignments =
      parsed?.assignments && typeof parsed.assignments === 'object' && !Array.isArray(parsed.assignments)
        ? parsed.assignments
        : {};
    return { folders, assignments };
  } catch {
    return { folders: [], assignments: {} };
  }
}

function saveFolderState(state) {
  try {
    localStorage.setItem(FOLDERS_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

function resolveAssistantChatTitle(chat) {
  const explicit = String(chat?.title || chat?.chatTitle || chat?.timelineTitle || '').trim();
  if (explicit) return explicit;
  const snippet = String(chat?.lastMessage || chat?.firstUserMessage || '').trim();
  if (snippet) return snippet.slice(0, 48);
  return 'New conversation';
}

function parseChatCreatedMs(chat) {
  const fileName = String(chat?.fileName || chat?.file || '');
  const m = fileName.match(/(\d{4})-(\d{1,2})-(\d{1,2})@(\d{1,2})h(\d{1,2})m(\d{1,2})s/);
  if (m) {
    const dt = new Date(
      Number(m[1]),
      Number(m[2]) - 1,
      Number(m[3]),
      Number(m[4]),
      Number(m[5]),
      Number(m[6]),
    );
    if (Number.isFinite(dt.getTime())) return dt.getTime();
  }
  const fallback = Number(chat?.sortTimestampMs || chat?.lastModifiedMs || 0);
  return Number.isFinite(fallback) && fallback > 0 ? fallback : 0;
}

function formatRelativeCreatedDate(tsMs) {
  if (!tsMs) return '';
  const now = new Date();
  const diffMs = Math.max(0, now.getTime() - tsMs);
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) {
    const target = new Date(tsMs);
    if (target.toDateString() === now.toDateString()) {
      return `${diffHours}h ago`;
    }
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const target = new Date(tsMs);
  if (target.toDateString() === yesterday.toDateString()) {
    return 'Yesterday';
  }
  const sameYear = target.getFullYear() === now.getFullYear();
  return target.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

const FILTER_MODES = [
  { id: 'newest', label: 'Newest' },
  { id: 'oldest', label: 'Oldest' },
  { id: 'today', label: 'Today' },
  { id: 'week', label: '7 days' },
  { id: 'title', label: 'A–Z' },
];

export function AssistantChatsPanel({
  chats = [],
  activeChatFile = '',
  loadingList = false,
  loadingChat = false,
  onCreateNewChat,
  onSelectChatFile,
  onRenameChatFile,
  onDeleteChatFile,
  onDeleteChatFilesBatch,
  onEditAssistantPreset,
}) {
  const [query, setQuery] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const [filterMode, setFilterMode] = useState('newest');
  const [multiSelect, setMultiSelect] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState(() => new Set());
  const [movePopoverOpen, setMovePopoverOpen] = useState(false);
  const [folderState, setFolderState] = useState(() => loadFolderState());

  useEffect(() => {
    saveFolderState(folderState);
  }, [folderState]);

  const { folders, assignments } = folderState;

  const filteredChats = useMemo(() => {
    const list = (Array.isArray(chats) ? chats : []).map((chat) => ({
      chat,
      fileName: String(chat?.fileName || chat?.file || ''),
      title: resolveAssistantChatTitle(chat),
      createdMs: parseChatCreatedMs(chat),
    }));

    const q = query.trim().toLowerCase();
    const nowMs = Date.now();
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const narrowed = list.filter((item) => {
      if (q && !item.title.toLowerCase().includes(q)) return false;
      if (filterMode === 'today') return item.createdMs >= startOfToday.getTime();
      if (filterMode === 'week') return item.createdMs >= nowMs - 7 * 86_400_000;
      return true;
    });

    if (filterMode === 'oldest') {
      narrowed.sort((a, b) => a.createdMs - b.createdMs);
    } else if (filterMode === 'title') {
      narrowed.sort((a, b) => a.title.localeCompare(b.title));
    } else {
      narrowed.sort((a, b) => b.createdMs - a.createdMs);
    }
    return narrowed;
  }, [chats, query, filterMode]);

  const validFolderIds = useMemo(() => new Set(folders.map((f) => f.id)), [folders]);

  const groupedChats = useMemo(() => {
    const byFolder = new Map();
    for (const f of folders) byFolder.set(f.id, []);
    const rootItems = [];
    for (const item of filteredChats) {
      const fid = assignments[item.fileName];
      if (fid && validFolderIds.has(fid)) {
        byFolder.get(fid).push(item);
      } else {
        rootItems.push(item);
      }
    }
    return { byFolder, rootItems };
  }, [filteredChats, folders, assignments, validFolderIds]);

  const handleCreateFolder = useCallback(() => {
    const name = window.prompt('New folder name', 'New Folder');
    if (name === null) return;
    const clean = name.trim();
    if (!clean) return;
    const id = `af_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setFolderState((prev) => ({
      ...prev,
      folders: [...prev.folders, { id, name: clean, collapsed: false }],
    }));
  }, []);

  const handleRenameFolder = useCallback((folder) => {
    const next = window.prompt('Rename folder', folder.name);
    if (next === null) return;
    const clean = next.trim();
    if (!clean) return;
    setFolderState((prev) => ({
      ...prev,
      folders: prev.folders.map((f) => (f.id === folder.id ? { ...f, name: clean } : f)),
    }));
  }, []);

  const handleDeleteFolder = useCallback((folderId) => {
    setFolderState((prev) => {
      const nextAssignments = { ...prev.assignments };
      for (const [file, fid] of Object.entries(nextAssignments)) {
        if (fid === folderId) delete nextAssignments[file];
      }
      return {
        folders: prev.folders.filter((f) => f.id !== folderId),
        assignments: nextAssignments,
      };
    });
  }, []);

  const handleToggleFolderCollapse = useCallback((folderId) => {
    setFolderState((prev) => ({
      ...prev,
      folders: prev.folders.map((f) =>
        f.id === folderId ? { ...f, collapsed: !f.collapsed } : f,
      ),
    }));
  }, []);

  const assignChatsToFolder = useCallback((fileNames, folderId) => {
    setFolderState((prev) => {
      const nextAssignments = { ...prev.assignments };
      for (const file of fileNames) {
        if (folderId) nextAssignments[file] = folderId;
        else delete nextAssignments[file];
      }
      return { ...prev, assignments: nextAssignments };
    });
  }, []);

  const toggleSelectFile = (fileName) => {
    setSelectedFiles((prev) => {
      const next = new Set(prev);
      if (next.has(fileName)) next.delete(fileName);
      else next.add(fileName);
      return next;
    });
  };

  const handleExitMultiSelect = useCallback(() => {
    setMultiSelect(false);
    setMovePopoverOpen(false);
    setSelectedFiles(new Set());
  }, []);

  const handleSelectAll = useCallback(() => {
    if (selectedFiles.size === filteredChats.length) {
      setSelectedFiles(new Set());
    } else {
      setSelectedFiles(new Set(filteredChats.map((item) => item.fileName)));
    }
  }, [selectedFiles.size, filteredChats]);

  const handleBatchDelete = useCallback(async () => {
    const files = Array.from(selectedFiles);
    if (files.length === 0) return;
    await onDeleteChatFilesBatch?.(files);
    handleExitMultiSelect();
  }, [selectedFiles, onDeleteChatFilesBatch, handleExitMultiSelect]);

  const multiSelectActions = useMemo(
    () => [
      ...(folders.length > 0
        ? [
            {
              id: 'move',
              label: 'Move to folder',
              icon: 'folder',
              disabled: selectedFiles.size === 0,
              onClick: () => setMovePopoverOpen((v) => !v),
            },
          ]
        : []),
      {
        id: 'delete',
        label: 'Delete',
        icon: 'trash',
        danger: true,
        disabled: selectedFiles.size === 0,
        onClick: handleBatchDelete,
      },
    ],
    [folders.length, selectedFiles.size, handleBatchDelete],
  );

  const movePopoverNode =
    movePopoverOpen && folders.length > 0 ? (
      <div className="bb-assistant-chats__move-popover">
        <button
          type="button"
          className="bb-assistant-chats__move-option"
          onClick={() => {
            assignChatsToFolder(Array.from(selectedFiles), '');
            setMovePopoverOpen(false);
          }}
        >
          <Icon name="close" size={14} />
          <span>No folder (root)</span>
        </button>
        {folders.map((folder) => (
          <button
            key={folder.id}
            type="button"
            className="bb-assistant-chats__move-option"
            onClick={() => {
              assignChatsToFolder(Array.from(selectedFiles), folder.id);
              setMovePopoverOpen(false);
            }}
          >
            <Icon name="folder" size={14} />
            <span>{folder.name}</span>
          </button>
        ))}
      </div>
    ) : null;

  const renderChatItem = ({ fileName, title, createdMs }) => {
    const isActive = Boolean(activeChatFile && fileName === activeChatFile);
    const isSelected = selectedFiles.has(fileName);
    const relativeDate = formatRelativeCreatedDate(createdMs);
    const currentFolderId = assignments[fileName] || '';

    const menuItems = [
      {
        id: 'rename',
        label: 'Rename',
        icon: 'edit',
        onClick: () => onRenameChatFile?.(fileName),
      },
      ...folders.map((folder) => ({
        id: `move_${folder.id}`,
        label: currentFolderId === folder.id ? `In "${folder.name}"` : `Move to "${folder.name}"`,
        icon: 'folder',
        disabled: currentFolderId === folder.id,
        onClick: () => assignChatsToFolder([fileName], folder.id),
      })),
      ...(currentFolderId
        ? [
            {
              id: 'remove_folder',
              label: 'Remove from folder',
              icon: 'close',
              onClick: () => assignChatsToFolder([fileName], ''),
            },
          ]
        : []),
      {
        id: 'delete',
        label: 'Delete',
        icon: 'trash',
        danger: true,
        onClick: () => onDeleteChatFile?.(fileName),
      },
    ];

    return (
      <div
        key={fileName}
        className={`bb-assistant-chats__item${isActive && !multiSelect ? ' is-active' : ''}${isSelected ? ' is-selected' : ''}`}
        role="button"
        tabIndex={0}
        aria-current={isActive && !multiSelect ? 'true' : undefined}
        onClick={() => {
          if (multiSelect) toggleSelectFile(fileName);
          else onSelectChatFile?.(fileName);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            if (multiSelect) toggleSelectFile(fileName);
            else onSelectChatFile?.(fileName);
          }
        }}
      >
        {multiSelect && (
          <span
            className="bb-assistant-chats__checkbox"
            onClick={(e) => e.stopPropagation()}
          >
            <Checkbox
              checked={isSelected}
              onChange={() => toggleSelectFile(fileName)}
              aria-label={`Select ${title}`}
            />
          </span>
        )}

        <div className="bb-assistant-chats__item-body">
          <div className="bb-assistant-chats__item-title">{title}</div>
          {relativeDate && (
            <div className="bb-assistant-chats__item-date">{relativeDate}</div>
          )}
        </div>

        {!multiSelect && (
          <div
            className="bb-assistant-chats__item-actions"
            onClick={(e) => e.stopPropagation()}
          >
            <KebabMenu
              size="sm"
              ariaLabel={`Actions for ${title}`}
              items={menuItems}
            />
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="bb-assistant-chats">
      <div className="bb-assistant-chats__top">
        <div className="bb-assistant-chats__search">
          <Icon name="search" size={15} className="bb-assistant-chats__search-icon" />
          <input
            type="search"
            className="bb-assistant-chats__search-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search chats..."
            aria-label="Search assistant chats"
          />
          {query && (
            <button
              type="button"
              className="bb-assistant-chats__search-clear"
              aria-label="Clear search"
              onClick={() => setQuery('')}
            >
              <Icon name="close" size={13} />
            </button>
          )}
        </div>

        <div className="bb-assistant-chats__section-row">
          <span className="bb-assistant-chats__heading">Chats</span>
          <div className="bb-assistant-chats__section-tools">
            <Tooltip content="Filter & sort">
              <button
                type="button"
                className={`bb-assistant-chats__icon-btn${filterOpen || filterMode !== 'newest' ? ' is-active' : ''}`}
                aria-label="Filter chats"
                aria-pressed={filterOpen}
                onClick={() => setFilterOpen((v) => !v)}
              >
                <Icon name="filter" size={15} />
              </button>
            </Tooltip>
            <Tooltip content={multiSelect ? 'Exit multi-select' : 'Select multiple'}>
              <button
                type="button"
                className={`bb-assistant-chats__icon-btn${multiSelect ? ' is-active' : ''}`}
                aria-label="Toggle multi-select"
                aria-pressed={multiSelect}
                onClick={() => (multiSelect ? handleExitMultiSelect() : setMultiSelect(true))}
              >
                <Icon name="selectAll" size={15} />
              </button>
            </Tooltip>
          </div>
        </div>

        {filterOpen && (
          <div className="bb-assistant-chats__filters" role="group" aria-label="Chat sort and filter">
            {FILTER_MODES.map((mode) => (
              <button
                key={mode.id}
                type="button"
                className={`bb-assistant-chats__filter-chip${filterMode === mode.id ? ' is-active' : ''}`}
                onClick={() => setFilterMode(mode.id)}
              >
                {mode.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <OverlayScrollArea className="bb-assistant-chats__scroll" viewportClassName="bb-assistant-chats__list">
        {folders.map((folder) => {
          const items = groupedChats.byFolder.get(folder.id) || [];
          const hasQueryOrFilter = Boolean(query.trim()) || filterMode !== 'newest';
          if (hasQueryOrFilter && items.length === 0) return null;

          return (
            <div
              key={folder.id}
              className={`bb-assistant-folder${folder.collapsed ? ' is-collapsed' : ''}`}
            >
              <div
                className="bb-assistant-folder__header"
                role="button"
                tabIndex={0}
                aria-expanded={!folder.collapsed}
                onClick={() => handleToggleFolderCollapse(folder.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleToggleFolderCollapse(folder.id);
                  }
                }}
              >
                <span className="bb-assistant-folder__collapse-btn" aria-hidden="true">
                  <Icon
                    name="chevronDown"
                    size={14}
                    className={`bb-assistant-folder__chevron${folder.collapsed ? ' is-collapsed' : ''}`}
                  />
                </span>
                <span className="bb-assistant-folder__chip">{folder.name}</span>
                <span className="bb-assistant-folder__count">{items.length}</span>
                <div
                  className="bb-assistant-folder__actions"
                  onClick={(e) => e.stopPropagation()}
                >
                  <KebabMenu
                    size="sm"
                    ariaLabel={`Folder actions for ${folder.name}`}
                    items={[
                      {
                        id: 'rename',
                        label: 'Rename folder',
                        icon: 'edit',
                        onClick: () => handleRenameFolder(folder),
                      },
                      {
                        id: 'delete',
                        label: 'Delete folder',
                        icon: 'trash',
                        danger: true,
                        onClick: () => handleDeleteFolder(folder.id),
                      },
                    ]}
                  />
                </div>
              </div>

              {!folder.collapsed && (
                <div className="bb-assistant-folder__body">
                  {items.length === 0 ? (
                    <div className="bb-assistant-folder__empty">Empty folder</div>
                  ) : (
                    items.map(renderChatItem)
                  )}
                </div>
              )}
            </div>
          );
        })}

        {loadingList && filteredChats.length === 0 ? (
          <div className="bb-assistant-chats__empty">Loading chats...</div>
        ) : filteredChats.length === 0 && folders.length === 0 ? (
          <div className="bb-assistant-chats__empty">
            {query.trim() || filterMode !== 'newest'
              ? 'No matching conversations.'
              : 'No assistant chats yet.'}
          </div>
        ) : (
          groupedChats.rootItems.map(renderChatItem)
        )}
      </OverlayScrollArea>

      <MultiSelectBar
        open={multiSelect}
        count={selectedFiles.size}
        totalSelectable={filteredChats.length}
        allSelected={filteredChats.length > 0 && selectedFiles.size === filteredChats.length}
        onSelectAll={handleSelectAll}
        onClear={() => setSelectedFiles(new Set())}
        onClose={handleExitMultiSelect}
        actions={multiSelectActions}
        activeActionId={movePopoverOpen ? 'move' : null}
        popover={movePopoverNode}
      />

      {!multiSelect && (
        <div className="bb-assistant-chats__footer">
          <button
            type="button"
            className="bb-assistant-chats__preset-btn"
            onClick={() => onEditAssistantPreset?.()}
          >
            <Icon name="sliders" size={15} />
            <span>Edit Assistant Preset</span>
          </button>

          <div className="bb-assistant-chats__footer-actions">
            <Button
              type="button"
              variant="b1"
              size="md"
              icon="folderPlus"
              title="Create folder"
              aria-label="Create folder"
              className="bb-assistant-chats__footer-btn"
              onClick={handleCreateFolder}
            />
            <Button
              type="button"
              variant="b1"
              size="md"
              icon="plusSquare"
              title="New assistant chat"
              aria-label="New assistant chat"
              className="bb-assistant-chats__footer-btn bb-assistant-chats__footer-btn--accent-circle"
              disabled={loadingChat}
              onClick={() => onCreateNewChat?.()}
            />
          </div>
        </div>
      )}
    </div>
  );
}
