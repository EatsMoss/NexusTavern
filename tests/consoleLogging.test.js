import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractRespondedModelFromPayload,
  readUpstreamSseBody,
} from '../server/services/llmProviderAdapters.js';
import {
  recordConsoleLog,
  updateConsoleLog,
  subscribeConsoleLogs,
  extractWireSamplersForLog,
  buildSamplerEntriesForLog,
  resolveStreamingLogState,
  getConsoleLogsSnapshot,
} from '../server/services/consoleLogger.js';
import {
  formatEntryForClipboard,
  matchesConsoleQuery,
} from '../src/ui/organisms/ConsoleDrawer/consoleFormatters.js';

function createSseResponse(chunks = [], headersObj = {}) {
  const encoder = new TextEncoder();
  let idx = 0;
  const stream = new ReadableStream({
    pull(controller) {
      if (idx >= chunks.length) {
        controller.close();
        return;
      }
      controller.enqueue(encoder.encode(chunks[idx]));
      idx += 1;
    },
  });
  return {
    headers: {
      get(key) {
        return headersObj[String(key).toLowerCase()] ?? null;
      },
    },
    body: stream,
  };
}

test('consoleLogging — responded model extraction, live prompt updates & clipboard formatting', async (t) => {
  await t.test('extractRespondedModelFromPayload detects OpenAI, Anthropic, Gemini & Groq models', () => {
    assert.equal(extractRespondedModelFromPayload({ model: 'gpt-4o-2024-11-20' }), 'gpt-4o-2024-11-20');
    assert.equal(extractRespondedModelFromPayload({ modelVersion: 'gemini-2.5-pro-002' }), 'gemini-2.5-pro-002');
    assert.equal(
      extractRespondedModelFromPayload({
        type: 'message_start',
        message: { model: 'claude-3-7-sonnet-20250219' },
      }),
      'claude-3-7-sonnet-20250219',
    );
    assert.equal(
      extractRespondedModelFromPayload({ x_groq: { model: 'llama-3.3-70b-versatile' } }),
      'llama-3.3-70b-versatile',
    );
  });

  await t.test('readUpstreamSseBody notifies onModelDetected live from SSE chunks', async () => {
    const detected = [];
    let text = '';
    const splitter = {
      push: (chunk) => {
        text += chunk;
      },
      finish: () => {},
    };
    const res = createSseResponse([
      'data: {"id":"1","model":"anthropic/claude-sonnet-4","choices":[{"delta":{"content":"Hello"}}]}\n\n',
      'data: {"id":"1","model":"anthropic/claude-sonnet-4","choices":[{"delta":{"content":" world"}}]}\n\n',
      'data: [DONE]\n\n',
    ]);
    const outcome = await readUpstreamSseBody({
      res,
      protocol: 'openai',
      emitReasoning: () => {},
      inlineSplitter: splitter,
      onModelDetected: (m) => detected.push(m),
    });

    assert.equal(text, 'Hello world');
    assert.equal(outcome.respondedModel, 'anthropic/claude-sonnet-4');
    assert.deepEqual(detected, ['anthropic/claude-sonnet-4']);
  });

  await t.test('recordConsoleLog + updateConsoleLog emit live SSE entry and update events', () => {
    const events = [];
    const unsubscribe = subscribeConsoleLogs((evt) => events.push(evt));
    const entry = recordConsoleLog({
      category: 'prompt',
      level: 'info',
      scope: 'LLM Request',
      title: 'Generating REPLY via Proxy -> gpt-4o',
      badges: [{ label: 'IN PROGRESS', tone: 'accent' }],
      details: {
        requestedModel: 'gpt-4o',
        respondedModel: null,
        streaming: resolveStreamingLogState({
          clientStream: true,
          upstreamStream: true,
          status: 'in_progress',
        }),
        wireSamplers: extractWireSamplersForLog({
          model: 'gpt-4o',
          stream: true,
          temperature: 0.85,
          generationConfig: { maxOutputTokens: 2048, topP: 0.95 },
        }),
      },
      silentTerminal: true,
    });

    assert.equal(entry.details.streaming.statusText, 'streaming request in progress...');
    assert.equal(entry.details.wireSamplers.maxOutputTokens, 2048);

    const updated = updateConsoleLog(entry.id, {
      badges: [{ label: 'FINISHED', tone: 'ok' }],
      detailsPatch: {
        respondedModel: 'gpt-4o-2024-11-20',
        streaming: resolveStreamingLogState({
          clientStream: true,
          upstreamStream: true,
          status: 'finished',
        }),
      },
    });

    unsubscribe();

    assert.equal(updated.details.respondedModel, 'gpt-4o-2024-11-20');
    assert.equal(updated.details.streaming.statusText, 'streaming request finished');
    assert.equal(events.length, 2);
    assert.equal(events[0].type, 'entry');
    assert.equal(events[1].type, 'update');
    assert.equal(events[1].entry.details.respondedModel, 'gpt-4o-2024-11-20');

    const snapshot = getConsoleLogsSnapshot({ afterSeq: entry.seq - 1 });
    const stored = snapshot.entries.find((e) => e.id === entry.id);
    assert.equal(stored.details.respondedModel, 'gpt-4o-2024-11-20');
  });

  await t.test('buildSamplerEntriesForLog, formatEntryForClipboard & matchesConsoleQuery include models, samplers and streaming footer', () => {
    const pairs = buildSamplerEntriesForLog(
      { temperature: 0.7, maxOutputTokens: 1024, stream: false },
      { max_tokens: 1024, top_p: 0.95, top_k: 40 },
    );
    const map = Object.fromEntries(pairs);
    assert.equal(map.temperature, 0.7);
    assert.equal(map.maxOutputTokens, 1024);
    assert.equal(map.top_p, 0.95);
    assert.equal(map.top_k, 40);
    assert.equal('max_tokens' in map, false);

    const samplePrompt = {
      id: 'log_test_1',
      timestamp: '2026-12-02T10:00:00.000Z',
      category: 'prompt',
      level: 'info',
      scope: 'LLM Request',
      title: 'Generating REPLY',
      badges: [{ label: 'STREAM: OFF (NO-SSE)', tone: 'warn' }],
      details: {
        endpoint: 'https://api.example/v1/chat/completions',
        protocol: 'openai',
        character: 'Elowen',
        user: 'Alden',
        presetName: 'Default',
        requestedModel: 'claude-sonnet-4',
        respondedModel: 'claude-sonnet-4-20250514',
        streaming: resolveStreamingLogState({
          clientStream: false,
          upstreamStream: false,
          status: 'finished',
        }),
        wireSamplers: { temperature: 0.8, max_tokens: 2048 },
        compiledSamplers: { use_sysprompt: true },
        totalTokens: 120,
        messages: [{ index: 0, role: 'user', content: 'Hello', tokens: 2, chars: 5 }],
      },
    };

    assert.equal(matchesConsoleQuery(samplePrompt, 'claude-sonnet-4-20250514'), true);
    assert.equal(matchesConsoleQuery(samplePrompt, 'off (no sse)'), true);

    const text = formatEntryForClipboard(samplePrompt);
    assert.match(text, /Requested model: claude-sonnet-4/);
    assert.match(text, /Responded model: claude-sonnet-4-20250514/);
    assert.match(text, /temperature: 0\.8/);
    assert.match(text, /max_tokens: 2048/);
    assert.match(text, /System Prompt: On \(Native API system\)/);
    assert.match(text, /Streaming: Off \(No SSE\)/);
    assert.match(text, /streaming request finished/);
  });
});
