import { noteSchema, promptForNote, intercept } from './model.js';

export async function activate(api) {
  await api.chat.onBeforeSend(async (input) => {
    const result = intercept(input);
    if (result) await api.runtime.sendMessage({ command: 'show-note' });
    return result;
  });
  await api.prompt.registerDynamic({ id: 'scene-note' }, async () => {
    const snapshot = await api.history.sceneRead('note');
    return snapshot.value ? promptForNote(String(snapshot.value)) : null;
  });
  await api.tools.register({ id: 'save-note', definition: { description: 'Save a private scene note.', parameters: noteSchema }, resultSchema: noteSchema }, async ({ note }) => {
    const current = await api.history.sceneRead('note');
    await api.history.sceneWrite('note', note, current.revision);
    await api.runtime.sendMessage({ command: 'note-saved', note });
    return { note };
  });
  await api.messages.registerRenderer({ id: 'note-card' }, (message) => message.text.startsWith('[note]')
    ? { html: '<p>Scene note card</p>', css: 'p { font-weight: bold; }', island: true } : null);
}