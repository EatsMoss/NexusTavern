import { once } from 'node:events';
import { copyFile, cp, mkdtempDisposable, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

export async function isolateServer(t) {
  const { path: temp, remove } = await mkdtempDisposable(
    path.join(tmpdir(), 'nt-server-'),
  );
  t.after(remove);
  await Promise.all([
    cp(path.join(root, 'server'), path.join(temp, 'server'), { recursive: true }),
    copyFile(path.join(root, 'package.json'), path.join(temp, 'package.json')),
    ...['src', 'node_modules'].map((name) => symlink(
      path.join(root, name), path.join(temp, name), 'junction',
    )),
  ]);
  return {
    temp,
    load: (file) => import(pathToFileURL(path.join(temp, 'server', file))),
  };
}

export async function listen(app, t) {
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
    server.closeAllConnections();
  }));
  await once(server, 'listening');
  return `http://127.0.0.1:${server.address().port}`;
}
