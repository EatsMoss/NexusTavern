import { isMainThread, parentPort } from 'node:worker_threads';
import {
  REGEX_PLACEMENT,
  applyRegexBatch,
  debugRegexScript,
  normalizeRegexScript,
  shouldRunRegexScript,
} from '../../src/core/regex/regexEngine.js';

if (!isMainThread && parentPort) {
  parentPort.on('message', (task) => {
    const { id, mode, payload } = task || {};
    const t0 = performance.now();

    try {
      if (mode === 'debug') {
        const script = normalizeRegexScript(payload?.script || {});
        const sampleText = String(payload?.text ?? '');
        const charName = String(payload?.charName || 'Character');
        const userName = String(payload?.userName || 'User');
        const depth =
          payload?.depth !== null && payload?.depth !== undefined && Number.isFinite(Number(payload.depth))
            ? Math.max(0, Math.floor(Number(payload.depth)))
            : null;
        const placement =
          payload?.placement !== null &&
          payload?.placement !== undefined &&
          Number.isInteger(Number(payload.placement))
            ? Number(payload.placement)
            : Array.isArray(script.placement) && script.placement.length > 0
              ? script.placement[0]
              : REGEX_PLACEMENT.AI_OUTPUT;

        const depthEligible =
          depth === null
            ? true
            : shouldRunRegexScript(
                { ...script, disabled: false },
                {
                  placement,
                  isMarkdown: Boolean(script.markdownOnly),
                  isPrompt: Boolean(script.promptOnly) && !script.markdownOnly,
                  isPermanent: !script.markdownOnly && !script.promptOnly,
                  depth,
                },
              );

        const result = depthEligible
          ? debugRegexScript(script, sampleText, {
              charName,
              userName,
              maxMatches: Math.min(500, Math.max(1, Number(payload?.maxMatches) || 200)),
            })
          : {
              valid: true,
              error: null,
              safety: debugRegexScript(script, '', { charName, userName }).safety,
              matches: [],
              matchCount: 0,
              outputText: sampleText,
              changed: false,
              elapsedMs: 0,
            };

        parentPort.postMessage({
          id,
          ok: true,
          result: {
            ...result,
            depth,
            depthMatched: depthEligible,
            executedOn: 'backend',
            elapsedMs: Number(Math.max(0, performance.now() - t0).toFixed(3)),
          },
        });
        return;
      }

      const results = applyRegexBatch(payload?.messages || [], payload?.scripts || [], {
        charName: String(payload?.charName || 'Character'),
        userName: String(payload?.userName || 'User'),
        isMarkdown: payload?.isMarkdown !== undefined ? Boolean(payload.isMarkdown) : true,
        isPrompt: Boolean(payload?.isPrompt),
        isPermanent: Boolean(payload?.isPermanent),
        isStreaming: Boolean(payload?.isStreaming),
        isEdit: Boolean(payload?.isEdit),
      });

      parentPort.postMessage({
        id,
        ok: true,
        result: {
          results,
          executedOn: 'backend',
          elapsedMs: Number(Math.max(0, performance.now() - t0).toFixed(3)),
        },
      });
    } catch (err) {
      parentPort.postMessage({
        id,
        ok: false,
        error: err?.message || 'Backend regex execution failed',
      });
    }
  });
}
