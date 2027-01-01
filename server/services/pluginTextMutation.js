import fs from 'node:fs';
import { pluginContributions } from './pluginContributions.js';
import { contributionError } from '../../src/core/plugins/contributionContracts.js';

/** Called inside the canonical chat lock. Plugins return text, never a write command or path. */
export function createPluginTextMutation(filePath, context, { contributions = pluginContributions, signal,
  authorize = () => {} } = {}) {
  const fingerprint = () => {
    const stat = fs.statSync(filePath); return `${stat.mtimeMs}/${stat.ctimeMs}/${stat.size}`;
  };
  const expected = fingerprint();
  const revision = contributions.revision;
  const deadline = Date.now() + 2000;
  const assertCurrent = () => {
    signal?.throwIfAborted(); authorize();
    if (fingerprint() !== expected) throw contributionError('PLUGIN_TEXT_STALE');
    if (contributions.revision !== revision) throw contributionError('PLUGIN_CONTRIBUTION_STALE');
  };
  return { assertCurrent, async transform(stage, text, extra = {}) {
    const result = await contributions.transformText(stage, text, { ...context, ...extra }, { signal, assertCurrent, deadline });
    assertCurrent(); return result.text;
  } };
}
