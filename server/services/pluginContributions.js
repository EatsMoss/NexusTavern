import { createPluginContributionHost } from '../../src/core/plugins/contributions.js';

/** Empty ordinary-server contributions. PL6 fixed-operation runtime never loads external code; package lifecycle is PL7. */
export const pluginContributions = createPluginContributionHost();
