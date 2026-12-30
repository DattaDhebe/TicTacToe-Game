// Run with Node 22.13+ and Chrome. Test routes exist only in this process.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import { startLocal } from '../server/local.mjs';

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

async function testHandler(req, res, path) {
  if (req.method === 'GET' && path === '/tests/online.html') {
    const page = await readFile(new URL('./online.html', import.meta.url));
    res.writeHead(200, { 'Content-Type': 'text/html' }).end(page);
    return true;
  }
  if (req.method !== 'POST' || path !== '/report') return false;
  const { player, invite, error } = JSON.parse(await text(req));
  if (error) throw new Error(player + ': ' + error);
  if (invite && browsers.length === 1) {
    launch('guest', invite);
  } else {
    passed.add(player);
    if (passed.size === 2) done.resolve();
  }
  res.writeHead(204).end();
  return true;
}

const { server, origin } = await startLocal({ testHandler, onError: done.reject });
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
  await rm(profiles, { recursive: true, force: true, maxRetries: 5 });
}
