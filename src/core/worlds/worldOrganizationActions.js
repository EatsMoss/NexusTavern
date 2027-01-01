import { createWorldOrgId, extractWorldBookOrganization } from './worldBookOrganization.js';

/** Returns a validated organization update; ungrouping never deletes entries. */
export function applyWorldOrganizationAction(organization, action) {
  const org = extractWorldBookOrganization({ extensions: { nexustavern: organization } });
  const key = action.kind === 'section' ? 'sections' : action.kind === 'folder' ? 'folders' : null;
  if (!key) throw new Error('Invalid organization group');
  if (action.type === 'create') {
    const title = String(action.title || '').trim();
    if (!title) throw new Error('Group name is required');
    const group = { id: createWorldOrgId(action.kind), title, collapsed: false };
    if (key === 'folders') {
      group.sectionId = org.sections.some((section) => section.id === action.sectionId)
        ? action.sectionId : null;
    }
    return { ...org, [key]: [...org[key], group],
      ...(group.sectionId ? { sections: org.sections.map((section) => section.id === group.sectionId
        ? { ...section, collapsed: false } : section) } : {}),
    };
  }
  const group = org[key].find((item) => item.id === action.id);
  if (!group) throw new Error('Organization group no longer exists');
  if (action.type === 'rename' || action.type === 'collapse') {
    const title = String(action.title || '').trim();
    if (action.type === 'rename' && !title) throw new Error('Group name is required');
    return {
      ...org,
      [key]: org[key].map((item) => item.id !== action.id ? item : {
        ...item,
        ...(action.type === 'rename' ? { title } : { collapsed: Boolean(action.collapsed) }),
      }),
    };
  }
  if (action.type !== 'ungroup') throw new Error('Invalid organization action');
  const entryPlacement = {};
  for (const [uid, placement] of Object.entries(org.entryPlacement)) {
    const next = { ...placement };
    if (key === 'sections' && next.sectionId === action.id) next.sectionId = null;
    if (key === 'folders' && next.folderId === action.id) next.folderId = null;
    if (next.folderId || next.sectionId) entryPlacement[uid] = next;
  }
  return {
    ...org,
    [key]: org[key].filter((item) => item.id !== action.id),
    ...(key === 'sections' ? {
      folders: org.folders.map((folder) => folder.sectionId === action.id
        ? { ...folder, sectionId: null } : folder),
    } : {}),
    entryPlacement,
  };
}