import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PLUGIN_CAPABILITY_IDS } from '../src/core/plugins/capabilities.js';
import { CONTRIBUTION_CAPABILITIES, TEXT_STAGES } from '../src/core/plugins/contributionContracts.js';
import { PLUGIN_INTEGRATION_OPERATIONS } from '../src/core/plugins/integrationContracts.js';
import { PLUGIN_PACKAGE_RUNTIME_CAPABILITIES as grants } from '../src/core/plugins/packageContracts.js';
import { createPluginRpcClient } from '../src/core/plugins/rpcClient.js';
import { parsePluginRpcMessage } from '../src/core/plugins/rpcProtocol.js';
import { parsePluginManifest } from '../src/core/plugins/manifest.js';

const guide = await readFile(new URL('../tools/plugin-sdk/README.md', import.meta.url), 'utf8');
const sdk = JSON.parse(await readFile(new URL('../tools/plugin-sdk/package.json', import.meta.url), 'utf8'));

test('author guide uses the current archive and a valid minimal document manifest', () => {
  assert.ok(guide.includes(`nexustavern-plugin-sdk-${sdk.version}.tgz`));
  const manifest = parsePluginManifest(guide.match(/```json\s+([\s\S]*?)```/)[1]);
  assert.equal(manifest.entry.client, 'dist/plugin.js');
  assert.ok(manifest.permissions.required.includes('ui.panel'));
  for (const grant of manifest.permissions.required) assert.ok(grants.document.includes(grant));
  assert.doesNotMatch(guide, /[A-Z]:\\/i);
});

test('operation matrix matches installed RPC methods, runtime grants and trusted operations', (t) => {
  const { port1, port2 } = new MessageChannel();
  const client = createPluginRpcClient({ port: port1, channel: 'a'.repeat(64), parseMessage: parsePluginRpcMessage });
  t.after(() => { client.close(); port2.close(); });
  const rpc = {
    'connections.listTargets': 'connections.endpoint.invoke', 'connections.request': 'connections.endpoint.invoke', 'connections.cancel': 'connections.endpoint.invoke',
    'http.listTargets': 'network.configured', 'http.request': 'network.configured', 'http.cancel': 'network.configured',
    'history.page': 'history.read', 'history.card': 'context.card.read', 'history.persona': 'context.persona.read',
    'history.context': 'history.read', 'history.claimEvent': 'events.chat.read', 'history.propose': 'history.write',
    'history.sceneDelete': 'storage.write', 'history.sceneClear': 'storage.write', 'history.sceneMigrate': 'storage.write',
    'prompt.register': 'prompt.contribute', 'prompt.registerDynamic': 'prompt.contribute', 'tools.register': 'tools.execute',
    'history.lore': 'context.lore.read',
    'history.events': 'events.chat.read', 'history.countTokens': '—',
    'history.sceneRead': 'storage.read', 'history.sceneWrite': 'storage.write',
    'history.sceneUpdate': 'storage.read + storage.write',
    'history.sceneExport': 'storage.read', 'history.sceneRestore': 'storage.write',
    'context.getSelectedChat': 'context.chat.read', 'events.subscribeSelectedChat': 'context.chat.read',
    'chat.onBeforeSend': 'messages.send.intercept',
    'chat.onMessage': 'events.chat.read + history.read',
    'events.onStorageChanged': 'storage.read', 'runtime.sendMessage': '—', 'runtime.onMessage': '—',
    'commands.stopSelectedChatGeneration': 'commands.chat.generation.stop',
    'storage.read': 'storage.read', 'storage.write': 'storage.write',
    'storage.update': 'storage.read + storage.write',
    'ui.getTheme': 'ui.panel', 'ui.subscribeTheme': 'ui.panel', 'ui.openModal': 'ui.panel',
    'ui.closeModal': 'ui.panel', 'ui.modalId': 'ui.panel', 'ui.subscribeModal': 'ui.panel',
    'ui.registerButton': 'ui.panel', 'ui.unregisterButton': 'ui.panel',
    'ui.setOverlayInteractive': 'ui.panel',
    'ui.attach': 'ui.panel', 'ui.detach': 'ui.panel', 'ui.dialog': 'ui.panel', 'ui.notify': 'ui.panel',
    'messageActions.register': 'messages.selected.read',
    'messages.registerRenderer': 'text.display', 'messages.invalidate': 'text.display', 'messages.onMessageActionClick': 'ui.panel',
    'generation.generate': 'generation.request', 'generation.cancel': 'generation.request',
    'generation.listTargets': 'generation.request',
    'integrations.start': 'integrations.external.read', 'integrations.poll': '—', 'integrations.cancel': '—',
  };
  const methods = Object.entries(client.api).flatMap(([group, api]) => Object.keys(api).map((key) => `${group}.${key}`));
  assert.deepEqual(methods.sort(), Object.keys(rpc).sort());
  rpc['generation.generate:automatic'] = 'generation.automatic';
  rpc['integrations.start:local-read'] = 'integrations.local.read';
  rpc['integrations.start:local-submit'] = 'integrations.local.submit';
  const core = { 'prompt.register': CONTRIBUTION_CAPABILITIES.prompt, 'tools.register': CONTRIBUTION_CAPABILITIES.tool, cancel: '—' };
  for (const stage of TEXT_STAGES) core[`text.register:${stage}`] = CONTRIBUTION_CAPABILITIES[stage];
  for (const [name, operation] of Object.entries(PLUGIN_INTEGRATION_OPERATIONS)) core[name] = operation.capability;
  const expected = { ...rpc, ...core };
  const rows = guide.split('### Operation matrix')[1].split(/\r?\n\r?\nManifest required/)[0]
    .split(/\r?\n/).filter((line) => line.startsWith('| ')).slice(2);
  const seen = new Set();
  for (const row of rows) {
    const [name, worker, document, scope, grant, description] = row.replaceAll('`', '').split('|').slice(1).map((s) => s.trim());
    assert.ok(description && !seen.has(name), name);
      const access = (runtime) => Object.hasOwn(PLUGIN_INTEGRATION_OPERATIONS, name) || name === 'text.register:display' ? 'no'
        : grant.split(' + ').every((capability) => grants[runtime].includes(capability)) || name.startsWith('runtime.') || name === 'history.countTokens' || name === 'integrations.poll' || name === 'integrations.cancel' ? 'yes' : 'no';
    assert.deepEqual([worker, document], [access('worker'), access('document')], name);
    if (scope === 'plan') { assert.equal(grant, '—'); continue; }
    assert.equal(scope, Object.hasOwn(rpc, name) ? 'ZIP' : 'core');
    assert.equal(grant, expected[name], name);
    seen.add(name);
  }
  assert.deepEqual(seen, new Set(Object.keys(expected)));
  assert.deepEqual(new Set(Object.values(expected).flatMap((grant) => grant.split(' + '))), new Set([...PLUGIN_CAPABILITY_IDS, '—']));
});