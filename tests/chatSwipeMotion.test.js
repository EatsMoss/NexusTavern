import { it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const viewport = fs.readFileSync(new URL('../src/features/chat/ChatViewport.jsx', import.meta.url), 'utf8');
const workspace = fs.readFileSync(new URL('../src/features/chat/useChatWorkspace.js', import.meta.url), 'utf8');
const styles = fs.readFileSync(new URL('../src/features/chat/ChatViewport.css', import.meta.url), 'utf8');
const messageCard = fs.readFileSync(new URL('../src/ui/organisms/ChatMessageCard/ChatMessageCard.jsx', import.meta.url), 'utf8');

it('rerenders memoized user swipe controls when actions lock or unlock', () => {
  const comparatorSource = messageCard.slice(
    messageCard.indexOf('function areMessagesEquivalent('),
    messageCard.indexOf('export const ChatMessageCard = memo('),
  );
  const arePropsEqual = vm.runInNewContext(`${comparatorSource}\nareChatMessageCardPropsEqual;`);
  const message = { id: 'user-1', index: 1, isUser: true, text: 'Variant', swipeId: 1, swipeCount: 3 };
  const enabled = { message, actionsDisabled: false };
  const locked = { ...enabled, actionsDisabled: true };

  assert.equal(arePropsEqual(enabled, locked), false, 'Loading must lock the controls');
  assert.equal(arePropsEqual(locked, enabled), false, 'Finishing the swipe must unlock the controls');
  assert.equal(arePropsEqual(enabled, { ...enabled }), true, 'Unchanged props should stay memoized');
  assert.equal(arePropsEqual(locked, { ...locked }), true, 'Unchanged loading state should stay memoized');
});

it('routes user and non-greeting AI swipe saves, selections and generations through branch motion contracts', () => {
  assert.match(viewport, /onSwipe=\{isLast \|\| normalizedMessage\.isUser \|\| normalizedMessage\.index > 0 \? handleSwipeWithMotion/);
  assert.match(viewport, /onGenerateSwipe=\{\(isLast && !chatMetaStats\.hasMoreNewer\) \|\| \(!normalizedMessage\.isUser && normalizedMessage\.index > 0\) \? handleGenerateSwipeWithMotion/);
  assert.match(viewport, /onSaveEdit=\{hasActions \? handleSaveEditWithMotion/);
  assert.match(viewport, /captureBranchSlideAnchor\(mIdx\)/);
  assert.match(viewport, /captureBranchSlideAnchor\(index\)/);
  assert.match(styles, /slot--branch-enter:is\([^\n]*\)\s*\{[^}]*bb-branch-tail-collapse[^}]*reverse both/s);
});

it('uses branch glide only for an empty continuation and preserves the reading anchor otherwise', async () => {
  const source = viewport.slice(
    viewport.indexOf('const createUserSwipeMotionOptions ='),
    viewport.indexOf('const handleSwipeWithMotion ='),
  );
  const events = [];
  const readingAnchor = { current: null };
  const enterTimer = { current: null };
  const messagesRef = { current: [{ index: 4 }, { index: 5 }] };
  const delays = [];
  const streamRef = { current: { scrollHeight: 2000, scrollTop: 100, clientHeight: 600 } };
  const pinnedRef = { current: false };
  const createOptions = vm.runInNewContext(`${source}\ncreateUserSwipeMotionOptions;`, {
    useCallback: (callback) => callback,
    cancelPendingAutoScroll: () => events.push('cancel-scroll'),
    detachFromBottom: () => events.push('detach'),
    captureSwipeReadingAnchor: (index) => events.push(['reading', index]),
    captureBranchSlideAnchor: (index) => events.push(['glide', index]),
    setBranchingAtIndex: (index) => events.push(['exit', index]),
    setSwipeEnteringAtIndex: (index) => events.push(['enter', index]),
    swipeReadingAnchorRef: readingAnchor,
    swipeEnterClearTimerRef: enterTimer,
    swipeMessagesRef: messagesRef,
    resolvedStreamRef: streamRef,
    chatMetaStats: { hasMoreNewer: false },
    isPinnedToBottomRef: pinnedRef,
    clearTimeout: () => {},
    setTimeout: (callback, duration) => { delays.push(duration); callback(); return 1; },
  });
  const options = createOptions(4);
  await options.onStart();
  assert.deepEqual(events, ['cancel-scroll', ['exit', 4]]);

  events.length = 0;
  readingAnchor.current = { index: 0 };
  options.onBeforeCommit({ totalMessages: 5, hasMoreNewer: false });
  assert.equal(readingAnchor.current, null);
  assert.deepEqual(events, [['enter', null], ['glide', 4], ['exit', null]]);
  await options.onAfterCommit();
  assert.equal(delays.at(-1), 340);

  events.length = 0;
  options.onBeforeCommit({ totalMessages: 8, hasMoreNewer: false });
  assert.deepEqual(events, [['reading', 4], ['enter', 4], ['enter', null], ['exit', null]]);
  await options.onAfterCommit();
  assert.equal(delays.at(-1), 210);

  events.length = 0;
  options.onBeforeCommit({ totalMessages: 5, hasMoreNewer: true });
  assert.deepEqual(events, [['reading', 4], ['enter', 4], ['enter', null], ['exit', null]]);

  events.length = 0;
  delays.length = 0;
  messagesRef.current = [{ index: 4 }];
  await createOptions(4).onStart();
  assert.deepEqual(events, ['cancel-scroll']);
  assert.deepEqual(delays, [], 'A swipe without an outgoing tail must not wait for an exit animation');

  for (const response of [
    { totalMessages: 5, hasMoreNewer: false },
    { totalMessages: 8, hasMoreNewer: false },
    { totalMessages: 25, hasMoreNewer: true },
  ]) {
    events.length = 0;
    messagesRef.current = [{ index: 4 }, { index: 5 }];
    const selection = createOptions(4, { preserveReadingPosition: true });
    await selection.onStart();
    assert.deepEqual(events, ['cancel-scroll', 'detach']);
    events.length = 0;
    selection.onBeforeCommit(response);
    assert.deepEqual(events, [['reading', 4], ['enter', null], ['exit', null]]);
    await selection.onAfterCommit();
    assert.equal(delays.at(-1), 350);
  }
  events.length = 0;
  messagesRef.current = [{ index: 4 }];
  streamRef.current.scrollTop = 1400;
  const bottomSelection = createOptions(4, { preserveReadingPosition: true });
  await bottomSelection.onStart();
  assert.deepEqual(events, ['cancel-scroll'], 'Selecting at the bottom must not detach');
  events.length = 0;
  bottomSelection.onBeforeCommit({ totalMessages: 5, hasMoreNewer: false });
  assert.equal(pinnedRef.current, true);
  assert.equal(readingAnchor.current, null);
  assert.deepEqual(events, [['enter', null], ['exit', null]]);
  assert.match(viewport, /swipeTransitionBusyRef\.current && isPinnedToBottomRef\.current\)\s*\{\s*applyProgrammaticScrollToBottom\(el\)/);
  const selectionHandler = viewport.slice(viewport.indexOf('const handleSwipeWithMotion ='), viewport.indexOf('const handleGenerateSwipeWithMotion ='));
  assert.match(selectionHandler, /preserveReadingPosition: true/);
  assert.doesNotMatch(selectionHandler, /onAfterCommit: undefined/);
});

it('keeps offscreen continuation slots virtualized and save callbacks stable across message updates', () => {
  assert.doesNotMatch(styles, /slot--branch-(?:exit|enter)[^{]*\{[^}]*content-visibility:\s*visible/s);
  assert.match(styles, /slot--branch-exit:is\(\[data-in-view\]/);
  assert.match(styles, /slot--branch-enter:is\(\[data-in-view\]/);
  const saveMotion = viewport.slice(viewport.indexOf('const handleSaveEditWithMotion'), viewport.indexOf('const wheelDetachStateRef'));
  assert.match(saveMotion, /swipeMessagesRef\.current\.find/);
  assert.doesNotMatch(saveMotion, /\}, \[messages,/);
});

it('runs continuation requests in parallel with exit motion and avoids full-chat loadingChat rerenders on swipes', () => {
  const select = workspace.slice(workspace.indexOf('const handleSwipeMessage'), workspace.indexOf('const handleDeleteMessage'));
  const save = workspace.slice(workspace.indexOf('const handleSaveEditedMessage'), workspace.indexOf('const handleCreateBranchAtMessage'));
  for (const handler of [select, save]) {
    assert.match(handler, /const \[res\] = await Promise\.all\(/);
    assert.match(handler, /options\.onStart\?\.\(\)/);
    assert.match(handler, /options\.onBeforeCommit\?\.\(res\)/);
    assert.doesNotMatch(handler, /setLoadingChat\(true\)/);
  }
  assert.match(messageCard, /const isStreaming = Boolean\(message\.isStreaming\);/);
  assert.match(messageCard, /const controlsDisabled = isStreaming \|\| Boolean\(actionsDisabled\);/);
  assert.match(viewport, /if \(branchSlidingRef\.current \|\| swipeTransitionBusyRef\.current\) return undefined/);
});

it('restores the reading anchor and fetches continuation pages forward without a bottom jump', () => {
  const apply = workspace.slice(workspace.indexOf('const applySwipeContinuationWindow'), workspace.indexOf('const handleLoadNewerMessages'));
  assert.doesNotMatch(apply, /scrollToChatBottom/);
  assert.match(apply, /prev\.filter\(\(item\) => item\.index < anchorIndex\)/);
  assert.match(workspace, /afterIndex: endIndex/);
  assert.match(viewport, /el\.scrollTop = slot \? el\.scrollTop \+ delta : anchor\.scrollTop/);
});

it('starts a reply only after successfully committing a new user continuation and settling its motion', () => {
  const save = workspace.slice(workspace.indexOf('const handleSaveEditedMessage'), workspace.indexOf('const handleCreateBranchAtMessage'));
  assert.match(save, /if \(res\.continuationChanged\)\s*\{\s*await options\.onAfterCommit\?\.\(\)/);
  assert.match(save, /runChatGenerationStream\(\{ mode: 'reply', targetFile: activeChatFile/);
  const select = workspace.slice(workspace.indexOf('const handleSwipeMessage'), workspace.indexOf('const handleDeleteMessage'));
  assert.doesNotMatch(select, /runChatGenerationStream/);
});