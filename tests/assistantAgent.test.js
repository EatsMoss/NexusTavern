import test from 'node:test';
import assert from 'node:assert/strict';
import { createToolRegistry } from '../src/core/tools/registry.js';
import {
  ASSISTANT_AVATAR_ID,
  isAssistantAvatar,
  normalizeAgentActivity,
} from '../src/core/assistant/assistantContracts.js';
import {
  createNewCharacterChat,
  appendChatMessage,
  getChatWindow,
  patchChatMessage,
} from '../server/services/chatStore.js';
import { attachAssistantAgentRuntime } from '../server/services/assistantAgentRuntime.js';

test('Assistant virtual chat storage creates empty chat and persists agentActivity', async () => {
  assert.equal(isAssistantAvatar(ASSISTANT_AVATAR_ID), true);
  assert.equal(isAssistantAvatar('SomeCharacter.png'), false);

  const created = await createNewCharacterChat(ASSISTANT_AVATAR_ID);
  assert.ok(created.fileName.endsWith('.jsonl'));

  const initialWindow = getChatWindow(ASSISTANT_AVATAR_ID, { fileName: created.fileName, limit: 20 });
  assert.equal(initialWindow.messages.length, 0);

  const activity = normalizeAgentActivity({
    plan: {
      title: 'Build Deltarune Lorebook',
      steps: [
        { title: 'Clarify scope', status: 'done' },
        { title: 'Research characters', status: 'in_progress' },
      ],
    },
    actions: [
      {
        id: 'act_1',
        tool: 'create_lorebook',
        status: 'success',
        title: 'Created lorebook "Deltarune"',
        summary: '4 entries',
        targetType: 'lorebook',
        targetId: 'Deltarune',
      },
    ],
    questionPrompt: {
      callId: 'call_1',
      intro: 'Before I start:',
      answered: false,
      questions: [
        {
          id: 'scope',
          question: 'Which chapters should be included?',
          options: ['Chapters 1-2', 'All available chapters'],
        },
      ],
    },
  });

  const appended = await appendChatMessage(ASSISTANT_AVATAR_ID, created.fileName, {
    name: 'Assistant',
    is_user: false,
    mes: 'Here are a couple of questions.',
    agent_activity: activity,
  });

  assert.equal(appended.message.agentActivity.plan.steps.length, 2);
  assert.equal(appended.message.agentActivity.questionPrompt.answered, false);

  const patched = await patchChatMessage(ASSISTANT_AVATAR_ID, created.fileName, 0, {
    agent_activity: {
      ...activity,
      questionPrompt: {
        ...activity.questionPrompt,
        answered: true,
        answers: { scope: 'Chapters 1-2' },
      },
    },
  });
  assert.equal(patched.message.agentActivity.questionPrompt.answered, true);
  assert.equal(patched.message.agentActivity.questionPrompt.answers.scope, 'Chapters 1-2');
});

test('attachAssistantAgentRuntime registers tools and executes plan, questions, lorebooks, and settings', async () => {
  const events = [];
  const runtime = {
    registry: createToolRegistry([]),
    handlers: new Map(),
    authorize: async () => {},
  };

  const agent = attachAssistantAgentRuntime(runtime, {
    requestId: 'req_test_1',
    characterAvatar: ASSISTANT_AVATAR_ID,
    onEvent: (evt) => events.push(evt),
    webSearchService: {
      search: async ({ query }) => ({
        status: 'success',
        query,
        results: [{ title: 'Deltarune', url: 'https://en.wikipedia.org/wiki/Deltarune', snippet: 'RPG by Toby Fox' }],
      }),
    },
  });

  assert.ok(agent);
  const names = runtime.registry.list().map((d) => d.name);
  assert.ok(names.includes('ask_user_questions'));
  assert.ok(names.includes('update_agent_plan'));
  assert.ok(names.includes('search_web'));
  assert.ok(names.includes('fetch_web_content'));
  assert.ok(names.includes('create_lorebook'));
  assert.ok(names.includes('upsert_lorebook_entries'));
  assert.ok(names.includes('update_app_settings'));

  // Plan update
  const planRes = await runtime.handlers.get('update_agent_plan')(
    { title: 'Lorebook Plan', steps: [{ title: 'Gather facts', status: 'in_progress' }] },
    { callId: 'c_plan' },
  );
  assert.equal(planRes.status, 'success');
  assert.equal(agent.getActivity().plan.title, 'Lorebook Plan');

  // Create lorebook + upsert entry
  const createRes = await runtime.handlers.get('create_lorebook')(
    {
      name: 'Agent Test World',
      entries: [{ title: 'Kris', keys: ['Kris'], content: 'Human protagonist.' }],
    },
    { callId: 'c_create' },
  );
  assert.equal(createRes.status, 'success');
  assert.equal(createRes.entriesCount, 1);

  const upsertRes = await runtime.handlers.get('upsert_lorebook_entries')(
    {
      name: createRes.name,
      entries: [{ title: 'Susie', keys: ['Susie'], content: 'Monster classmate.' }],
    },
    { callId: 'c_upsert' },
  );
  assert.equal(upsertRes.status, 'success');
  assert.equal(upsertRes.totalEntries, 2);

  // Settings read + update
  const settingsBefore = await runtime.handlers.get('get_app_settings')({}, { callId: 'c_get_cfg' });
  assert.equal(settingsBefore.status, 'success');
  assert.ok(Array.isArray(settingsBefore.availableThemes));

  const settingsUpdate = await runtime.handlers.get('update_app_settings')(
    { fontSize: 16, showMessageTimer: true },
    { callId: 'c_set_cfg' },
  );
  assert.equal(settingsUpdate.status, 'success');

  // Ask user questions triggers clean pause
  const askRes = await runtime.handlers.get('ask_user_questions')(
    {
      intro: 'Need one quick detail:',
      questions: [{ id: 'tone', question: 'Lore style?', options: ['Concise', 'Detailed'] }],
    },
    { callId: 'c_ask' },
  );
  assert.equal(askRes.stopExecution, true);
  assert.equal(runtime.stopAfterTools([{ output: askRes }]), true);
  assert.equal(agent.getActivity().questionPrompt.questions.length, 1);
  assert.ok(events.some((e) => e.type === 'agent_event' && e.kind === 'questions'));
});
