import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('assistant home shows a tonal alpha badge below the hero logo', () => {
  const source = readFileSync(new URL('../src/features/assistant/AssistantViewport.jsx', import.meta.url), 'utf8');
  assert.match(source, /<AssistantHeroLogo\b[^>]*\/>\s*<Badge variant="tonal" size="sm">Alpha for Testing<\/Badge>\s*<p className="bb-assistant-home__subtitle">/);
});

test('startup restores the chat workspace instead of entering assistant mode', () => {
  const source = readFileSync(new URL('../src/app/AppShell/AppShell.jsx', import.meta.url), 'utf8');
  assert.match(source, /\[assistantMode, setAssistantMode\] = useState\(false\)/);
  assert.match(source, /initialRightOpen: typeof initialUi\.rightOpen === 'boolean' \? initialUi\.rightOpen : true/);
  assert.match(source, /\['assistant', 'usersettings', 'extensions', 'media'\]\.includes\(initialUi\.leftTab\)/);
  assert.match(source, /consumeRestoredCardAvatar: boot\.consumeRestoredCardAvatar/);
  assert.match(source, /consumeRestoredChatFile: boot\.consumeRestoredChatFile/);
  assert.match(source, /const handleEnterAssistantMode = useCallback\(\(\) => \{\s*setAssistantMode\(true\)/);
});