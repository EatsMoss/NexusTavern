import process from 'node:process';
import { checkPluginDirectory } from './check.js';

const args = process.argv.slice(2);
const usage = 'node tools/plugin-dev/validate.js <local-plugin-directory>';
let result;
if (args.length === 1 && args[0] === '--help') {
  result = { ok: true, code: 'PLUGIN_DEV_USAGE', usage, execution: 'not-performed' };
} else if (args.length !== 1 || args[0].startsWith('-')) {
  result = { ok: false, code: 'PLUGIN_DEV_ARGUMENTS_INVALID', error: 'Supply exactly one local plugin directory.',
    usage, execution: 'not-performed' };
} else {
  result = await checkPluginDirectory(args[0]);
}
process.stdout.write(JSON.stringify(result) + '\n');
process.exitCode = result.ok ? 0 : 1;
