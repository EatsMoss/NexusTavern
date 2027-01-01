import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');

describe('hook dependency boundaries', () => {
  it('initializes persona drafts only when the requested editor mode or target changes', () => {
    const source = read('features/personas/PersonaSheet.jsx');
    assert.match(source, /const initializePersonaDraft = useEffectEvent\(\(nextMode, targetAvatar\) =>/);
    assert.match(source, /personas\.find\(\(p\) => p\.avatar === targetAvatar\)/);
    assert.match(source, /personas\.find\(\(p\) => p\.avatar === activePersonaAvatar\)/);
    assert.match(source, /initializePersonaDraft\(initialMode, initialTargetAvatar\);\s*\}, \[initialMode, initialTargetAvatar\]\)/);
  });

  it('resets the emoji category based on recent-item availability, not count', () => {
    const source = read('ui/molecules/EmojiPicker/EmojiPicker.jsx');
    assert.match(source, /const hasRecentItems = recentItems\.length > 0/);
    assert.match(source, /setActiveCategory\(hasRecentItems \? 'recent' : 'smileys'\);\s*\}, \[isVisible, hasRecentItems\]\)/);
  });

  it('uses the same visible chunk set for observer callbacks and cleanup', () => {
    const source = read('ui/molecules/EmojiPicker/EmojiPicker.jsx');
    assert.match(source, /const visibleChunks = visibleChunksSetRef\.current/);
    for (const operation of ['add(key)', 'delete(key)', 'clear()']) {
      assert.ok(source.includes(`visibleChunks.${operation}`));
    }
    assert.doesNotMatch(source, /visibleChunksSetRef\.current\.clear\(\)/);
  });

  it('positions the size editor by session and coordinates without depending on its draft value', () => {
    const source = read('ui/molecules/TomeResizeCurtain/TomeResizeCurtain.jsx');
    assert.match(source, /if \(!editorSessionId \|\| !editorRef\.current\) return/);
    assert.match(source, /\}, \[editorSessionId, editorX, editorY\]\)/);
    assert.doesNotMatch(source, /\[editor\?\.x, editor\?\.y\]/);
  });
});