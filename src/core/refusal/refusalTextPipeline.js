import { applyRegexPipeline, REGEX_PLACEMENT } from '../regex/regexEngine.js';
import { detectRefusalInHead, startsWithRpMarker } from './refusalEngine.js';

/**
 * Inspects a disposable view of the accumulated response after live output rules.
 * Raw output stays untouched so display and persistence do not run rules twice.
 */
export function inspectRefusalTextAfterRegex(rawText, config, scripts = [], context = {}) {
  const text = applyRegexPipeline(rawText, scripts, {
    placement: REGEX_PLACEMENT.AI_OUTPUT,
    isMarkdown: true,
    isStreaming: true,
    depth: 0,
    charName: context.charName,
    userName: context.userName,
  });

  return {
    text,
    rpBypass: startsWithRpMarker(text),
    match: detectRefusalInHead(text, config),
  };
}