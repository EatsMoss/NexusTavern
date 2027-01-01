import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export function canUseNativeDirectoryDialog(platform = process.platform, env = process.env) {
  if (platform === 'android' || env.TERMUX_VERSION || /\/com\.termux\//.test(env.PREFIX || '')) {
    return false;
  }
  return platform === 'win32' || platform === 'darwin' || Boolean(env.DISPLAY || env.WAYLAND_DISPLAY);
}

/** Lists directory names only; file contents are never exposed by the browser. */
export async function listLocalDirectories(rawPath = '') {
  if (typeof rawPath !== 'string' || rawPath.includes('\0')) {
    throw new Error('Invalid directory path.');
  }
  const input = rawPath.trim().replace(/^["']+|["']+$/g, '');
  const expanded = input === '~' ? os.homedir()
    : input.startsWith('~/') ? path.join(os.homedir(), input.slice(2)) : input;
  const currentPath = path.resolve(expanded || os.homedir());
  try {
    const entries = await fs.readdir(currentPath, { withFileTypes: true });
    const directories = [];
    for (const entry of entries) {
      const entryPath = path.join(currentPath, entry.name);
      let isDirectory = entry.isDirectory();
      if (entry.isSymbolicLink()) {
        try { isDirectory = (await fs.stat(entryPath)).isDirectory(); } catch { continue; }
      }
      if (isDirectory) directories.push({ name: entry.name, path: entryPath });
    }
    directories.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
    const parentPath = path.dirname(currentPath);
    return { path: currentPath, parentPath: parentPath === currentPath ? null : parentPath, directories };
  } catch (err) {
    if (err.code === 'EACCES' || err.code === 'EPERM') {
      throw new Error('Permission denied. Allow the server to access this directory before selecting it.', { cause: err });
    }
    if (err.code === 'ENOENT') throw new Error('Directory not found. Check the path and try again.', { cause: err });
    if (err.code === 'ENOTDIR') throw new Error('The selected path is not a directory.', { cause: err });
    throw err;
  }
}