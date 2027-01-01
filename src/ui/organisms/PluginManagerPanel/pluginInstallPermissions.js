import { PLUGIN_PACKAGE_RUNTIME_CAPABILITIES } from '../../../core/plugins/packageContracts.js';

/** Installation defaults are a user-editable draft, never authorization. */
export function defaultPluginInstallPermissions(review) {
  const supported = PLUGIN_PACKAGE_RUNTIME_CAPABILITIES[review.runtime] ?? [];
  return [...new Set([...review.manifest.permissions.required, ...review.manifest.permissions.optional])]
    .filter((capability) => supported.includes(capability));
}