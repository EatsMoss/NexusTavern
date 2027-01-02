import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

test('Windows runtime selection prefers supported Node with matching npm and preserves fallback', { skip: process.platform !== 'win32' }, async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-node-selection-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  for (const name of ['new', 'old', 'supported', 'no-npm']) {
    await fs.mkdir(path.join(directory, name));
    await fs.writeFile(path.join(directory, name, 'node.exe'), 'fixture');
    if (name !== 'no-npm') await fs.writeFile(path.join(directory, name, 'npm.cmd'), 'fixture');
  }
  const helper = fileURLToPath(new URL('../tools/windows/select-node.ps1', import.meta.url));
  const script = `
. '${helper.replaceAll("'", "''")}' -LibraryOnly
function Get-NodeVersion([string]$Executable) {
  switch ((Split-Path -Leaf (Split-Path -Parent $Executable))) {
    'new' { return [version]'25.8.1' }
    'old' { return [version]'24.23.0' }
    default { return [version]'24.24.0' }
  }
}
$root = '${directory.replaceAll("'", "''")}'
$paths = @('new', 'old', 'no-npm', 'supported') | ForEach-Object { Join-Path $root "$_\\node.exe" }
$selected = Select-NodeRuntime $paths ([version]'24.24.0')
if ((Split-Path -Leaf $selected.Directory) -ne 'supported') { throw 'Did not select supported installation' }
$fallback = Select-NodeRuntime $paths[0..1] ([version]'24.24.0')
if ((Split-Path -Leaf $fallback.Directory) -ne 'new') { throw 'Did not preserve fallback' }
if ($null -ne (Select-NodeRuntime @($paths[2]) ([version]'24.24.0'))) { throw 'Selected installation without npm' }
$env:NEXUSTAVERN_NODE_PATH = Join-Path $root 'supported'
$env:NVM_HOME = $root
$candidates = @(Get-NodeCandidates)
if ($candidates[0] -ne $paths[3]) { throw 'Custom installation was not prioritized' }
if ($candidates -notcontains $paths[1]) { throw 'Version manager installation was not discovered' }
Write-Output 'selection checks passed'
`;
  const scriptPath = path.join(directory, 'check.ps1');
  await fs.writeFile(scriptPath, script);
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath], { encoding: 'utf8', timeout: 10000 });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(result.stderr, '');
  assert.match(result.stdout, /selection checks passed/);
});