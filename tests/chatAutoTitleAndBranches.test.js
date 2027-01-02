import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractAutoChatTitle,
  extractAutoStartSummary,
  sanitizeAutoChatTitle,
  shouldRequestAutoChatTitle,
  evaluateAutoChatTitlePlan,
  normalizeAutoTitleConfig,
  createChatTitleStreamFilter,
} from '../src/core/chats/chatAutoTitle.js';
import {
  collectChatBranchesIndex,
  normalizeBranchesIndex,
  writeSwipeCheckpoint,
} from '../src/core/chats/chatCheckpoints.js';
import {
  buildExtensionInjectedPrompts,
  buildExtensionPromptConfigPatch,
  AUTO_TITLE_INSTRUCTION_PROMPT_ID,
  AUTO_TITLE_NUDGE_PROMPT_ID,
} from '../src/core/presets/promptGroupsModel.js';
import {
  buildTimelineForest,
  formatFriendlyChatBaseTitle,
  resolveChatDisplayTitle,
} from '../src/core/chats/timelineForest.js';

test('extractAutoChatTitle strips trailing <chat_title> tag and sanitizes title', () => {
  const raw = 'She leaned across the oak table and smiled.\n<chat_title>"Midnight at the Tavern"</chat_title>';
  const { title, cleanText } = extractAutoChatTitle(raw);
  assert.equal(title, 'Midnight at the Tavern');
  assert.equal(cleanText, 'She leaned across the oak table and smiled.');
});

test('extractAutoChatTitle preserves Russian/Unicode titles and strips unclosed trailing tags', () => {
  const ok = extractAutoChatTitle('Привет! Как дела?\n<chat_title>Встреча в таверне</chat_title>');
  assert.equal(ok.title, 'Встреча в таверне');
  assert.equal(ok.cleanText, 'Привет! Как дела?');

  const truncated = extractAutoChatTitle('Story text here.\n<chat_title>Cut off mid');
  assert.equal(truncated.title, '');
  assert.equal(truncated.cleanText, 'Story text here.');
});

test('sanitizeAutoChatTitle caps length and strips HTML/markdown noise', () => {
  assert.equal(sanitizeAutoChatTitle('**The Dark Forest**'), 'The Dark Forest');
  assert.equal(sanitizeAutoChatTitle('   '), '');
  assert.equal(sanitizeAutoChatTitle('a'.repeat(120)).length, 80);
});

test('createChatTitleStreamFilter hides split <chat_title> tags while passing normal text immediately', () => {
  const filter = createChatTitleStreamFilter();
  const chunks = [
    'Hello ',
    'world! ',
    '<b>Bold</b>\n',
    '<chat_',
    'title>Secret ',
    'Story</chat',
    '_title>',
  ];
  let out = '';
  for (const ch of chunks) {
    out += filter.push(ch);
  }
  out += filter.flush();
  assert.equal(out, 'Hello world! <b>Bold</b>\n');
});

test('evaluateAutoChatTitlePlan delays first title to 4th AI reply (excluding intro), except Assistant cards', () => {
  const greeting = { is_user: false, mes: 'Welcome!' };
  const userMsg = { is_user: true, mes: 'Hi!' };
  const aiMsg = { is_user: false, mes: 'Reply' };

  // 1st AI reply on regular card -> does not trigger yet, but includes static instruction
  const turn1 = evaluateAutoChatTitlePlan({
    persist: true,
    mode: 'reply',
    header: { chat_metadata: {} },
    messages: [greeting, userMsg],
    charName: 'Seraphina',
  });
  assert.equal(turn1.shouldTriggerRename, false);
  assert.equal(turn1.shouldIncludeInstruction, true);

  // 1st AI reply on card with "assistant" in name -> triggers immediately!
  const assistantTurn1 = evaluateAutoChatTitlePlan({
    persist: true,
    mode: 'reply',
    header: { chat_metadata: {} },
    messages: [greeting, userMsg],
    charName: 'Coding Assistant Pro',
  });
  assert.equal(assistantTurn1.shouldTriggerRename, true);
  assert.equal(assistantTurn1.reason, 'initial');

  // 4th AI reply on regular card (3 prior non-intro AI replies) -> triggers!
  const turn4 = evaluateAutoChatTitlePlan({
    persist: true,
    mode: 'reply',
    header: { chat_metadata: {} },
    messages: [greeting, userMsg, aiMsg, userMsg, aiMsg, userMsg, aiMsg, userMsg],
    charName: 'Seraphina',
  });
  assert.equal(turn4.shouldTriggerRename, true);
  assert.equal(turn4.nextAiReplyCount, 4);

  // Intro-named chat IS still eligible for initial & periodic renaming
  const introTurn4 = evaluateAutoChatTitlePlan({
    persist: true,
    mode: 'reply',
    header: { chat_metadata: { intro_title: 'Tavern Intro', chat_title: 'Tavern Intro' } },
    messages: [greeting, userMsg, aiMsg, userMsg, aiMsg, userMsg, aiMsg, userMsg],
    charName: 'Seraphina',
  });
  assert.equal(introTurn4.shouldTriggerRename, true);
  assert.equal(introTurn4.reason, 'intro_initial');

  // Manually renamed chat is completely locked: no instruction AND no nudge
  const manualLocked = evaluateAutoChatTitlePlan({
    persist: true,
    mode: 'reply',
    header: { chat_metadata: { chat_title: 'My Custom Title', chat_title_source: 'manual' } },
    messages: [greeting, userMsg, aiMsg, userMsg, aiMsg, userMsg, aiMsg, userMsg],
    charName: 'Seraphina',
  });
  assert.equal(manualLocked.isManualLocked, true);
  assert.equal(manualLocked.shouldIncludeInstruction, false);
  assert.equal(manualLocked.shouldTriggerRename, false);

  // Swipe mode never triggers
  assert.equal(
    shouldRequestAutoChatTitle({
      persist: true,
      mode: 'swipe',
      header: { chat_metadata: {} },
      messages: [greeting, userMsg, aiMsg, userMsg, aiMsg, userMsg, aiMsg, userMsg],
    }),
    false,
  );
});

test('evaluateAutoChatTitlePlan names legacy date-only chats once and updates periodically every N AI replies', () => {
  const greeting = { is_user: false, mes: 'Welcome!' };
  const userMsg = { is_user: true, mes: 'Hi!' };
  const aiMsg = { is_user: false, mes: 'Reply' };

  // Legacy date-only chat with 6 prior AI replies -> triggers once (reason: date_chat)
  const longHistory = [greeting];
  for (let i = 0; i < 6; i += 1) longHistory.push(userMsg, aiMsg);
  longHistory.push(userMsg);

  const dateChatPlan = evaluateAutoChatTitlePlan({
    persist: true,
    mode: 'reply',
    header: { chat_metadata: {} },
    messages: longHistory,
    charName: 'Seraphina',
  });
  assert.equal(dateChatPlan.shouldTriggerRename, true);
  assert.equal(dateChatPlan.reason, 'date_chat');

  // Periodic update after 20 AI replies since last auto-title
  const twentyFourHistory = [greeting];
  for (let i = 0; i < 23; i += 1) twentyFourHistory.push(userMsg, aiMsg);
  twentyFourHistory.push(userMsg);

  const periodicPlan = evaluateAutoChatTitlePlan({
    persist: true,
    mode: 'reply',
    header: {
      chat_metadata: {
        chat_title: 'Opening Arc',
        auto_title_generated: true,
        chat_title_source: 'auto',
        auto_title_last_ai_count: 4,
      },
    },
    messages: twentyFourHistory,
    charName: 'Seraphina',
  });
  assert.equal(periodicPlan.shouldTriggerRename, true);
  assert.equal(periodicPlan.reason, 'periodic');
  assert.equal(periodicPlan.nextAiReplyCount, 24);

  // Disabled plugin sends neither instruction nor nudge
  const disabledPlan = evaluateAutoChatTitlePlan({
    persist: true,
    mode: 'reply',
    header: { chat_metadata: {} },
    messages: longHistory,
    config: { enabled: false },
  });
  assert.equal(disabledPlan.shouldIncludeInstruction, false);
  assert.equal(disabledPlan.shouldTriggerRename, false);
});

test('evaluateAutoChatTitlePlan names active branches and checkpoints on their 4th AI reply', () => {
  const greeting = { is_user: false, mes: 'Welcome!' };
  const userMsg = { is_user: true, mes: 'Action' };
  const aiMsg = { is_user: false, mes: 'Outcome' };

  const forkMsg = {
    name: 'Hero',
    is_user: true,
    mes: 'Branch path',
    swipes: ['Main path', 'Branch path'],
    swipe_id: 1,
    swipe_info: [
      { send_date: 'Jan 1', extra: { nexustavern: { continuation: 'ref_main' } } },
      { send_date: 'Jan 2', extra: {} },
    ],
  };

  // 3 AI replies after fork -> upcoming is 4th AI reply in branch!
  const branchMessages = [greeting, forkMsg, aiMsg, userMsg, aiMsg, userMsg, aiMsg, userMsg];
  const branchPlan = evaluateAutoChatTitlePlan({
    persist: true,
    mode: 'reply',
    header: { chat_metadata: { chat_title: 'Main Story', chat_title_source: 'manual' } },
    messages: branchMessages,
    charName: 'Seraphina',
  });
  assert.equal(branchPlan.target, 'branch');
  assert.equal(branchPlan.shouldTriggerRename, true);
  assert.equal(branchPlan.reason, 'branch_initial');
  assert.equal(branchPlan.forkIndex, 1);
  assert.equal(branchPlan.forkSwipeId, 1);

  // Active checkpoint with default label -> triggers on 4th AI reply after checkpoint
  const cpMsg = { name: 'Seraphina', is_user: false, mes: 'Before the gate', swipes: ['Before the gate'], swipe_id: 0 };
  writeSwipeCheckpoint(cpMsg, 0, { id: 'cp_1', label: 'Checkpoint #2', kind: 'manual', createdAt: 1000 });
  const cpMessages = [greeting, cpMsg, userMsg, aiMsg, userMsg, aiMsg, userMsg, aiMsg, userMsg];
  const cpPlan = evaluateAutoChatTitlePlan({
    persist: true,
    mode: 'reply',
    header: { chat_metadata: {} },
    messages: cpMessages,
    charName: 'Seraphina',
  });
  assert.equal(cpPlan.target, 'checkpoint');
  assert.equal(cpPlan.shouldTriggerRename, true);
  assert.equal(cpPlan.reason, 'checkpoint_initial');
  assert.equal(cpPlan.checkpointId, 'cp_1');
});

test('Prompt Manager exposes Chat Auto-Title rules & nudge prompts and maps edits back to config', () => {
  const defaultCfg = normalizeAutoTitleConfig({ enabled: true });
  const entries = buildExtensionInjectedPrompts({ autoTitleConfig: defaultCfg });
  const instr = entries.find((e) => e.id === AUTO_TITLE_INSTRUCTION_PROMPT_ID);
  const nudge = entries.find((e) => e.id === AUTO_TITLE_NUDGE_PROMPT_ID);
  assert.ok(instr);
  assert.ok(nudge);
  assert.equal(instr.slotAnchor, 'before_chat_history');
  assert.equal(nudge.slotAnchor, 'after_all');

  // When instruction is moved to after_all, nudge is omitted
  const afterAllEntries = buildExtensionInjectedPrompts({
    autoTitleConfig: { ...defaultCfg, instructionPosition: 'after_all' },
  });
  assert.ok(afterAllEntries.find((e) => e.id === AUTO_TITLE_INSTRUCTION_PROMPT_ID));
  assert.equal(afterAllEntries.find((e) => e.id === AUTO_TITLE_NUDGE_PROMPT_ID), undefined);

  // Config patch round-trip for depth placement
  const patch = buildExtensionPromptConfigPatch({
    ...instr.prompt,
    injection_position: 1,
    injection_depth: 6,
    content: 'Custom title rules',
  });
  assert.equal(patch.extensionId, 'auto-title');
  assert.equal(patch.patch.instructionPosition, 'depth');
  assert.equal(patch.patch.instructionDepth, 6);
  assert.equal(patch.patch.instructionPrompt, 'Custom title rules');
});

test('collectChatBranchesIndex discovers inactive swipe continuations with exact return paths', async () => {
  const continuations = new Map([
    [
      'ref_old_branch',
      [
        { name: 'Hero', is_user: true, mes: 'I took the left door.' },
        { name: 'Aura', is_user: false, mes: 'A hidden library opens before you.', send_date: 'Jan 1, 2027 10:00pm' },
      ],
    ],
  ]);

  const messages = [
    { name: 'Aura', is_user: false, mes: 'Greeting', swipes: ['Greeting'], swipe_id: 0 },
    {
      name: 'Hero',
      is_user: true,
      mes: 'Right door instead',
      swipes: ['Left door', 'Right door instead'],
      swipe_id: 1,
      swipe_info: [
        { send_date: 'Jan 1, 2027 9:55pm', extra: { nexustavern: { continuation: 'ref_old_branch', branchTitle: 'The Hidden Library' } } },
        { send_date: 'Jan 1, 2027 10:05pm', extra: {} },
      ],
    },
  ];

  const branches = await collectChatBranchesIndex(messages, {
    loadContinuation: async (ref) => continuations.get(ref) || [],
  });

  assert.equal(branches.length, 1);
  assert.equal(branches[0].forkMessageIndex, 1);
  assert.equal(branches[0].forkSwipeId, 0);
  assert.equal(branches[0].totalMessages, 4);
  assert.equal(branches[0].title, 'The Hidden Library');
  assert.deepEqual(branches[0].path, [{ index: 1, swipeId: 0 }]);
  assert.match(branches[0].preview, /hidden library/);

  const normalized = normalizeBranchesIndex(branches);
  assert.equal(normalized.length, 1);
  assert.equal(normalized[0].id, branches[0].id);
  assert.equal(normalized[0].title, 'The Hidden Library');
});

test('timelineForest formats friendly titles and prioritizes introTitle over raw timestamps', () => {
  const rawName = 'Aura - 2027-01-01 @22h 01m 35s.jsonl';
  const friendly = formatFriendlyChatBaseTitle(rawName.replace(/\.jsonl$/, ''), rawName);
  assert.match(friendly, /^Story · /);

  const forest = buildTimelineForest([
    {
      fileName: rawName,
      introTitle: 'The Moonlit Rooftop',
      messageCount: 5,
      lastPreview: 'Stars shimmer above.',
      branches: [{ id: 'br_1_0', path: [{ index: 1, swipeId: 0 }], forkMessageIndex: 1, totalMessages: 8 }],
    },
    {
      fileName: 'Aura - 2027-01-02 @10h 00m 00s.jsonl',
      messageCount: 2,
      lastPreview: 'Morning light.',
    },
  ]);

  const first = forest.groups.find((g) => g.rootFile === rawName);
  assert.equal(first.title, 'The Moonlit Rooftop');
  assert.equal(first.introTitle, 'The Moonlit Rooftop');
  assert.equal(first.rootNode.branches.length, 1);

  const second = forest.groups.find((g) => g.rootFile === 'Aura - 2027-01-02 @10h 00m 00s.jsonl');
  assert.equal(second.title.startsWith('Story · '), true);
  assert.equal(resolveChatDisplayTitle(first.rootNode), 'The Moonlit Rooftop');
});

test('extractAutoStartSummary, stream filter, planner, and timelineForest support START plot summaries', () => {
  const raw = 'Rain hammered the stained glass.\n<chat_title>Midnight Spire</chat_title>\n<chat_summary>A runaway mage seeks shelter in an abandoned observatory during a storm.</chat_summary>';
  const summaryRes = extractAutoStartSummary(raw);
  assert.equal(
    summaryRes.summary,
    'A runaway mage seeks shelter in an abandoned observatory during a storm.',
  );
  const titleRes = extractAutoChatTitle(summaryRes.cleanText);
  assert.equal(titleRes.title, 'Midnight Spire');
  assert.equal(titleRes.cleanText, 'Rain hammered the stained glass.');

  // Stream filter suppresses both <chat_title> and <chat_summary>
  const filter = createChatTitleStreamFilter();
  const chunks = [
    'Story text.\n',
    '<chat_sum',
    'mary>Hidden plot summary',
    '</chat_summary>',
    '<chat_title>Title</chat_title>',
  ];
  let out = '';
  for (const ch of chunks) out += filter.push(ch);
  out += filter.flush();
  assert.equal(out, 'Story text.\n');

  // Triggers on 1st AI reply by default, independently of initial title threshold (4)
  const greeting = { is_user: false, mes: 'Welcome!' };
  const userMsg = { is_user: true, mes: 'Let us begin.' };
  const turn1 = evaluateAutoChatTitlePlan({
    persist: true,
    mode: 'reply',
    header: { chat_metadata: {} },
    messages: [greeting, userMsg],
    charName: 'Seraphina',
  });
  assert.equal(turn1.shouldTriggerStartSummary, true);
  assert.equal(turn1.shouldTriggerRename, false);

  // Can be turned off separately
  const summaryOff = evaluateAutoChatTitlePlan({
    persist: true,
    mode: 'reply',
    header: { chat_metadata: {} },
    messages: [greeting, userMsg],
    charName: 'Seraphina',
    config: { startSummaryEnabled: false },
  });
  assert.equal(summaryOff.shouldTriggerStartSummary, false);

  // timelineForest prefers startSummary over raw firstPreview for group.startPreview
  const forest = buildTimelineForest([
    {
      fileName: 'Aura - 2027-01-01 @22h 01m 35s.jsonl',
      firstPreview: 'Raw greeting text...',
      startSummary: 'Two rivals strike an uneasy truce in a flooded tavern.',
      messageCount: 3,
      lastPreview: 'Latest reply.',
    },
  ]);
  assert.equal(
    forest.groups[0].startSummary,
    'Two rivals strike an uneasy truce in a flooded tavern.',
  );
  assert.equal(
    forest.groups[0].startPreview,
    'Two rivals strike an uneasy truce in a flooded tavern.',
  );
});
