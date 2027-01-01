import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultPluginInstallPermissions } from '../src/ui/organisms/PluginManagerPanel/pluginInstallPermissions.js';

test('installation preselects supported required and optional permissions, not stale grants', () => {
  const review = { runtime: 'document', grants: ['storage.write'], manifest: {
    permissions: { required: ['ui.panel'], optional: ['context.chat.read', 'storage.read'] },
  } };
  assert.deepEqual(defaultPluginInstallPermissions(review), ['ui.panel', 'context.chat.read', 'storage.read']);
  assert.deepEqual(review.grants, ['storage.write']);
});

test('installation never preselects unsupported capabilities and deduplicates requests', () => {
  assert.deepEqual(defaultPluginInstallPermissions({ runtime: 'worker', manifest: {
    permissions: { required: ['context.chat.read'], optional: ['context.chat.read', 'storage.read', 'ui.panel'] },
  } }), ['context.chat.read', 'storage.read']);
});

test('installation defaults do not accept document risks or reuse update grants', () => {
  const review = { runtime: 'document', acceptDocumentRisks: false, grants: [], installedVersion: '1.0.0', manifest: {
    permissions: { required: ['ui.panel'], optional: ['storage.write'] },
  } };
  assert.deepEqual(defaultPluginInstallPermissions(review), ['ui.panel', 'storage.write']);
  assert.equal(review.acceptDocumentRisks, false);
});