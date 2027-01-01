export function emptyNotebook() { return { schemaVersion: 1, compact: false, notes: {} }; }
export function readNotebook(raw) {
  if (raw === null) return emptyNotebook();
  if (!raw || raw.schemaVersion !== 1 || typeof raw.compact !== 'boolean' || !raw.notes || Array.isArray(raw.notes)
    || Object.keys(raw).sort().join(',') !== 'compact,notes,schemaVersion'
    || Object.keys(raw.notes).length > 12
    || Object.values(raw.notes).some((value) => typeof value !== 'string' || value.length > 3000)) {
    throw Object.assign(new Error('Scene notes data is invalid. Export or recover it before editing.'), { code: 'SCENE_NOTES_INVALID' });
  }
  return structuredClone(raw);
}
export function sceneKey(snapshot) {
  if (!snapshot?.chat || snapshot.chat.loading) return null;
  return JSON.stringify([snapshot.chat.cardId, snapshot.chat.chatFile]);
}
export function saveScene(notebook, key, text) {
  if (!key || typeof text !== 'string' || text.length > 3000) throw new Error('Select a scene and use at most 3000 characters.');
  const next = { ...notebook, notes: { ...notebook.notes, [key]: text } };
  return readNotebook(next);
}
export function stopRequest(snapshot) {
  if (!sceneKey(snapshot)) throw new Error('Read the current selected scene before stopping.');
  return { target: { cardId: snapshot.chat.cardId, chatFile: snapshot.chat.chatFile }, selectionRevision: snapshot.selectionRevision };
}
