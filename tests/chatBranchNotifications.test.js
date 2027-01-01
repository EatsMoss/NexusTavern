import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const readSource = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('chat entry retains portrait transitions without branch notifications', () => {
  const viewport = readSource('../src/features/chat/ChatViewport.jsx');
  assert.match(viewport, /useCharacterEnterTransition\(/);
  assert.match(viewport, /<CharacterEnterStage\b/);
  assert.doesNotMatch(viewport, /character-enter-timeline|enterBranch|onNotify/);
});

test('branch creation retains the operation and error notification without success banners', () => {
  const workspace = readSource('../src/features/chat/useChatLibraryActions.js');
  assert.match(workspace, /await branchCharacterChat\(selectedCardId, fileName\)/);
  assert.match(workspace, /setActiveChatFile\(branched\.fileName\)/);
  assert.match(workspace, /Failed to create chat branch/);
  assert.doesNotMatch(workspace, /branch-created|Switched to new branch|Branch created/);
});

test('toast and settings UI no longer expose branch notification visuals or controls', () => {
  const toast = readSource('../src/ui/molecules/Toast/Toast.jsx');
  const settings = readSource('../src/features/customization/sections/ChatAndAiSection.jsx');
  assert.doesNotMatch(toast, /TimelineEnterVisual|hasTimelineStage|timelineChats/);
  assert.doesNotMatch(settings, /characterEnterBranch|Branch Notification/);
  assert.match(settings, /characterEnterPortraitMode/);
});