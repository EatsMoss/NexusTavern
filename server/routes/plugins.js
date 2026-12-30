import { Router } from 'express';
import { isLocalHostRequest } from '../utils/auth.js';
import { respondStoredDataError } from '../utils/storedJson.js';
import { PluginManagerError, pluginManagerDiagnostic } from '../../src/core/plugins/managerContracts.js';
import { createPluginPolicyStore } from '../services/pluginPolicyStore.js';
import { createPluginPackageStore } from '../services/pluginPackageStore.js';
import { PluginPackageError, pluginPackageDiagnostic } from '../../src/core/plugins/packageContracts.js';
import { createPluginGenerationService } from '../services/pluginGeneration.js';
import { PluginGenerationError } from '../../src/core/plugins/generationContracts.js';
import { PluginHistoryError } from '../../src/core/plugins/historyContracts.js';
import { createPluginHistoryService } from '../services/pluginHistory.js';
import { createPluginSceneStorage } from '../services/pluginSceneStorage.js';
import { PluginExtensionError } from '../../src/core/plugins/extensionErrors.js';
import { createPluginZipContributions } from '../services/pluginZipContributions.js';
import { createPluginHistoryWrites } from '../services/pluginHistoryWrites.js';
import { createPluginZipIntegrations } from '../services/pluginZipIntegrations.js';
import { createPluginIntegrationConnections } from '../services/pluginIntegrationConnections.js';
import { PluginIntegrationError } from '../../src/core/plugins/integrationContracts.js';
import { createPluginConnectionService } from '../services/pluginConnectionService.js';

export function createPluginsRouter({ store = createPluginPolicyStore(), integrations, integrationConnections, packages = createPluginPackageStore(), generationOptions = {}, historyOptions = {}, historyWriteOptions = {}, zipContributionOptions = {}, sceneStorageOptions = {}, connectionOptions = {}, lifecycle } = {}) {
  const router = Router();
  const connections = createPluginConnectionService({ ...connectionOptions, packages, lifecycle, getSafeMode: () => store.read().safeMode });
  const zipIntegrations = integrations ? createPluginZipIntegrations({ packages, runtime: integrations,
    connections: integrationConnections ?? createPluginIntegrationConnections({ runtime: integrations }), getSafeMode: () => store.read().safeMode }) : null;
  const historyWrites = createPluginHistoryWrites({ ...historyWriteOptions, authorizeRuntime(id, token) {
    if (store.read().safeMode) throw new PluginHistoryError('PLUGIN_HISTORY_DENIED');
    return packages.authorizeRuntime(id, token);
  } });
  const zipContributions = createPluginZipContributions({ ...zipContributionOptions, authorizeRuntime(id, token) {
    if (store.read().safeMode) throw new PluginPackageError('PLUGIN_PACKAGE_BUSY');
    return packages.authorizeRuntime(id, token);
  }, claimOperation: packages.claimOperation });
  const scenes = createPluginSceneStorage({ ...sceneStorageOptions, packages, authorizeRuntime(id, token) {
    if (store.read().safeMode) throw new PluginExtensionError('PLUGIN_EXTENSION_UNAVAILABLE');
    return packages.authorizeRuntime(id, token);
  } });
  const history = createPluginHistoryService({ ...historyOptions, claimOperation: packages.claimOperation, authorizeRuntime(id, token) {
    if (store.read().safeMode) throw new PluginHistoryError('PLUGIN_HISTORY_DENIED');
    return packages.authorizeRuntime(id, token);
  } });
  const generation = createPluginGenerationService({ ...generationOptions, packages, claimOperation: packages.claimOperation, authorizeRuntime(id, token) {
    if (store.read().safeMode) throw new PluginGenerationError('PLUGIN_GENERATION_DENIED');
    return packages.authorizeRuntime(id, token);
  } });
  const fail = (error, res) => {
    if (error instanceof PluginIntegrationError) return res.status(error.status).json(error.toJSON());
    if (error?.code?.startsWith('PLUGIN_CONTRIBUTION_') || error?.code === 'PLUGIN_PERMISSION_DENIED' || error?.code === 'PLUGIN_PROMPT_STALE') return res.status(409).json({ ok: false, code: error.code, error: 'Plugin contribution was refused.' });
    if (error instanceof PluginExtensionError) return res.status(error.status).json(error.toJSON());
    if (error instanceof PluginHistoryError) return res.status(error.status).json(error.toJSON());
    if (error instanceof PluginGenerationError) return res.status(error.status).json(error.toJSON());
    if (respondStoredDataError(error, res)) return;
    if (error instanceof PluginPackageError) return res.status(error.status).json(pluginPackageDiagnostic(error));
    const diagnostic = pluginManagerDiagnostic(error);
    res.status(error instanceof PluginManagerError ? error.status : 500).json(diagnostic);
  };
  router.get('/policy', (req, res) => {
    try { res.json({ ok: true, canManage: isLocalHostRequest(req), policy: store.read() }); }
    catch (error) { fail(error, res); }
  });
  router.patch('/policy', async (req, res) => {
    if (!isLocalHostRequest(req)) return fail(new PluginManagerError('PLUGIN_MANAGER_OWNER_ONLY'), res);
    try {
      const policy = await store.update(req.body, () => isLocalHostRequest(req)
        && !req.operationSignal?.aborted && !req.shutdownSignal?.aborted);
      integrations?.setSafeMode(policy.safeMode);
      if (policy.safeMode) zipIntegrations?.shutdown();
      if (policy.safeMode) for (const pack of packages.list()) connections.closePackage(pack.id);
      res.json({ ok: true, canManage: true, policy });
    } catch (error) { fail(error, res); }
  });
  const authorize = (req) => () => isLocalHostRequest(req) && !req.operationSignal?.aborted && !req.shutdownSignal?.aborted;
  const operation = (work, owner = true) => async (req, res) => {
    if (owner && !isLocalHostRequest(req)) return fail(new PluginManagerError('PLUGIN_MANAGER_OWNER_ONLY'), res);
    try { res.json({ ok: true, ...await work(req) }); } catch (error) { fail(error, res); }
  };
  router.get('/packages', operation(() => ({ packages: packages.list() }), false));
  router.post('/packages/review-local', operation(async (req) => ({ review: await packages.reviewLocal(req.body?.archive, req.operationSignal) })));
  router.post('/packages/resolve-github', operation(async (req) => ({ resolution: await packages.resolveGithub(req.body?.url, req.body?.id, req.operationSignal) })));
  router.post('/packages/review-github', operation(async (req) => ({ review: await packages.reviewGithub(req.body?.token, req.body?.assetId, req.operationSignal) })));
  router.post('/packages/commit', operation(async (req) => ({ package: await packages.commit(req.body, authorize(req)) })));
  router.patch('/packages/:id/permissions', operation(async (req) => {
    zipIntegrations?.closePackage(req.params.id);
    connections.closePackage(req.params.id);
    return { package: await packages.permissions(req.params.id, req.body, authorize(req)) };
  }));
  router.delete('/packages/:id', operation(async (req) => {
    zipIntegrations?.closePackage(req.params.id);
    connections.closePackage(req.params.id);
    const result = await packages.remove(req.params.id, req.body, authorize(req));
    if (req.body?.data === 'delete') await scenes.removePackage(req.params.id, authorize(req));
    return result;
  }));
  router.get('/packages/:id/data', operation((req) => ({ export: { ...packages.exportData(req.params.id), scenes: scenes.exportPackage(req.params.id) } })));
  // Executable bytes remain JSON behind existing API auth/E2EE, never a same-origin script or static data URL.
  router.post('/packages/:id/runtime', operation((req) => packages.openRuntime(req.params.id, req.body?.digest, store.read().safeMode)));
  router.post('/packages/:id/runtime/close', operation((req) => {
    zipIntegrations?.close(req.params.id, req.body?.token);
    generation.closeRuntime(req.params.id, req.body?.token);
    connections.close(req.params.id, req.body?.token);
    zipContributions.close(req.params.id, req.body?.token);
    return packages.closeRuntime(req.params.id, req.body?.token);
  }));
  router.post('/packages/:id/generation/targets', operation((req) => ({ targets: generation.listTargets(req.params.id, req.body?.token) })));
  router.get('/packages/:id/consents', operation((req) => ({ consents: packages.getConsents(req.params.id) })));
  router.patch('/packages/:id/consents', operation(async (req) => {
    connections.closePackage(req.params.id);
    return { consents: await packages.updateConsents(req.params.id, req.body, authorize(req)) };
  }));
  router.get('/packages/:id/connectors', operation((req) => ({ connectors: connections.settings(req.params.id) })));
  router.post('/packages/:id/connectors', operation(async (req) => ({ connectors: await connections.configure(req.params.id, req.body, authorize(req)) })));
  for (const kind of ['connections', 'http']) for (const action of ['targets', 'review', 'approve', 'poll', 'cancel']) {
    router.post(`/packages/:id/${kind}/${action}`, operation(async (req) => {
      const { token, request, id, offset } = req.body ?? {};
      if (action === 'targets') return { targets: connections.listTargets(req.params.id, token, kind) };
      if (action === 'review') return connections.review(req.params.id, token, kind, request);
      if (action === 'approve') return { task: await connections.approve(req.params.id, token, id, req.body?.alwaysAllow === true, authorize(req)) };
      return { task: await connections[action](req.params.id, token, id, offset) };
    }));
  }
  router.post('/packages/:id/generation/review', operation((req) => generation.review(req.params.id, req.body?.token, req.body?.request, req.body?.automatic === true)));
  for (const action of ['review', 'approve', 'poll', 'cancel']) router.post(`/packages/:id/integrations/${action}`, operation((req) => {
    if (!zipIntegrations) throw new PluginIntegrationError('PLUGIN_INTEGRATION_UNAVAILABLE');
    const { token, id, request, target, prompts } = req.body ?? {};
    if (action === 'review') return zipIntegrations.review(req.params.id, token, request);
    if (action === 'approve') return zipIntegrations.approve(req.params.id, token, id, target, prompts).then((task) => ({ task }));
    return { task: zipIntegrations[action](req.params.id, token, id) };
  }));
  router.post('/packages/:id/generation/approve', operation(async (req) => ({ task: await generation.approve(req.params.id, req.body?.token,
    req.body?.id, req.body?.target, req.body?.allowAutomatic === true, authorize(req)) })));
  router.post('/packages/:id/generation/poll', operation((req) => ({ task: generation.poll(req.params.id, req.body?.token, req.body?.id, req.body?.offset) })));
  router.post('/packages/:id/generation/cancel', operation((req) => ({ task: generation.cancel(req.params.id, req.body?.token, req.body?.id) })));
  router.post('/packages/:id/storage', operation((req) => {
    if (store.read().safeMode) throw new PluginPackageError('PLUGIN_PACKAGE_BUSY');
    return packages.runtimeStorage(req.params.id, req.body, () => authorize(req)() && !store.read().safeMode);
  }));
  router.post('/packages/:id/history', operation((req) => history.execute(req.params.id, req.body?.token,
    req.body?.operation, req.body?.target, req.body?.request)));
  router.post('/packages/:id/scenes', operation((req) => scenes.execute(req.params.id, req.body?.token, req.body?.target, req.body?.request)));
  router.post('/packages/:id/contributions', operation(async (req) => ({ value: await zipContributions.execute(req.params.id, req.body?.token, req.body?.operation, req.body?.request) })));
  router.post('/packages/:id/history-write/review', operation(async (req) => ({
    ...await historyWrites.review(req.params.id, req.body?.token, req.body?.target, req.body?.request),
    autoHistoryWrite: packages.getConsents(req.params.id).autoHistoryWrite,
  })));
  router.post('/packages/:id/history-write/commit', operation(async (req) => {
    const check = () => authorize(req)() && !store.read().safeMode
      && packages.authorizeRuntime(req.params.id, req.body?.token).includes('history.write');
    if (req.body?.alwaysAllow === true) await packages.updateConsents(req.params.id, { autoHistoryWrite: true }, check);
    if (req.body?.background === true && !packages.getConsents(req.params.id).autoHistoryWrite) throw new PluginHistoryError('PLUGIN_HISTORY_DENIED');
    return historyWrites.commit(req.params.id, req.body?.token, req.body?.id);
  }));
  router.post('/packages/:id/history-write/undo', operation((req) => historyWrites.undo(req.params.id, req.body?.token, req.body?.id)));
  return router;
}
export const pluginsRouter = createPluginsRouter();
