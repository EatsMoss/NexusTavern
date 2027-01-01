import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import { createPluginHostOwner } from '../src/app/AppShell/pluginHostOwner.js';

const manifest = { manifestVersion: 1, id: 'example.display', name: 'Display', version: '1.0.0',
  api: { major: 1, minMinor: 0 }, entry: { client: 'index.js' }, permissions: { required: ['text.display'] } };
const deferred = () => { let resolve; const promise = new Promise((yes) => { resolve = yes; }); return { promise, resolve }; };
function setup(t) {
  const owner = createPluginHostOwner();
  const selection = { revision: 1, cardId: 'Fixture.png', chatFile: 'first.jsonl' };
  const stop = owner.mount({ getSelection: () => ({ ...selection }), readStatus: () => ({ loading: false, isGenerating: false }) });
  t.after(async () => { const host = owner.getHost(); stop(); await host?.shutdown(); });
  return { owner, host: owner.getHost(), selection, stop };
}

test('app display projection stays null with no registrations and responds immediately to lifecycle/revoke', async (t) => {
  const { owner, host } = setup(t);
  assert.equal(owner.getDisplayTransform(), null);
  let observed = 0;
  const unsubscribe = owner.subscribe(() => { observed += 1; }); t.after(unsubscribe);
  host.register(manifest, { activate(api) { api.text.register('display', { id: 'text' }, ({ text, context }) => {
    assert.deepEqual(context.target, { cardId: 'Fixture.png', chatFile: 'first.jsonl' });
    return text + ' DISPLAY';
  }); } });
  host.setGrants(manifest.id, ['text.display']); await host.enable(manifest.id);
  const transform = owner.getDisplayTransform();
  assert.equal((await transform('display', 'Native', {})).text, 'Native DISPLAY');
  await assert.rejects(transform('permanent', 'Native', {}), { code: 'PLUGIN_CONTRIBUTION_INVALID' });
  host.revoke(manifest.id);
  assert.equal(owner.getDisplayTransform(), null); assert.ok(observed >= 2);
  await assert.rejects(transform('display', 'Native', {}), { code: 'PLUGIN_CONTRIBUTION_STALE' });
});

for (const change of ['same-pair replacement', 'unmount']) test(`app display rejects pending ${change}`, async (t) => {
  const { owner, host, selection, stop } = setup(t); const started = deferred(); const reply = deferred();
  host.register(manifest, { activate(api) { api.text.register('display', { id: 'text' }, () => {
    started.resolve(); return reply.promise;
  }); } });
  host.setGrants(manifest.id, ['text.display']); await host.enable(manifest.id);
  const pending = owner.getDisplayTransform()('display', 'Native', {});
  const rejected = assert.rejects(pending);
  await started.promise;
  if (change === 'unmount') stop(); else selection.revision += 2;
  reply.resolve('STALE'); await rejected;
  if (change === 'unmount') assert.equal(owner.getDisplayTransform(), null);
});

test('actual chat composition passes only the display adapter through all native message surfaces', async () => {
  const paths = ['src/app/AppShell/AppShell.jsx', 'src/app/AppShell/CenterWorkspaceSheets.jsx',
    'src/features/chat/ChatViewport.jsx', 'src/ui/organisms/ChatMessageCard/ChatMessageCard.jsx'];
  const [shell, center, viewport, card] = await Promise.all(paths.map((name) => fs.readFile(new URL('../' + name, import.meta.url), 'utf8')));
  assert.match(shell, /usePluginDisplayTransform\(pluginHostOwner, chat\.pluginContext\)/);
  assert.match(center, /<ChatViewport\s+displayTransform=\{displayTransform\}/);
  assert.match(viewport, /<ChatMessageCard[\s\S]*?displayTransform=\{displayTransform\}/);
  assert.equal((card.match(/displayTransform=\{displayTransform\}/g) || []).length, (card.match(/<MessageDecorator\b/g) || []).length);
  assert.match(card, /prev\.displayTransform === next\.displayTransform/);
  assert.doesNotMatch(center + viewport + card, /pluginHostOwner|createPluginContributionHost/);
});
