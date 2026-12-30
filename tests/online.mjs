// Run from the repository root with Node 22.13+ and Chrome. No production data.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { text } from 'node:stream/consumers';
import { handleRoom } from '../server/rooms.mjs';

// Adapt only the D1 calls used by handleRoom. SQLite executes the real queries.
const sqlite = new DatabaseSync(':memory:');
sqlite.exec(await readFile('server/schema.sql', 'utf8'));
const db = {
  prepare(sql) {
    const statement = sqlite.prepare(sql);
    return {
      bind: (...values) => ({
        first: async () => statement.get(...values) ?? null,
        run: async () => ({ meta: statement.run(...values) }),
      }),
    };
  },
};

const profiles = await mkdtemp(join(tmpdir(), 'tic-tac-toe-'));
const browsers = [];
const passed = new Set();
const done = Promise.withResolvers();

function launch(player, code = '') {
  const url = new URL('/tests/online.html', origin);
  if (code) url.searchParams.set('invite', code);
  const chrome = spawn(process.env.CHROME_BIN || 'google-chrome', [
    '--headless', '--disable-gpu', '--no-first-run',
    '--user-data-dir=' + join(profiles, player), url.href,
  ], { stdio: ['ignore', 'ignore', 'inherit'] });
  browsers.push(chrome);
  chrome.on('error', done.reject);
  chrome.on('exit', () => done.reject(new Error(player + ' browser exited early')));
}

const types = { js: 'text/javascript', css: 'text/css', woff: 'font/woff', svg: 'image/svg+xml' };
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, origin);
    const path = url.pathname;
    if (req.method === 'POST' && path === '/api/room') {
      const request = new Request(url, { method: 'POST', headers: req.headers, body: await text(req) });
      const reply = await handleRoom(request, db);
      res.writeHead(reply.status, Object.fromEntries(reply.headers)).end(await reply.text());
    } else if (req.method === 'POST' && path === '/report') {
      const { player, invite, error } = JSON.parse(await text(req));
      if (error) throw new Error(player + ': ' + error);
      if (invite && browsers.length === 1) {
        launch('guest', invite);
      } else {
        passed.add(player);
        if (passed.size === 2) done.resolve();
      }
      res.writeHead(204).end();
    } else if (path === '/') {
      const html = await readFile('docs/index.html', 'utf8');
      res.writeHead(200, { 'Content-Type': 'text/html' })
        .end(html.replace('<html lang="en">', '<html lang="en" data-rooms="true">'));
    } else if (path === '/tests/online.html') {
      res.writeHead(200, { 'Content-Type': 'text/html' }).end(await readFile('tests/online.html'));
    } else if (/^\/(?:art\/|fonts\/)?[\w.-]+\.(js|css|woff|svg)$/.test(path)) {
      const mime = types[path.split('.').pop()];
      res.writeHead(200, { 'Content-Type': mime }).end(await readFile('docs' + path));
    } else {
      res.writeHead(404).end();
    }
  } catch (error) {
    res.end();
    done.reject(error);
  }
});

server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
const timeout = setTimeout(() => done.reject(new Error('Timed out waiting for both players')), 60000);
try {
  launch('host');
  await done.promise;
  console.log('Both profiles passed room creation, invite, play, reconnect, win and rematch checks.');
} finally {
  clearTimeout(timeout);
  await Promise.all(browsers.map(async chrome => {
    if (!chrome.pid || chrome.exitCode !== null || chrome.signalCode !== null) return;
    const exited = once(chrome, 'exit');
    chrome.kill();
    const force = setTimeout(() => chrome.kill('SIGKILL'), 5000);
    await exited;
    clearTimeout(force);
  }));
  server.close();
  server.closeAllConnections();
  sqlite.close();
  await rm(profiles, { recursive: true, force: true, maxRetries: 5 });
}
