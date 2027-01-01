import process from 'node:process';
import { runSelectedChatStatusSmoke } from './smokeStatus.js';

const args = process.argv.slice(2);
const usage = 'node tools/plugin-dev/smoke.js';
let result;
if (args.length === 1 && args[0] === '--help') {
  result = { ok: true, code: 'PLUGIN_DEV_SMOKE_USAGE', usage, execution: 'not-performed' };
} else if (args.length) {
  result = { ok: false, code: 'PLUGIN_DEV_SMOKE_ARGUMENTS_INVALID',
    error: 'This smoke check accepts no plugin paths or execution options.', usage, execution: 'not-performed' };
} else {
  result = await runSelectedChatStatusSmoke();
}
process.stdout.write(JSON.stringify(result) + '\n');
process.exitCode = result.ok ? 0 : 1;
