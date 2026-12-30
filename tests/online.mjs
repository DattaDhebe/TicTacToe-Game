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
const checkpoints = new Map();
const matches = new Map();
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
  const { player, invite, error, checkpoint, room, mark } = JSON.parse(await text(req));
  if (error) throw new Error(player + ': ' + error);
  if (invite && browsers.length === 1) {
    launch('guest', invite);
  } else if (checkpoint) {
    // Hold each transition until both players have observed the preceding counts.
    if (checkpoints.has(checkpoint)) {
      checkpoints.get(checkpoint)();
      checkpoints.delete(checkpoint);
    } else {
      await new Promise(resolve => checkpoints.set(checkpoint, resolve));
    }
  } else {
    matches.set(player, { room, mark });
    if (matches.size === 2) {
      const host = matches.get('host');
      const guest = matches.get('guest');
      if (!host.room || host.room !== guest.room || host.mark === guest.mark) {
        throw new Error('Profiles did not get opposite marks in the same random room');
      }
      done.resolve();
    }
  }
  res.writeHead(204).end();
  return true;
}

const { server, origin } = await startLocal({ testHandler, onError: done.reject });
const timeout = setTimeout(() => done.reject(new Error('Timed out waiting for both players')), 60000);
try {
  launch('host');
  await done.promise;
  console.log('Both profiles passed invite, reconnect, win, draw, rematch, live counts, cancellation and random play checks.');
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
