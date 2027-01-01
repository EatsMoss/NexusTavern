export const noteSchema = {
  type: 'object', properties: { note: { type: 'string', maxLength: 2000 } },
  required: ['note'], additionalProperties: false,
};
export const promptForNote = (note) => ({ content: `Scene note: ${note}`, role: 'system', position: 'before-history', tokenBudget: 1024 });
export function intercept(input) {
  if (input.text.trim() === '/note') return { cancel: true, clearComposer: true };
  return null;
}