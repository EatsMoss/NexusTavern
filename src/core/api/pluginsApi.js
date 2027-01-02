import { apiFetchJson } from './apiClient.js';

export const readPluginPolicy = (signal) => apiFetchJson('/api/plugins/policy', { signal });
export const writePluginPolicy = (policy, signal) => apiFetchJson('/api/plugins/policy', {
  method: 'PATCH', body: { safeMode: policy.safeMode, revision: policy.revision }, signal,
});

const post = (url, body, signal) => apiFetchJson(`/api/plugins/${url}`, { method: 'POST', body, signal });
export const readPluginPackages = (signal) => apiFetchJson('/api/plugins/packages', { signal });
export const reviewLocalPluginPackage = (archive, signal) => post('packages/review-local', { archive }, signal);
export const resolveGithubPluginPackage = (url, id, signal) => post('packages/resolve-github', { url, ...(id ? { id } : {}) }, signal);
export const reviewGithubPluginPackage = (token, assetId, signal) => post('packages/review-github', { token, assetId }, signal);
export const commitPluginPackage = (review, grants, acceptDocumentRisks, signal) => post('packages/commit', { token: review.token, grants, acceptDocumentRisks }, signal);
export const changePluginPackagePermissions = (item, grants, signal) => apiFetchJson(`/api/plugins/packages/${item.id}/permissions`, {
  method: 'PATCH', body: { revision: item.revision, grants }, signal,
});
export const removePluginPackage = (item, data, signal) => apiFetchJson(`/api/plugins/packages/${item.id}`, {
  method: 'DELETE', body: { revision: item.revision, data }, signal,
});
export const exportPluginPackageData = (id, signal) => apiFetchJson(`/api/plugins/packages/${id}/data`, { signal });
export const openPluginPackageRuntime = (item, signal) => post(`packages/${item.id}/runtime`, { digest: item.digest }, signal);
export const closePluginPackageRuntime = (id, token) => post(`packages/${id}/runtime/close`, { token });
export const accessPluginPackageStorage = (id, body, signal) => post(`packages/${id}/storage`, body, signal);
export const accessPluginPackageHistory = (id, body, signal) => post(`packages/${id}/history`, body, signal);
export const accessPluginPackageScenes = (id, body, signal) => post(`packages/${id}/scenes`, body, signal);
export const accessPluginPackageContributions = (id, body, signal) => post(`packages/${id}/contributions`, body, signal);
export const accessPluginPackageHistoryWrite = (id, operation, body, signal) => post(`packages/${id}/history-write/${operation}`, body, signal);
export const accessPluginPackageGeneration = (id, operation, body, signal) => post(`packages/${id}/generation/${operation}`, body, signal);
export const accessPluginPackageIntegrations = (id, operation, body, signal) => post(`packages/${id}/integrations/${operation}`, body, signal);
export const accessPluginPackageConnections = (id, kind, operation, body, signal) => post(`packages/${id}/${kind}/${operation}`, body, signal);
export const readPluginConnectors = (id, signal) => apiFetchJson(`/api/plugins/packages/${id}/connectors`, { signal });
export const configurePluginConnector = (id, body, signal) => post(`packages/${id}/connectors`, body, signal);
export const readPluginConsents = (id, signal) => apiFetchJson(`/api/plugins/packages/${id}/consents`, { signal });
export const updatePluginConsents = (id, body, signal) => apiFetchJson(`/api/plugins/packages/${id}/consents`, {
  method: 'PATCH', body, signal,
});
