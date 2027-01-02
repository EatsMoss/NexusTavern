import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  REGEX_PLACEMENT,
  applyRegexBatch,
  normalizeRegexScript,
} from '../src/core/regex/regexEngine.js';
import {
  executeRegexBatchOnBackend,
  debugRegexOnBackend,
  shutdownRegexWorker,
} from '../server/services/regexBackendRunner.js';

after(() => {
  shutdownRegexWorker();
});

describe('Backend regex execution (worker_threads + depth + timeout)', () => {
  it('preserves runOnBackend flag in normalizeRegexScript', () => {
    const def = normalizeRegexScript({ findRegex: '/foo/g' });
    assert.equal(def.runOnBackend, false);

    const enabled = normalizeRegexScript({ findRegex: '/foo/g', runOnBackend: true });
    assert.equal(enabled.runOnBackend, true);
  });

  it('executes mass-wide batch regexes with automatic depth calculation on backend worker', async () => {
    const script = normalizeRegexScript({
      scriptName: 'Hide old status blocks',
      findRegex: '/<status>[\\s\\S]*?<\\/status>/g',
      replaceString: '',
      placement: [REGEX_PLACEMENT.AI_OUTPUT],
      markdownOnly: true,
      minDepth: 1,
      runOnBackend: true,
    });

    // 4 messages: depths auto-computed as 3, 2, 1, 0 (0 = latest)
    const messages = [
      { id: 'm0', text: 'Turn 0 <status>HP 50</status>', isUser: false },
      { id: 'm1', text: 'User turn <status>keep</status>', isUser: true },
      { id: 'm2', text: 'Turn 2 <status>HP 80</status>', isUser: false },
      { id: 'm3', text: 'Latest <status>HP 100</status>', isUser: false },
    ];

    const res = await executeRegexBatchOnBackend({
      messages,
      scripts: [script],
      isMarkdown: true,
    });

    assert.equal(res.executedOn, 'backend');
    assert.equal(res.results.length, 4);
    assert.equal(res.results[0].depth, 3);
    assert.equal(res.results[0].text, 'Turn 0 ');
    assert.equal(res.results[0].changed, true);

    // User message should not be modified by AI_OUTPUT rule
    assert.equal(res.results[1].depth, 2);
    assert.equal(res.results[1].text, 'User turn <status>keep</status>');
    assert.equal(res.results[1].changed, false);

    assert.equal(res.results[2].depth, 1);
    assert.equal(res.results[2].text, 'Turn 2 ');
    assert.equal(res.results[2].changed, true);

    // Latest message (depth 0) is below minDepth: 1 so status stays intact
    assert.equal(res.results[3].depth, 0);
    assert.equal(res.results[3].text, 'Latest <status>HP 100</status>');
    assert.equal(res.results[3].changed, false);
  });

  it('supports explicit depth & reasoning fields in applyRegexBatch', () => {
    const scripts = [
      normalizeRegexScript({
        findRegex: '/secret/gi',
        replaceString: '[REDACTED]',
        placement: [REGEX_PLACEMENT.REASONING],
        markdownOnly: true,
        maxDepth: 2,
      }),
    ];

    const out = applyRegexBatch(
      [
        { id: 'a', text: 'Visible', reasoning: 'My secret plan', depth: 1 },
        { id: 'b', text: 'Visible', reasoning: 'Old secret plan', depth: 5 },
      ],
      scripts,
      { isMarkdown: true },
    );

    assert.equal(out[0].reasoning, 'My [REDACTED] plan');
    assert.equal(out[0].changed, true);
    assert.equal(out[1].reasoning, 'Old secret plan');
    assert.equal(out[1].changed, false);
  });

  it('debugs a pattern on backend worker with depth eligibility', async () => {
    const script = normalizeRegexScript({
      findRegex: '/\\{\\{char\\}\\}/g',
      replaceString: 'Hero',
      placement: [REGEX_PLACEMENT.AI_OUTPUT],
      markdownOnly: true,
      minDepth: 2,
    });

    const skipped = await debugRegexOnBackend({
      script,
      text: '{{char}} arrives',
      depth: 0,
    });
    assert.equal(skipped.executedOn, 'backend');
    assert.equal(skipped.depthMatched, false);
    assert.equal(skipped.outputText, '{{char}} arrives');

    const matched = await debugRegexOnBackend({
      script,
      text: '{{char}} arrives',
      depth: 3,
    });
    assert.equal(matched.executedOn, 'backend');
    assert.equal(matched.depthMatched, true);
    assert.equal(matched.matchCount, 1);
    assert.equal(matched.outputText, 'Hero arrives');
  });

  it('terminates timed-out catastrophic backtracking regexes and recovers cleanly', async () => {
    const evilScript = normalizeRegexScript({
      findRegex: '/^(a+)+$/',
      replaceString: 'x',
      placement: [REGEX_PLACEMENT.AI_OUTPUT],
      markdownOnly: true,
    });

    await assert.rejects(
      () =>
        executeRegexBatchOnBackend({
          messages: [{ text: `${'a'.repeat(32)}!` }],
          scripts: [evilScript],
          timeoutMs: 120,
        }),
      (err) => err?.code === 'REGEX_TIMEOUT' && err?.status === 408,
    );

    // Worker should automatically respawn and handle the next request normally
    const healthy = await executeRegexBatchOnBackend({
      messages: [{ text: 'hello world' }],
      scripts: [
        normalizeRegexScript({
          findRegex: '/world/g',
          replaceString: 'backend',
          placement: [REGEX_PLACEMENT.AI_OUTPUT],
          markdownOnly: true,
        }),
      ],
    });
    assert.equal(healthy.results[0].text, 'hello backend');
  });
});

describe('RegexEditorModal M3 EditorModal sheet structure', () => {
  const modalJsx = readFileSync(
    new URL('../src/ui/organisms/RegexManager/RegexEditorModal.jsx', import.meta.url),
    'utf8',
  );

  it('uses EditorModal + two-column sheet layout without card-in-card nesting on the stage', () => {
    assert.match(modalJsx, /<EditorModal[\s\S]*widthStorageKey="regex-rule"/);
    assert.match(modalJsx, /className="bb-rx-editor-sheet__header"/);
    assert.match(modalJsx, /<InlineEditableTitle/);
    assert.match(modalJsx, /className="bb-rx-editor-sheet__stage"/);
    assert.match(modalJsx, /className="bb-rx-editor-sheet__sidebar"/);
    assert.match(modalJsx, /<UnsavedChangesBar/);
    assert.match(modalJsx, /Run on Backend/);

    // Main stage should not wrap Find Pattern / Replace With in SettingsCard
    const stageStart = modalJsx.indexOf('className="bb-rx-editor-sheet__stage"');
    const sidebarStart = modalJsx.indexOf('className="bb-rx-editor-sheet__sidebar"');
    const stageMarkup = modalJsx.slice(stageStart, sidebarStart);
    assert.doesNotMatch(stageMarkup, /<SettingsCard/);
  });
});
