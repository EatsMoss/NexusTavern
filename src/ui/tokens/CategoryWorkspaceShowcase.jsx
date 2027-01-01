import React, { useState } from 'react';
import { CategoryWorkspace, CategoryWorkspaceSidebar, CategoryWorkspaceTitle, CategoryWorkspaceItem,
  CategoryWorkspaceMain, CategoryWorkspacePath, CategoryWorkspaceHeader, CategoryWorkspaceScroll,
  Icon, SettingsCard } from '../index.js';

export function CategoryWorkspaceShowcase() {
  const [selected, setSelected] = useState('Appearance');
  return <div className="bb-category-workspace-demo">
    <CategoryWorkspace>
      <CategoryWorkspaceSidebar aria-label="Example categories">
        <CategoryWorkspaceTitle icon="settings">Workspace</CategoryWorkspaceTitle>
        {['Appearance', 'Behavior'].map((name) => <CategoryWorkspaceItem key={name} active={selected === name}
          aria-current={selected === name ? 'page' : undefined} onClick={() => setSelected(name)}>
          <Icon name={name === 'Appearance' ? 'palette' : 'sliders'} /><span>{name}</span>
        </CategoryWorkspaceItem>)}
        <div className="bb-category-workspace__footer"><CategoryWorkspaceItem onClick={() => setSelected('Manage')} active={selected === 'Manage'}>
          <Icon name="puzzle" /><span>Manage</span>
        </CategoryWorkspaceItem></div>
      </CategoryWorkspaceSidebar>
      <CategoryWorkspaceMain>
        <CategoryWorkspacePath><span>Workspace / {selected}</span></CategoryWorkspacePath>
        <CategoryWorkspaceHeader title={selected} description="Shared settings-reference layout and semantic UI tokens." />
        <CategoryWorkspaceScroll watchValue={selected}><div className="bb-category-workspace__stage">
          <SettingsCard icon="palette" title="Reusable content" description="Domain controls remain independent from workspace navigation." />
        </div></CategoryWorkspaceScroll>
      </CategoryWorkspaceMain>
    </CategoryWorkspace>
  </div>;
}