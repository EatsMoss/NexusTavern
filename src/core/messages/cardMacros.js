export function cardText(text, mode = 'prompt') {
  return String(text ?? '').replace(
    /\{\{\s*(\/\/|comment(?:\s*::?|\s+))([\s\S]*?)\}\}/gi,
    (_, kind, value) => mode === 'display' && kind !== '//' ? value : '',
  );
}

export function replaceCardNames(text, user, char) {
  return text.replace(
    /<(user|bot|char)>|\{\{\s*(user|char)\s*\}\}/gi,
    (literal, angle, name) =>
      ((angle || name).toLowerCase() === 'user' ? user : char) || literal,
  );
}
