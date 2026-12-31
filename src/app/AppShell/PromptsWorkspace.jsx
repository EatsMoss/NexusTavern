import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Button, CategoryWorkspace, CategoryWorkspaceSidebar, CategoryWorkspaceTitle,
  CategoryWorkspaceItem, CategoryWorkspaceMain, CategoryWorkspacePath, CategoryWorkspaceScroll } from '@ui/index.js';
import { CategoryWorkspaceModal } from '@ui/layouts/CategoryWorkspace/CategoryWorkspace.jsx';
import { PromptEditorSheet } from '@ui/organisms/PromptManager/PromptEditorSheet.jsx';
import { MarkdownEditor } from '@ui/organisms/MarkdownEditor/MarkdownEditor.jsx';
import { buildPromptTree, buildExtensionInjectedPrompts, resolvePromptEditorTarget,
  ASSISTANT_PREFILL_PROMPT_ID } from '@core/presets/promptGroupsModel.js';
import { USER_MESSAGE_PROMPT_ID } from '@core/presets/userMessageTemplate.js';
import { PromptsTomeContent } from './PromptsTomeContent.jsx';
import './PromptsWorkspace.css';

function collectSections(nodes, result = []) {
  for (const node of nodes) {
    if (node.type === 'group') {
      result.push({ mode: 'group', id: node.groupId, part: 'preamble' });
      collectSections(node.children || [], result);
      result.push({ mode: 'group', id: node.groupId, part: 'postamble' });
    } else result.push({ mode: 'prompt', id: node.prompt.identifier });
  }
  return result;
}

export function PromptsWorkspace({ open, onClose, modal = true, onSavePrompt, onSaveGroup, ...props }) {
  const { presets, apiHub, promptTokenContext } = props;
  const [sidebar, setSidebar] = useState(null);
  const [settings, setSettings] = useState(null);
  const [view, setView] = useState('prompts');
  const sectionsRef = useRef(new Map());
  const doc = presets.activeOpenaiDoc;
  const selection = presets.editingPromptSelection;
  const select = (next) => presets.handleChangeEditingPromptSelection(next);
  const sections = useMemo(() => {
    const ordered = doc?.orderedPrompts || [];
    const entries = collectSections(buildPromptTree(ordered, promptTokenContext));
    const extensions = buildExtensionInjectedPrompts(promptTokenContext);
    for (const entry of extensions) {
      const historyIndex = entries.findIndex((item) => item.id === 'chatHistory');
      const anchor = historyIndex < 0 ? -1 : entry.slotAnchor === 'before_chat_history' ? historyIndex
        : entry.slotAnchor === 'after_chat_history' ? historyIndex + 1 : -1;
      const descriptor = { mode: 'prompt', id: entry.id };
      if (anchor >= 0) entries.splice(anchor, 0, descriptor);
      else entries.push(descriptor);
    }
    entries.push({ mode: 'prompt', id: USER_MESSAGE_PROMPT_ID }, { mode: 'prompt', id: ASSISTANT_PREFILL_PROMPT_ID });
    return entries.map((entry) => {
      const resolved = resolvePromptEditorTarget(ordered, entry, promptTokenContext, doc?.data);
      return resolved ? { ...resolved, part: entry.part } : null;
    }).filter(Boolean);
  }, [doc, promptTokenContext]);
  const selected = sections.find((item) => item.id === selection?.id && item.mode === selection?.mode);
  useEffect(() => {
    if (view === 'prompts' && selection) sectionsRef.current.get(`${selection.mode}:${selection.id}:${selection.mode === 'group' ? 'preamble' : 'content'}`)?.scrollIntoView({ block: 'start' });
  }, [selection, view]);
  const savePrompt = onSavePrompt || presets.handleSaveEditedPromptInDoc;
  const saveGroup = onSaveGroup || ((group) => presets.handleSaveEditedGroupInDoc(group, promptTokenContext));
  const changeSection = (entry, patch) => {
    if (entry.mode === 'group') saveGroup({ ...entry.target, ...patch });
    else savePrompt({ ...entry.target, ...patch });
  };
  const content = <CategoryWorkspace className="bb-prompts-workspace">
    <CategoryWorkspaceSidebar className="bb-prompts-workspace__sidebar" aria-label="Prompt navigation">
      <CategoryWorkspaceTitle icon="sliders">Prompts</CategoryWorkspaceTitle>
      <div ref={setSidebar} className="bb-prompts-workspace__list" />
      <div className="bb-category-workspace__footer">
        <CategoryWorkspaceItem active={view === 'samplers'} onClick={() => setView('samplers')}>Samplers &amp; Context</CategoryWorkspaceItem>
        <CategoryWorkspaceItem active={view === 'prompt-settings'} onClick={() => setView('prompt-settings')}>Prompt Settings</CategoryWorkspaceItem>
      </div>
    </CategoryWorkspaceSidebar>
    <CategoryWorkspaceMain className="bb-prompts-workspace__main">
      <CategoryWorkspacePath>
        {view !== 'prompts' && <Button variant="b2" size="sm" icon="arrowLeft" aria-label="Back to prompts" onClick={() => setView('prompts')} />}
        <span>Prompts / {view === 'samplers' ? 'Samplers & Context' : view === 'prompt-settings' ? 'Prompt Settings' : presets.activePresets.openai || 'Preset'}</span>
        <Button variant="b2" size="sm" icon="save" aria-label="Save prompt preset" disabled={presets.savingPreset || !doc}
          onClick={() => presets.handleSavePresetDoc('openai', doc)} />
        {onClose && <Button variant="b2" size="sm" icon="close" aria-label="Close Prompts" onClick={onClose} />}
      </CategoryWorkspacePath>
      <CategoryWorkspaceScroll className="bb-prompts-workspace__scroll" viewportClassName="bb-prompts-workspace__document">
        <div ref={setSettings} hidden={view === 'prompts'} className="bb-prompts-workspace__settings" />
        {view === 'prompts' && sections.map((entry) => {
          const target = entry.target;
          const key = `${entry.mode}:${entry.id}:${entry.part || 'content'}`;
          return <section key={key} ref={(node) => { if (node) sectionsRef.current.set(key, node); else sectionsRef.current.delete(key); }}
            className={`bb-prompts-workspace__section ${selected?.id === entry.id ? 'is-selected' : ''}`}
            aria-label={`${target.name || target.groupName || target.xmlTag || entry.id} content`}
            onFocusCapture={() => { if (selection?.id !== entry.id || selection?.mode !== entry.mode) select({ mode: entry.mode, id: entry.id }); }}>
            <h2><button type="button" onClick={() => select({ mode: entry.mode, id: entry.id })}>{target.name || target.groupName || target.xmlTag || entry.id}{entry.mode === 'group' ? ` · ${entry.part === 'postamble' ? 'Closing' : 'Opening'}` : ''}</button></h2>
            {target.marker ? <p className="bb-prompts-workspace__marker">Dynamic content from your character, persona, lore or chat is inserted here during generation.</p>
              : entry.mode === 'group' ? <MarkdownEditor autoGrow label={entry.part === 'postamble' ? 'Group postamble' : 'Group preamble'}
                value={target[entry.part] || ''} onChange={(text) => changeSection(entry, { [entry.part]: text })} /> : entry.id === USER_MESSAGE_PROMPT_ID ? <>
                <MarkdownEditor autoGrow label="User message prefix" value={target.prefix || ''} onChange={(prefix) => changeSection(entry, { prefix })} />
                <MarkdownEditor autoGrow label="User message postfix" value={target.postfix || ''} onChange={(postfix) => changeSection(entry, { postfix })} />
              </> : <MarkdownEditor autoGrow label="Prompt content" value={target.content || ''} onChange={(text) => changeSection(entry, { content: text })} />}
          </section>;
        })}
      </CategoryWorkspaceScroll>
    </CategoryWorkspaceMain>
    <aside className="bb-prompts-workspace__inspector" aria-label="Selected prompt settings">
      {view === 'prompts' && selected && <PromptEditorSheet key={`${selected.mode}:${selected.id}`} settingsOnly
        mode={selected.mode} target={selected.target} isInherited={selected.isInherited}
        activeModelMeta={apiHub.activeModelMeta} connections={apiHub.apiHubState?.connections || []}
        customFamilies={apiHub.apiHubState?.customFamilies || []} onSavePrompt={savePrompt} onSaveGroup={saveGroup} />}
    </aside>
    <PromptsTomeContent {...props} aiSubTab={view} setAiSubTab={setView} workspaceSlots={{ sidebar, settings }} />
  </CategoryWorkspace>;
  return modal ? <CategoryWorkspaceModal open={open} title="Prompts" widthStorageKey="prompts" onClose={onClose}>{content}</CategoryWorkspaceModal> : content;
}