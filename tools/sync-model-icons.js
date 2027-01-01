import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { validateModelIconSvg } from '../server/services/modelIconValidation.js';

const require = createRequire(import.meta.url);
const packagePath = require.resolve('@lobehub/icons-static-svg/package.json');
const { version } = JSON.parse(await fs.readFile(packagePath, 'utf8'));
const directory = path.join(path.dirname(packagePath), 'icons');
const icons = {}, hashes = {};
for (const name of (await fs.readdir(directory)).sort()) {
  if (!/^[a-z0-9][a-z0-9-]*\.svg$/.test(name) || /-(?:text|brand|brand-color)\.svg$/.test(name)) continue;
  const raw = await fs.readFile(path.join(directory, name), 'utf8');
  const key = name.slice(0, -4);
  try { icons[key] = validateModelIconSvg(raw); }
  catch (error) { throw new Error(`${name}: ${error.message}`, { cause: error }); }
  hashes[key] = `sha256-${createHash('sha256').update(raw).digest('base64')}`;
}
const target = fileURLToPath(new URL('../src/core/models/modelIconsBundled.json', import.meta.url));
await fs.mkdir(path.dirname(target), { recursive: true });
await fs.writeFile(target, `${JSON.stringify({ version, icons, hashes })}\n`);
console.log(`Bundled ${Object.keys(icons).length} model/provider icons from LobeHub ${version}`);