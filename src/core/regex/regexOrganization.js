export function reorderRegexFolders(folders, from, to) {
  if (!Number.isInteger(from) || !Number.isInteger(to)
    || from < 0 || to < 0 || from >= folders.length || to >= folders.length || from === to) {
    return folders;
  }
  const next = [...folders];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

export function moveRegexRuleToFolder(assignments, scriptId, folderId, folders) {
  if (!scriptId || (folderId !== null && !folders.some((folder) => folder.id === folderId))) {
    return assignments;
  }
  if ((assignments[scriptId] || null) === folderId) return assignments;
  const next = { ...assignments };
  if (folderId === null) delete next[scriptId];
  else next[scriptId] = folderId;
  return next;
}

/** Inserts a rule at an exact destination slot while keeping unrelated pipeline slots stable. */
export function moveRegexRule(scripts, assignments, scriptId, folderId, targetIndex, folders) {
  const rule = scripts.find((script) => script.id === scriptId);
  if (!rule || (folderId !== null && !folders.some((folder) => folder.id === folderId))) return null;
  const nextAssignments = moveRegexRuleToFolder(assignments, scriptId, folderId, folders);
  const sourceFolder = assignments[scriptId] || null;
  const destination = scripts.filter((script) => (assignments[script.id] || null) === folderId);
  const reordered = destination.filter((script) => script.id !== scriptId);
  reordered.splice(Math.max(0, Math.min(reordered.length, targetIndex)), 0, rule);
  if (sourceFolder === folderId) {
    const ids = new Set(destination.map((script) => script.id));
    let index = 0;
    return { scripts: scripts.map((script) => ids.has(script.id) ? reordered[index++] : script),
      assignments: nextAssignments };
  }
  const nextScripts = scripts.filter((script) => script.id !== scriptId);
  const before = reordered[reordered.indexOf(rule) + 1];
  const after = reordered[reordered.indexOf(rule) - 1];
  const insertIndex = before ? nextScripts.findIndex((script) => script.id === before.id)
    : after ? nextScripts.findIndex((script) => script.id === after.id) + 1 : nextScripts.length;
  nextScripts.splice(insertIndex, 0, rule);
  return { scripts: nextScripts, assignments: nextAssignments };
}