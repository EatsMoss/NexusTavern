import React, { useState, useMemo, useRef, useCallback, useEffect } from 'react';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { Badge } from '../../atoms/Badge/Badge.jsx';
import { Button } from '../../atoms/Button/Button.jsx';
import { Tooltip } from '../../atoms/Tooltip/Tooltip.jsx';
import { Input, SearchInput } from '../../atoms/Input/Input.jsx';
import { Switch } from '../../atoms/Switch/Switch.jsx';
import { Checkbox } from '../../atoms/Checkbox/Checkbox.jsx';
import { EmptyState } from '../../molecules/EmptyState/EmptyState.jsx';
import { KebabMenu } from '../../molecules/KebabMenu/KebabMenu.jsx';
import { IconToggleButton } from '../../molecules/IconToggleGroup/IconToggleGroup.jsx';
import { PanelScreenHeader } from '../../molecules/PanelScreenHeader/PanelScreenHeader.jsx';
import { SettingsGroup, SettingsCard } from '../../molecules/SettingsCard/SettingsCard.jsx';
import { createPortal } from 'react-dom';
import { useSortableTreeDrag } from '../../molecules/SortableTree/useSortableTreeDrag.js';
import { VirtualTree } from '../../molecules/VirtualTree/VirtualTree.jsx';
import { computeVerticalSlotDisplacement, computeDropIndicatorBox } from '../../molecules/SortableTree/sortableTreeMath.js';
import '../../molecules/SortableTree/SortableTree.css';
import { MultiSelectBar } from '../MultiSelectBar/MultiSelectBar.jsx';
import { Modal } from '../Modal/Modal.jsx';
import {
  REGEX_PLACEMENT,
  normalizeRegexScript,
  createDefaultRegexScript,
  analyzeRegexSafety,
} from '@core/regex/regexEngine.js';
import { downloadJsonFile, sanitizeDownloadFilename } from '@core/utils/downloadJson.js';
import { RegexEditorModal } from './RegexEditorModal.jsx';
import { RuleBindingIndicators } from '../../molecules/RuleBindingIndicators/RuleBindingIndicators.jsx';
import { normalizeRegexBinding } from '@core/regex/regexBindings.js';
import { reorderRegexFolders, moveRegexRule } from '@core/regex/regexOrganization.js';
import { UnsavedChangesModal } from '../UnsavedChangesModal/UnsavedChangesModal.jsx';
import './RegexManager.css';

const PLACEMENT_SHORT_LABELS = {
  [REGEX_PLACEMENT.AI_OUTPUT]: 'AI',
  [REGEX_PLACEMENT.USER_INPUT]: 'User',
  [REGEX_PLACEMENT.REASONING]: 'Thoughts',
  [REGEX_PLACEMENT.WORLD_INFO]: 'Lore',
  [REGEX_PLACEMENT.SLASH_COMMAND]: 'Slash',
};
const REGEX_TREE_LAYOUT = { gap: 6, groupGap: 6, itemHeight: 44, headerHeight: 38 };

function formatRuleSummary(script) {
  const mode =
    script.markdownOnly && script.promptOnly
      ? 'Visual+Prompt'
      : script.markdownOnly
        ? 'Visual'
        : script.promptOnly
          ? 'Prompt'
          : 'Saved';
  const targets = (script.placement || [])
    .map((pl) => PLACEMENT_SHORT_LABELS[pl])
    .filter(Boolean)
    .join('+');
  const parts = [mode];
  if (targets) parts.push(targets);
  if (script.runOnBackend) parts.push('Backend');
  return parts.join(' · ');
}

/**
 * RegexManager — Shared Regex rules with character and preset bindings,
 * folders, Drag & Drop order, bulk actions,
 * SillyTavern JSON import/export, and integrated Live Debugger modal.
 */
export function RegexManager({
  masterEnabled = true,
  onToggleMaster,
  globalScripts = [],
  activeScripts = [],
  bindings = {},
  cards = [],
  activeCardAvatar = '',
  hasActiveCharacter = false,
  characterName = '',
  presetName = '',
  userName = 'User',
  sampleSeedText = '',
  scopeFolders = [],
  scopeAssignments = {},
  onSaveScripts,
  onSaveFolders,
  onToggleBinding,
  onNotify,
  onBack = null,
  hideBackButton = false,
  backLabel = 'Back to Plugins',
}) {
  const fileInputRef = useRef(null);
  const rootListRef = useRef(null);
  const virtualMetricsRef = useRef(null);
  const groupBodyRefs = useRef(new Map());
  const suppressNextClickRef = useRef(false);
  const [dragState, setDragState] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [collapsedFolders, setCollapsedFolders] = useState(() => new Set());

  // Multi-select state
  const [multiSelect, setMultiSelect] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);

  // Modals state
  const [editorTarget, setEditorTarget] = useState(null); // { script, isNew }
  const [folderModal, setFolderModal] = useState(null); // { mode: 'create'|'rename', folderId?, name, initialName? }
  const [folderUnsavedOpen, setFolderUnsavedOpen] = useState(false);
  const [assignModal, setAssignModal] = useState(null); // { scriptIds: string[] }

  const handleToggleMultiSelectMode = useCallback(() => {
    setMultiSelect((prev) => {
      if (prev) setSelectedIds([]);
      return !prev;
    });
  }, []);

  useEffect(() => {
    if (!multiSelect || editorTarget || folderModal || assignModal) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setMultiSelect(false);
        setSelectedIds([]);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [multiSelect, editorTarget, folderModal, assignModal]);

  const currentScripts = globalScripts;
  const scopeLabel = 'Shared Rules';
  const activeTotalStackCount = masterEnabled ? activeScripts.filter((s) => !s.disabled).length : 0;
  const cardsByAvatar = useMemo(() => new Map(cards.map((card) => [card.avatar || card.id, card])), [cards]);

  const qLower = searchQuery.trim().toLowerCase();
  const isFiltered = Boolean(qLower);

  const filteredScripts = useMemo(
    () =>
      currentScripts.filter((s) => {
        if (!qLower) return true;
        const hay = `${s.scriptName || ''} ${s.findRegex || ''} ${s.replaceString || ''}`.toLowerCase();
        return hay.includes(qLower);
      }),
    [currentScripts, qLower],
  );

  // Group filtered scripts into user folders + ungrouped root list
  const groupedStructure = useMemo(() => {
    const folderMap = new Map(scopeFolders.map((f) => [f.id, { ...f, items: [] }]));
    const rootItems = [];
    for (const s of filteredScripts) {
      const fId = scopeAssignments?.[s.id];
      if (fId && folderMap.has(fId)) {
        folderMap.get(fId).items.push(s);
      } else {
        rootItems.push(s);
      }
    }
    return {
      folders: Array.from(folderMap.values()).filter(
        (f) => !isFiltered || f.items.length > 0,
      ),
      rootItems,
    };
  }, [filteredScripts, scopeFolders, scopeAssignments, isFiltered]);

  const virtualNodes = useMemo(() => [
    ...groupedStructure.folders.map((folder, index) => ({
      key: folder.id, folder, index, open: isFiltered || !collapsedFolders.has(folder.id), emptyBodyHeight: 52,
      children: folder.items.map((script, ruleIndex) => ({ key: `rule:${script.id}`, script, scopeId: folder.id, index: ruleIndex })),
    })),
    ...groupedStructure.rootItems.map((script, index) => ({
      key: `rule:${script.id}`, script, scopeId: 'root', index: groupedStructure.folders.length + index,
    })),
  ], [groupedStructure, collapsedFolders, isFiltered]);
  const pinnedRuleKeys = useMemo(() => new Set(dragState?.node
    ? [dragState.node.type === 'group' ? dragState.node.groupId : `rule:${dragState.node.script.id}`] : []), [dragState?.node]);

  const handleToggleCollapseFolder = (folderId) => {
    setCollapsedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
  };

  const handleStartPointerDrag = useSortableTreeDrag({
    rootListRef, groupBodyRefs, suppressNextClickRef, setDragState,
    measureSlots: () => virtualMetricsRef.current?.() || new Map(),
    disabled: isFiltered || multiSelect,
    ignoreSelector: '[data-rx-nodrag], button, input, label',
    canDrop: (node, scopeId) => node.type !== 'group' || scopeId === 'root',
    onMove: (sourceScope, sourceIndex, targetScope, targetIndex) => {
      if (sourceScope === 'root' && dragState?.node.type === 'group') {
        const destination = Math.min(scopeFolders.length - 1, targetIndex);
        onSaveFolders?.(reorderRegexFolders(scopeFolders, sourceIndex, destination), scopeAssignments);
        return;
      }
      const next = moveRegexRule(currentScripts, scopeAssignments, dragState?.node.script.id,
        targetScope === 'root' ? null : targetScope,
        targetScope === 'root' ? Math.max(0, targetIndex - scopeFolders.length) : targetIndex,
        scopeFolders);
      if (!next) return;
      onSaveScripts?.(next.scripts);
      if (next.assignments !== scopeAssignments) onSaveFolders?.(scopeFolders, next.assignments);
    },
  });

  const renderDropIndicator = (scopeId) => {
    if (dragState?.hover?.forbidden) return null;
    const box = computeDropIndicatorBox(dragState?.hover,
      dragState?.metricsMap?.get(scopeId), dragState?.ghost?.height);
    return box ? <div className="bb-sortable-tree-drop-indicator"
      style={{ top: `${box.top}px`, height: `${box.height}px` }} /> : null;
  };

  const renderRuleSlot = (script, scopeId, index) => {
    const source = dragState?.sourceScopeId === scopeId && dragState?.sourceIndex === index;
    const style = !dragState?.hover?.forbidden ? computeVerticalSlotDisplacement(index,
      dragState?.hover, dragState?.metricsMap?.get(scopeId), dragState?.ghost?.height) : undefined;
    return <div key={script.id} data-sortable-tree-slot={index} style={style}
      className={`bb-sortable-tree-slot ${source ? 'is-dragging-source' : ''}`}
      onPointerDown={(event) => handleStartPointerDrag(event, {
        scopeId, index, node: { type: 'rule', script },
      })}>
      {renderScriptItem(script)}
    </div>;
  };

  const handleToggleSingleScript = useCallback(
    (scriptId, enabled) => {
      const next = currentScripts.map((s) =>
        s.id === scriptId ? { ...s, disabled: !enabled } : s,
      );
      onSaveScripts?.(next);
    },
    [currentScripts, onSaveScripts],
  );

  const handleSaveEditedScript = (savedScript) => {
    if (!editorTarget) return;
    if (editorTarget.isNew) {
      onSaveScripts?.([...currentScripts, savedScript]);
      onNotify?.(`Created rule "${savedScript.scriptName}"`, 'success');
    } else {
      const next = currentScripts.map((s) =>
        s.id === savedScript.id ? savedScript : s,
      );
      onSaveScripts?.(next);
      onNotify?.(`Saved rule "${savedScript.scriptName}"`, 'success');
    }
  };

  const handleDuplicateScript = (script) => {
    const copy = normalizeRegexScript({
      ...script,
      id: '',
      scriptName: `${script.scriptName} (Copy)`,
    });
    const idx = currentScripts.findIndex((s) => s.id === script.id);
    const next = [...currentScripts];
    next.splice(idx >= 0 ? idx + 1 : next.length, 0, copy);
    onSaveScripts?.(next);
    const fId = scopeAssignments?.[script.id];
    if (fId) {
      onSaveFolders?.(scopeFolders, { ...scopeAssignments, [copy.id]: fId });
    }
  };

  const handleDeleteScripts = (idsToDelete = []) => {
    const idSet = new Set(idsToDelete);
    const next = currentScripts.filter((s) => !idSet.has(s.id));
    onSaveScripts?.(next);
    setSelectedIds((prev) => prev.filter((id) => !idSet.has(id)));
    onNotify?.(
      idsToDelete.length === 1
        ? 'Regex rule deleted'
        : `Deleted ${idsToDelete.length} regex rules`,
      'info',
    );
  };

  const handleImportFiles = async (fileList) => {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    const imported = [];
    for (const file of files) {
      try {
        const raw = await file.text();
        const parsed = JSON.parse(raw);
        const candidates = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed?.regex)
            ? parsed.regex
            : Array.isArray(parsed?.regex_scripts)
              ? parsed.regex_scripts
              : parsed && typeof parsed === 'object' && parsed.findRegex !== undefined
                ? [parsed]
                : [];
        for (const c of candidates) {
          imported.push(normalizeRegexScript({ ...c, id: '' }));
        }
      } catch {
        onNotify?.(`Failed to parse "${file.name}"`, 'error');
      }
    }

    if (imported.length > 0) {
      onSaveScripts?.([...currentScripts, ...imported]);
      onNotify?.(
        `Imported ${imported.length} SillyTavern regex ${imported.length === 1 ? 'rule' : 'rules'}`,
        'success',
      );
    }
  };

  const handleToggleSelectId = (id) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleConfirmFolderModal = () => {
    if (!folderModal) return;
    const cleanName = String(folderModal.name || '').trim();
    if (!cleanName) return;

    if (folderModal.mode === 'create') {
      const newFolder = {
        id: `rxf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        name: cleanName,
      };
      onSaveFolders?.([...scopeFolders, newFolder], scopeAssignments);
    } else if (folderModal.mode === 'rename' && folderModal.folderId) {
      const nextFolders = scopeFolders.map((f) =>
        f.id === folderModal.folderId ? { ...f, name: cleanName } : f,
      );
      onSaveFolders?.(nextFolders, scopeAssignments);
    }
    setFolderUnsavedOpen(false);
    setFolderModal(null);
  };

  const isFolderModalDirty = Boolean(
    folderModal &&
      String(folderModal.name || '').trim() !==
        String(folderModal.initialName ?? '').trim(),
  );

  const handleRequestCloseFolderModal = () => {
    if (isFolderModalDirty) {
      setFolderUnsavedOpen(true);
      return;
    }
    setFolderUnsavedOpen(false);
    setFolderModal(null);
  };

  const handleDeleteFolderOnly = (folderId) => {
    const nextFolders = scopeFolders.filter((f) => f.id !== folderId);
    const nextAssign = { ...scopeAssignments };
    for (const [sId, fId] of Object.entries(nextAssign)) {
      if (fId === folderId) delete nextAssign[sId];
    }
    onSaveFolders?.(nextFolders, nextAssign);
  };

  const handleAssignToFolder = (targetFolderId) => {
    if (!assignModal?.scriptIds?.length) return;
    const nextAssign = { ...scopeAssignments };
    for (const id of assignModal.scriptIds) {
      if (!targetFolderId) {
        delete nextAssign[id];
      } else {
        nextAssign[id] = targetFolderId;
      }
    }
    onSaveFolders?.(scopeFolders, nextAssign);
    setAssignModal(null);
    if (multiSelect) {
      setMultiSelect(false);
      setSelectedIds([]);
    }
  };

  const renderScriptItem = (script, { isGhost = false } = {}) => {
    const isChecked = selectedIds.includes(script.id);
    const safety = analyzeRegexSafety(script.findRegex);
    const summaryText = formatRuleSummary(script);

    const binding = normalizeRegexBinding(bindings[script.id]);
    const linkedToCharacter = binding.characters.includes(activeCardAvatar);
    const linkedToPreset = binding.presets.includes(presetName);

    const kebabItems = [
      {
        label: 'Edit Rule',
        icon: 'edit',
        onClick: () => setEditorTarget({ script, isNew: false }),
      },
      {
        label: multiSelect && isChecked ? 'Deselect' : 'Select',
        icon: 'selectAll',
        onClick: () => {
          if (!multiSelect) {
            setMultiSelect(true);
            setSelectedIds([script.id]);
          } else {
            handleToggleSelectId(script.id);
          }
        },
      },
      {
        label: 'Duplicate',
        icon: 'copy',
        onClick: () => handleDuplicateScript(script),
      },
      ...(scopeFolders.length > 0
        ? [
            {
              label: 'Move to Folder...',
              icon: 'folder',
              onClick: () => setAssignModal({ scriptIds: [script.id] }),
            },
          ]
        : []),
      {
        label: `${linkedToCharacter ? 'Unlink from' : 'Link to'} current character`,
        icon: linkedToCharacter ? 'unlink' : 'link',
        disabled: !hasActiveCharacter || !activeCardAvatar,
        onClick: () => onToggleBinding?.(script.id, 'characters'),
      },
      {
        label: `${linkedToPreset ? 'Unlink from' : 'Link to'} current preset`,
        icon: linkedToPreset ? 'unlink' : 'link',
        disabled: !presetName,
        onClick: () => onToggleBinding?.(script.id, 'presets'),
      },
      {
        label: 'Export .json',
        icon: 'fileExport',
        onClick: () =>
          downloadJsonFile(
            `${sanitizeDownloadFilename(script.scriptName, 'regex_rule')}.json`,
            script,
          ),
      },
      {
        label: 'Delete',
        icon: 'trash',
        danger: true,
        onClick: () => handleDeleteScripts([script.id]),
      },
    ];

    return (
      <div
        className={[
          'bb-rx-item',
          script.disabled && !isGhost ? 'is-disabled' : '',
          isChecked ? 'is-selected' : '',
          !safety.valid ? 'has-error' : '',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        {multiSelect ? (
          <div data-rx-nodrag="true" onClick={(e) => e.stopPropagation()}>
            <Checkbox
              checked={isChecked}
              onChange={() => handleToggleSelectId(script.id)}
            />
          </div>
        ) : (
          <Tooltip content="Drag to reorder">
            <span className="bb-rx-item__grip" data-bb-drag-handle="true">
              <Icon name="gripVertical" size={14} />
            </span>
          </Tooltip>
        )}

        <div
          className="bb-rx-item__body"
          onClick={() => {
            if (suppressNextClickRef.current) return;
            if (multiSelect) {
              handleToggleSelectId(script.id);
            } else {
              setEditorTarget({ script, isNew: false });
            }
          }}
        >
          <div className="bb-rx-item__top">
            <span className="bb-rx-item__name">{script.scriptName || 'Untitled Rule'}</span>
            <Badge variant="neutral" size="xs" className="bb-rx-item__meta">
              {summaryText}
            </Badge>
            {!safety.valid && (
              <Badge variant="danger" size="xs" title={safety.error}>
                Invalid
              </Badge>
            )}
            {safety.valid && safety.risk === 'danger' && (
              <Badge variant="warning" size="xs" title={safety.warningMessage}>
                Slow
              </Badge>
            )}
          </div>
          <div className="bb-rx-item__sub">
            {script.findRegex && (
              <span className="bb-rx-item__pattern">{script.findRegex}</span>
            )}
          </div>
        </div>

        <div
          className="bb-rx-item__controls"
          data-rx-nodrag="true"
          onClick={(e) => e.stopPropagation()}
        >
          <RuleBindingIndicators
            characters={binding.characters.map((avatar) => cardsByAvatar.get(avatar) || {
              avatar, name: avatar, thumbnailUrl: `/api/thumbnails/${encodeURIComponent(avatar)}`,
            })}
            presets={binding.presets}
          />
          <KebabMenu items={kebabItems} size="sm" title="Rule actions" />
          <span className="bb-rx-switch-cell">
            <Switch
              bare
              size="sm"
              checked={!script.disabled}
              onChange={(val) => handleToggleSingleScript(script.id, val)}
            />
          </span>
        </div>
      </div>
    );
  };

  const allFilteredSelected =
    filteredScripts.length > 0 &&
    filteredScripts.every((s) => selectedIds.includes(s.id));

  const batchActions = [
    {
      id: 'enable',
      label: 'Enable',
      icon: 'check',
      onClick: () => {
        const set = new Set(selectedIds);
        onSaveScripts?.(
          currentScripts.map((s) => (set.has(s.id) ? { ...s, disabled: false } : s)),
        );
      },
    },
    {
      id: 'disable',
      label: 'Disable',
      icon: 'eyeOff',
      onClick: () => {
        const set = new Set(selectedIds);
        onSaveScripts?.(
          currentScripts.map((s) => (set.has(s.id) ? { ...s, disabled: true } : s)),
        );
      },
    },
    {
      id: 'folder',
      label: 'Folder',
      icon: 'folder',
      onClick: () => setAssignModal({ scriptIds: [...selectedIds] }),
    },
    {
      id: 'export',
      label: 'Export',
      icon: 'fileExport',
      onClick: () => {
        const set = new Set(selectedIds);
        const picked = currentScripts.filter((s) => set.has(s.id));
        downloadJsonFile('nexustavern_regex.json', picked);
      },
    },
    {
      id: 'delete',
      label: 'Delete',
      icon: 'trash',
      danger: true,
      onClick: () => handleDeleteScripts(selectedIds),
    },
  ];

  return (
    <div
      className={[
        'bb-rx-sheet',
        onBack ? 'is-subscreen' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      onDragOver={(e) => {
        if (e.dataTransfer?.types?.includes('Files')) {
          e.preventDefault();
        }
      }}
      onDrop={(e) => {
        if (e.dataTransfer?.files?.length) {
          e.preventDefault();
          handleImportFiles(e.dataTransfer.files);
        }
      }}
    >
      <PanelScreenHeader
        title="Regex Studio"
        subtitle="Shared rules with character & preset bindings"
        icon="regex"
        backLabel={backLabel}
        onBack={onBack}
        hideBackButton={hideBackButton}
        badge={
          <Badge counter
            variant={masterEnabled ? 'tonal' : 'neutral'}
            size="sm"
            mono
            title="Active rules for the current character or preset"
          >
            {activeTotalStackCount}
          </Badge>
        }
        actions={
          <>
            <Switch
              bare
              checked={masterEnabled}
              onChange={(val) => onToggleMaster?.(val)}
              title={masterEnabled ? 'Regex enabled' : 'Regex paused'}
            />
            <KebabMenu
              size="sm"
              title="Regex actions"
              items={[
                {
                  id: 'import',
                  label: 'Import rules (.json)',
                  icon: 'fileImport',
                  onClick: () => fileInputRef.current?.click(),
                },
                {
                  id: 'export',
                  label: 'Export all rules (.json)',
                  icon: 'fileExport',
                  onClick: () => downloadJsonFile('nexustavern_regex.json', currentScripts),
                },
              ]}
            />
          </>
        }
      />

      <div className="bb-rx-search-row">
        <SearchInput size="sm" className="bb-rx-search-field"
          value={searchQuery} onChange={setSearchQuery} placeholder="Search rules or patterns..." />
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        multiple
        hidden
        onChange={(e) => {
          handleImportFiles(e.target.files);
          e.target.value = '';
        }}
      />

      <SettingsGroup title="Regex Rules" icon="regex" surface="plain" className="bb-rx-rules"
        actions={
          <IconToggleButton variant="ghost" size="sm" icon="selectAll" active={multiSelect}
            label={multiSelect ? 'Exit multi-select' : 'Select multiple'}
            tooltip={multiSelect ? 'Exit multi-select mode' : 'Select multiple rules'}
            onToggle={handleToggleMultiSelectMode} />
        }>
        <div className="bb-rx-sheet__body bb-sortable-tree-list">
          <VirtualTree nodes={virtualNodes} listRef={rootListRef} metricsRef={virtualMetricsRef}
            layoutOptions={REGEX_TREE_LAYOUT} resetKey={searchQuery} resetScroll={false} pinnedKeys={pinnedRuleKeys}
            slotProps={(node) => ({ 'data-sortable-tree-slot': node.index })}
            renderItem={(node) => renderRuleSlot(node.script, node.scopeId, node.index)}
            renderGroup={(node, virtualChildren, headerRef) => {
            const { folder, index } = node;
            const isCollapsed = !node.open;
            const allEnabledInFolder =
              folder.items.length > 0 && folder.items.every((s) => !s.disabled);
            return (
              <div key={folder.id} data-sortable-tree-slot={index}
                className={`bb-sortable-tree-slot ${dragState?.sourceScopeId === 'root' && dragState?.sourceIndex === index ? 'is-dragging-source' : ''}`}
                style={!dragState?.hover?.forbidden ? computeVerticalSlotDisplacement(index, dragState?.hover,
                  dragState?.metricsMap?.get('root'), dragState?.ghost?.height) : undefined}>
              <div className={`bb-rx-folder ${isCollapsed ? 'is-collapsed' : ''} ${dragState?.hover?.scopeId === folder.id ? 'is-drop-target' : ''}`}>
                <div
                  ref={headerRef}
                  className="bb-rx-folder__header"
                  onPointerDown={(event) => handleStartPointerDrag(event, {
                    scopeId: 'root', index, node: { type: 'group', groupId: folder.id },
                  })}
                  onClick={() => { if (!suppressNextClickRef.current) handleToggleCollapseFolder(folder.id); }}
                >
                  <div className="bb-rx-folder__left">
                    <Tooltip content="Drag to reorder folder">
                      <span className="bb-rx-item__grip" data-bb-drag-handle="true">
                        <Icon name="gripVertical" size={14} />
                      </span>
                    </Tooltip>
                    <button
                      type="button"
                      className="bb-rx-folder__collapse-btn"
                      data-rx-nodrag="true"
                      aria-expanded={!isCollapsed}
                      aria-label={isCollapsed ? `Expand ${folder.name}` : `Collapse ${folder.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleToggleCollapseFolder(folder.id);
                      }}
                    >
                      <Icon
                        name="chevronDown"
                        size={14}
                        className={`bb-rx-folder__chevron ${isCollapsed ? 'is-collapsed' : ''}`.trim()}
                      />
                    </button>
                    <Icon name="folder" size={14} />
                    <span>{folder.name}</span>
                    <Badge counter variant="neutral" size="xs" mono>
                      {folder.items.length}
                    </Badge>
                  </div>
                  <div
                    className="bb-rx-folder__right" data-rx-nodrag="true"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <KebabMenu
                      size="sm"
                      items={[
                        {
                          label: 'Rename Folder',
                          icon: 'edit',
                          onClick: () =>
                            setFolderModal({
                              mode: 'rename',
                              folderId: folder.id,
                              name: folder.name,
                              initialName: folder.name,
                            }),
                        },
                        {
                          label: 'Ungroup Folder',
                          icon: 'trash',
                          danger: true,
                          onClick: () => handleDeleteFolderOnly(folder.id),
                        },
                      ]}
                    />
                    {folder.items.length > 0 && (
                      <span className="bb-rx-switch-cell">
                        <Switch
                          bare
                          size="sm"
                          checked={allEnabledInFolder}
                          onChange={(val) => {
                            const fIds = new Set(folder.items.map((x) => x.id));
                            onSaveScripts?.(
                              currentScripts.map((s) =>
                                fIds.has(s.id) ? { ...s, disabled: !val } : s,
                              ),
                            );
                          }}
                        />
                      </span>
                    )}
                  </div>
                </div>
                {!isCollapsed && (
                  <div className="bb-rx-folder__body"
                    ref={(element) => {
                      if (element) groupBodyRefs.current.set(folder.id, element);
                      else groupBodyRefs.current.delete(folder.id);
                    }}>
                    {renderDropIndicator(folder.id)}
                    {folder.items.length === 0 ? (
                      <div className="bb-rx-folder__empty">Empty folder — drag rules here</div>
                    ) : virtualChildren}
                  </div>
                )}
              </div>
              </div>
            );
          }}>
            {renderDropIndicator('root')}
          </VirtualTree>
          {groupedStructure.folders.length === 0 && groupedStructure.rootItems.length === 0 && (
            <EmptyState compact icon={isFiltered ? 'search' : 'regex'}
              title={isFiltered ? 'No rules match your search' : `No regex rules in ${scopeLabel} yet`} />
          )}
          <MultiSelectBar
            open={multiSelect}
            count={selectedIds.length}
            totalSelectable={filteredScripts.length}
            allSelected={allFilteredSelected}
            onSelectAll={() => {
              if (allFilteredSelected) {
                setSelectedIds([]);
              } else {
                setSelectedIds(filteredScripts.map((s) => s.id));
              }
            }}
            onClear={() => setSelectedIds([])}
            onClose={() => {
              setMultiSelect(false);
              setSelectedIds([]);
            }}
            actions={batchActions}
          />
        </div>
      </SettingsGroup>

      {!multiSelect && (
        <div className="bb-rx-footer">
          <Button
            variant="b1"
            size="md"
            icon="folderPlus"
            title="Create a new regex folder"
            aria-label="Create folder"
            className="bb-rx-footer-btn"
            onClick={() => setFolderModal({ mode: 'create', name: '', initialName: '' })}
          />
          <Button
            variant="b1"
            emphasis="filled"
            size="md"
            icon="plusSquare"
            title="Create a new regex rule"
            aria-label="Create a new rule"
            className="bb-rx-footer-btn bb-rx-footer-btn--accent-circle"
            onClick={() => setEditorTarget({ script: createDefaultRegexScript(), isNew: true })}
          />
        </div>
      )}

      {dragState?.ghost && typeof document !== 'undefined' && createPortal(
        <div className="bb-sortable-tree-drag-ghost" style={{
          left: `${Math.round(dragState.ghost.x)}px`, top: `${Math.round(dragState.ghost.y)}px`,
          width: `${Math.round(dragState.ghost.width)}px`,
          height: dragState.node.type === 'rule' ? `${Math.round(dragState.ghost.height)}px` : undefined,
        }}>
          {dragState.node.type === 'rule' ? renderScriptItem(dragState.node.script, { isGhost: true })
            : <div className="bb-rx-folder is-collapsed">
              <div className="bb-rx-folder__header">
                <div className="bb-rx-folder__left">
                  <span className="bb-rx-item__grip"><Icon name="gripVertical" size={14} /></span>
                  <Icon name="folder" size={14} />
                  <span>{scopeFolders.find((folder) => folder.id === dragState.node.groupId)?.name}</span>
                </div>
              </div>
            </div>}
        </div>, document.body,
      )}

      <Modal
        open={Boolean(folderModal)}
        onClose={handleRequestCloseFolderModal}
        title={folderModal?.mode === 'rename' ? 'Rename Regex Folder' : 'New Regex Folder'}
        subtitle={scopeLabel}
        icon="folder"
        width={400}
        footer={
          <>
            <Button variant="b1" emphasis="outlined" onClick={handleRequestCloseFolderModal}>
              Cancel
            </Button>
            <Button
              variant="b1"
              emphasis="filled"
              icon="check"
              disabled={!String(folderModal?.name || '').trim()}
              onClick={handleConfirmFolderModal}
            >
              {folderModal?.mode === 'rename' ? 'Rename' : 'Create Folder'}
            </Button>
          </>
        }
      >
        <Input
          label="Folder Name"
          value={folderModal?.name || ''}
          onChange={(e) =>
            setFolderModal((prev) => (prev ? { ...prev, name: e.target.value } : null))
          }
          placeholder="e.g. Status HUD & Decorators"
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleConfirmFolderModal();
            }
          }}
        />
      </Modal>

      <Modal
        open={Boolean(assignModal)}
        onClose={() => setAssignModal(null)}
        title="Assign to Folder"
        subtitle={`${assignModal?.scriptIds?.length || 0} selected`}
        icon="folder"
        width={400}
        footer={
          <Button variant="b1" emphasis="outlined" onClick={() => setAssignModal(null)}>
            Close
          </Button>
        }
      >
        <SettingsGroup>
          <SettingsCard
            icon="close"
            title="Ungrouped (Root List)"
            onClick={() => handleAssignToFolder(null)}
          />
          {scopeFolders.map((f) => (
            <SettingsCard
              key={f.id}
              icon="folder"
              title={f.name}
              onClick={() => handleAssignToFolder(f.id)}
            />
          ))}
        </SettingsGroup>
        {scopeFolders.length === 0 && (
          <div className="bb-rx-hint bb-rx-hint--centered">
            No folders created yet. Use the New folder button below the rule list.
          </div>
        )}
      </Modal>

      <RegexEditorModal
        open={Boolean(editorTarget)}
        script={editorTarget?.script || null}
        isNew={Boolean(editorTarget?.isNew)}
        scopeLabel={scopeLabel}
        charName={characterName || 'Character'}
        userName={userName}
        sampleSeedText={sampleSeedText}
        onClose={() => setEditorTarget(null)}
        onSave={handleSaveEditedScript}
      />

      <UnsavedChangesModal
        open={folderUnsavedOpen && Boolean(folderModal)}
        subtitle={`Regex Folder · ${scopeLabel}`}
        itemName={
          String(folderModal?.name || '').trim() ||
          folderModal?.initialName ||
          'Regex Folder'
        }
        saveLabel={folderModal?.mode === 'rename' ? 'Rename' : 'Create Folder'}
        canSave={Boolean(String(folderModal?.name || '').trim())}
        cannotSaveReason="Folder name cannot be empty."
        onCancel={() => setFolderUnsavedOpen(false)}
        onDiscard={() => {
          setFolderUnsavedOpen(false);
          setFolderModal(null);
        }}
        onSave={handleConfirmFolderModal}
      />
    </div>
  );
}




