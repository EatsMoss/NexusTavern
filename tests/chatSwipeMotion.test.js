import { it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const viewport = fs.readFileSync(new URL('../src/features/chat/ChatViewport.jsx', import.meta.url), 'utf8');
const workspace = ['useChatMessageMutations.js', 'useChatAttachments.js', 'useChatWindow.js'].map((file) => fs.readFileSync(new URL(`../src/features/chat/${file}`, import.meta.url), 'utf8')).join('\n');
const styles = fs.readFileSync(new URL('../src/features/chat/ChatViewport.css', import.meta.url), 'utf8');
const messageCard = fs.readFileSync(new URL('../src/ui/organisms/ChatMessageCard/ChatMessageCard.jsx', import.meta.url), 'utf8');

it('pins scroll to the final bottom after branch glide unless the reader detached or changed containers', () => {
  const start = viewport.indexOf('branchSettleTimerRef.current = setTimeout(() => {');
  const body = viewport.slice(start + 'branchSettleTimerRef.current = setTimeout(() => {'.length,
    viewport.indexOf('}, 320);', start));
  const el = { scrollTop: 100, scrollHeight: 2400, clientHeight: 600 };
  const pinned = { current: true };
  const stream = { current: el };
  const track = { current: { style: { transition: 'transform 300ms', transform: 'translate3d(0, 0, 0)' } } };
  const sliding = { current: true };
  const finish = vm.runInNewContext(`() => { ${body} }`, {
    el,
    streamTrackRef: track,
    branchSlidingRef: sliding,
    resolvedStreamRef: stream,
    isPinnedToBottomRef: pinned,
    applyProgrammaticScrollToBottom: (target) => { target.scrollTop = target.scrollHeight - target.clientHeight; },
  });
  finish();
  assert.equal(el.scrollTop, 1800);
  assert.equal(sliding.current, false);
  assert.equal(track.current.style.transform, '');
  el.scrollTop = 500;
  pinned.current = false;
  finish();
  assert.equal(el.scrollTop, 500, 'Manual upward scroll must be respected');
  pinned.current = true;
  stream.current = {};
  finish();
  assert.equal(el.scrollTop, 500, 'An old animation must not scroll another chat container');
});

it('keeps the message card mounted when swipe continuations change its last-message status', () => {
  const slots = viewport.slice(viewport.indexOf('const isBranchAnchor ='), viewport.indexOf('<ScrollIndicator'));
  assert.doesNotMatch(slots, /return isLast \?/);
  assert.equal((slots.match(/\{cardElement\}/g) || []).length, 1);
  assert.match(viewport, /const isLatest = isLast && !chatMetaStats.hasMoreNewer/);
  assert.match(viewport, /variant=\{isLatest \? 'last-message' : 'message'\}/);
  assert.match(viewport, /intensity=\{isLatest \? shaderIntensity : 0\}/);
  assert.match(viewport, /renderMessageSurface=\{renderMessageSurface\}/);
  assert.match(slots, /ref=\{isLast \? undefined : registerSlotNode\}/);
  const shaderStyles = fs.readFileSync(new URL('../src/ui/atoms/PearlescentShader/PearlescentShader.css', import.meta.url), 'utf8');
  assert.match(shaderStyles, /\.bb-pearl-shader--message > \.bb-pearl-shader__content\s*\{\s*display: contents;/);
});

it('anchors message content rather than a date separator that moves during prepend', () => {
  const start = viewport.indexOf('function getMessageReadingOffset(');
  const end = viewport.indexOf('export function ChatViewport(', start);
  const offset = vm.runInNewContext(`${viewport.slice(start, end)}\ngetMessageReadingOffset;`);
  const message = { getBoundingClientRect: () => ({ top: 140 }) };
  const slot = { offsetTop: 50, querySelector: () => message };
  const track = { getBoundingClientRect: () => ({ top: 50 }) };
  assert.equal(offset(slot, track), 90, 'The initial day separator sits above the message');
  message.getBoundingClientRect = () => ({ top: 4200 });
  assert.equal(offset(slot, track), 4150, 'Removing the leading separator is included in the content delta');
  assert.equal(offset(null, track), null);
  assert.equal(offset({ offsetTop: 80, querySelector: () => null }, track), 80);
  assert.match(viewport, /anchorPrevOffsetTop: getMessageReadingOffset\(firstSlotEl, trackEl\)/);
  assert.match(viewport, /const anchorNextOffsetTop = getMessageReadingOffset\(anchorSlotEl, trackEl\)/);
  assert.match(viewport, /swipeReadingAnchorRef.current = \{ index, top: message\?\.getBoundingClientRect\(\).top/);
  assert.match(viewport, /const delta = message && anchor.top !== undefined \? message.getBoundingClientRect\(\).top - anchor.top/);
});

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
  assert.match(viewport, /onSwipe=\{normalizedMessage\.plugin \? onSwipeMessage : \(isLast \|\| normalizedMessage\.isUser \|\| normalizedMessage\.index > 0\) \? handleSwipeWithMotion/);
  assert.match(viewport, /onGenerateSwipe=\{normalizedMessage\.plugin \? onGenerateSwipe : \(\(isLast && !chatMetaStats\.hasMoreNewer\) \|\| \(!normalizedMessage\.isUser && normalizedMessage\.index > 0\)\) \? handleGenerateSwipeWithMotion/);
  assert.match(viewport, /onSaveEdit=\{!normalizedMessage\.plugin && hasActions \? handleSaveEditWithMotion/);
  assert.match(viewport, /captureBranchSlideAnchor\(message\.index\)/);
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
    assert.deepEqual(events, [
      [response.totalMessages === 5 && !response.hasMoreNewer ? 'glide' : 'reading', 4],
      ['enter', null], ['exit', null],
    ]);
    const delayCount = delays.length;
    await selection.onAfterCommit();
    assert.equal(delays.length, delayCount, 'Existing swipe selection must not wait for an animation timeout');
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
  const delayCount = delays.length;
  await bottomSelection.onAfterCommit();
  assert.equal(delays.length, delayCount, 'Bottom anchoring must not add a selection timeout');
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
  const save = workspace.slice(workspace.indexOf('const handleSaveEditedMessage'), workspace.indexOf('const handleDeleteSwipe'));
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
  const apply = workspace.slice(workspace.indexOf('const applySwipeContinuationWindow'), workspace.indexOf('const handleSwipeMessage'));
  assert.doesNotMatch(apply, /scrollToChatBottom/);
  assert.match(apply, /prev\.filter\(\(item\) => item\.index < anchorIndex\)/);
  assert.match(workspace, /afterIndex: endIndex/);
  assert.match(viewport, /el\.scrollTop = slot \? el\.scrollTop \+ delta : anchor\.scrollTop/);
});

it('starts a reply only after successfully committing a new user continuation and settling its motion', () => {
  const save = workspace.slice(workspace.indexOf('const handleSaveEditedMessage'), workspace.indexOf('const handleDeleteSwipe'));
  assert.match(save, /if \(res\.continuationChanged\)\s*\{\s*await options\.onAfterCommit\?\.\(\)/);
  assert.match(save, /runChatGenerationStream\(\{ mode: 'reply', targetFile: activeChatFile/);
  const select = workspace.slice(workspace.indexOf('const handleSwipeMessage'), workspace.indexOf('const handleDeleteMessage'));
  assert.doesNotMatch(select, /runChatGenerationStream/);
});