import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import {
  copyFile, cp, mkdir, mkdtempDisposable, readFile, symlink, writeFile,
} from 'node:fs/promises';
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
  const user = path.join(temp, 'data/default-user');
  const chatDir = path.join(user, 'chats/Guide');
  // Each server copy shares the test process but needs its own library.
  const key = Symbol.for('nexustavern.test-data-root');
  const previous = globalThis[key];
  globalThis[key] = user;
  t.after(() => {
    if (previous === undefined) delete globalThis[key];
    else globalThis[key] = previous;
  });
  await mkdir(user, { recursive: true });
  await writeFile(path.join(user, 'settings.json'), JSON.stringify({
    nexustavern_generation_settings: {
      squash_system_messages: false, new_chat_prompt: '', names_behavior: -1,
    },
  }));
  const load = (file) => import(pathToFileURL(path.join(temp, 'server', file)));
  return {
    temp, chatDir, load: (...files) => Promise.all(files.map(load)),
    async chat(chatFileName, metadata, messages) {
      const file = path.join(chatDir, chatFileName);
      const header = {
        chat_metadata: metadata, user_name: 'User', character_name: 'Guide',
      };
      const rows = [header, ...messages].map((row) => JSON.stringify(row));
      const baseline = `${rows.join('\n')}\n`;
      await mkdir(chatDir, { recursive: true });
      await writeFile(file, baseline);
      const key = { characterAvatar: 'Guide.png', chatFileName };
      return { key, baseline, read: () => readFile(file, 'utf8') };
    },
  };
}

export async function mountApi(t, routes) {
  const origin = await listen(t, routes);
  return async (method, route, body, status = 200) => {
    const response = await fetch(origin + route, {
      method, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' },
    });
    assert.equal(response.status, status, `${method} ${route}`);
    return response.json();
  };
}

export async function listen(t, routes) {
  const app = express();
  app.use(express.json());
  for (const [route, router] of Object.entries(routes)) app.use(route, router);
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
    server.closeAllConnections();
  }));
  await once(server, 'listening');
  return `http://127.0.0.1:${server.address().port}`;
}
