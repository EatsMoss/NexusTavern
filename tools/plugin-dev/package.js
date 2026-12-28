#!/usr/bin/env node
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { PluginPackageError, pluginPackageDiagnostic } from '../../src/core/plugins/packageContracts.js';
import { packagePluginDirectory } from './packageDirectory.js';
export { packagePluginDirectory };

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try {
    if (process.argv.length !== 4) throw new PluginPackageError('PLUGIN_PACKAGE_INVALID');
    console.log(JSON.stringify(await packagePluginDirectory(process.argv[2], process.argv[3])));
  } catch (error) { console.log(JSON.stringify(pluginPackageDiagnostic(error))); process.exitCode = 1; }
}
