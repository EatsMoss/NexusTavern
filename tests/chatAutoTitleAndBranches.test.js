import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractAutoChatTitle,
  sanitizeAutoChatTitle,
  shouldRequestAutoChatTitle,
  createChatTitleStreamFilter,
} from '../src/core/chats/chatAutoTitle.js';
import {
  collectChatBranchesIndex,
  normalizeBranchesIndex,
} from '../src/core/chats/chatCheckpoints.js';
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

test('shouldRequestAutoChatTitle only enables on first AI reply without an existing title', () => {
  const greeting = { is_user: false, mes: 'Welcome!' };
  const userMsg = { is_user: true, mes: 'Hi!' };
  const firstAiReply = { is_user: false, mes: 'Hello there!' };

  assert.equal(
    shouldRequestAutoChatTitle({
      persist: true,
      mode: 'reply',
      header: { chat_metadata: {} },
      messages: [greeting, userMsg],
    }),
    true,
  );

  assert.equal(
    shouldRequestAutoChatTitle({
      persist: true,
      mode: 'reply',
      header: { chat_metadata: { intro_title: 'Tavern Intro' } },
      messages: [greeting, userMsg],
    }),
    false,
  );

  assert.equal(
    shouldRequestAutoChatTitle({
      persist: true,
      mode: 'reply',
      header: { chat_metadata: {} },
      messages: [greeting, userMsg, firstAiReply],
    }),
    false,
  );

  assert.equal(
    shouldRequestAutoChatTitle({
      persist: true,
      mode: 'swipe',
      header: { chat_metadata: {} },
      messages: [greeting, userMsg],
    }),
    false,
  );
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
        { send_date: 'Jan 1, 2027 9:55pm', extra: { nexustavern: { continuation: 'ref_old_branch' } } },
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
  assert.deepEqual(branches[0].path, [{ index: 1, swipeId: 0 }]);
  assert.match(branches[0].preview, /hidden library/);

  const normalized = normalizeBranchesIndex(branches);
  assert.equal(normalized.length, 1);
  assert.equal(normalized[0].id, branches[0].id);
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
  assert.match(second.title, /^Story · /);
  assert.equal(resolveChatDisplayTitle(first.rootNode), 'The Moonlit Rooftop');
});
