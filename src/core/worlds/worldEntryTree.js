import { buildWorldEntryHierarchy, extractWorldBookOrganization } from './worldBookOrganization.js';

/** Builds one sortable order for entries and groups without changing scan priorities. */
export function buildWorldEntryTree(hierarchy, treeOrder = []) {
  const order = new Map(treeOrder.map((key, index) => [key, index]));
  const sort = (nodes) => nodes.sort((a, b) =>
    (order.get(a.key) ?? Infinity) - (order.get(b.key) ?? Infinity));
  const items = (entries) => entries.map((entry) => ({ key: `entry:${entry.uid}`, kind: 'entry', entry }));
  const folder = (group) => ({ key: `folder:${group.id}`, kind: 'folder', type: 'group',
    groupId: `folder:${group.id}`, group, open: !group.collapsed, children: sort(items(group.entries)) });
  return sort([
    ...hierarchy.sections.map((group) => ({ key: `section:${group.id}`, kind: 'section', type: 'group',
      groupId: `section:${group.id}`, group, open: !group.collapsed,
      children: sort([...group.folders.map(folder), ...items(group.entries)]) })),
    ...hierarchy.rootFolders.map(folder), ...items(hierarchy.rootEntries),
  ]);
}

export function findWorldTreeScope(nodes, scopeId) {
  if (scopeId === 'root') return nodes;
  for (const node of nodes) {
    if (node.key === scopeId && node.children) return node.children;
    const found = node.children && findWorldTreeScope(node.children, scopeId);
    if (found) return found;
  }
  return null;
}

export function canMoveWorldTreeNode(node, targetScopeId) {
  if (targetScopeId === 'root') return true;
  if (node.kind === 'section' || node.key === targetScopeId) return false;
  if (node.kind === 'folder') return targetScopeId.startsWith('section:');
  return targetScopeId.startsWith('section:') || targetScopeId.startsWith('folder:');
}

/** Applies a complete placement/order update in one book save. */
export function moveWorldTreeNode(entries, organization, sourceScopeId, sourceIndex, targetScopeId, targetIndex) {
  const org = extractWorldBookOrganization({ extensions: { nexustavern: organization } }, entries.map((entry) => entry.uid));
  const nodes = buildWorldEntryTree(buildWorldEntryHierarchy(entries, org), org.treeOrder);
  const source = findWorldTreeScope(nodes, sourceScopeId);
  const target = findWorldTreeScope(nodes, targetScopeId);
  if (!source || !target || !Number.isInteger(sourceIndex) || !Number.isInteger(targetIndex) ||
    sourceIndex < 0 || sourceIndex >= source.length || targetIndex < 0 || targetIndex > target.length) return null;
  const node = source[sourceIndex];
  if (!canMoveWorldTreeNode(node, targetScopeId) ||
    (source === target && sourceIndex === targetIndex)) return null;
  source.splice(sourceIndex, 1);
  target.splice(Math.min(targetIndex, target.length), 0, node);
  const treeOrder = [];
  const entryPlacement = {};
  const folders = [];
  const sections = [];
  const visit = (list, sectionId = null, folderId = null) => {
    for (const item of list) {
      treeOrder.push(item.key);
      if (item.kind === 'section') {
        sections.push({ id: item.group.id, title: item.group.title, collapsed: item.group.collapsed });
        visit(item.children, item.group.id);
      } else if (item.kind === 'folder') {
        folders.push({ id: item.group.id, title: item.group.title, collapsed: item.group.collapsed, sectionId });
        visit(item.children, sectionId, item.group.id);
      } else if (sectionId || folderId) {
        entryPlacement[String(item.entry.uid)] = { sectionId, folderId };
      }
    }
  };
  visit(nodes);
  return { ...org, sections, folders, entryPlacement, treeOrder };
}