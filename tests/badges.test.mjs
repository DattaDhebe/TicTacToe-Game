import test from 'node:test';
import assert from 'node:assert/strict';
import { startLocal } from '../server/local.mjs';

async function fixture(t) {
  const { server, origin } = await startLocal();
  t.after(() => server.close());

  async function play(action, key, extra = {}) {
    const response = await fetch(origin + '/api/room', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, token: key.repeat(64), ...extra }),
    });
    assert.equal(response.status, 200);
    return response.json();
  }

  async function badge(stat, method = 'GET') {
    const response = await fetch(origin + '/api/badge?stat=' + stat, { method });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^image\/svg\+xml\b/i);
    assert.match(response.headers.get('cache-control'), /\bno-cache\b/i);
    return response.text();
  }

  async function counts(online, waiting) {
    const [players, queue] = await Promise.all([badge('online'), badge('waiting')]);
    assert.ok(players.includes('<title>Players online: ' + online + '</title>'), players);
    assert.ok(queue.includes('<title>Waiting for random match: ' + waiting + '</title>'), queue);
    return players + queue;
  }
  return { origin, badge, counts, play };
}

test('README badge requests never enroll visitors or extend an existing session', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const { origin, badge, counts, play } = await fixture(t);
  for (const stat of ['online', 'waiting', 'players', 'rounds', 'seconds']) assert.equal(await badge(stat, 'HEAD'), '');
  await counts(0, 0);
  await counts(0, 0);
  await play('presence', 'a');
  await play('random', 'b');
  t.mock.timers.tick(24_999);
  await counts(1, 1);
  t.mock.timers.tick(1);
  await counts(0, 0);
  for (const query of ['', '?stat=unknown']) {
    const response = await fetch(origin + '/api/badge' + query);
    assert.equal(response.status, 404);
  }
});

test('stats and cumulative badges count completed rounds without counting reads', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const { origin, play, badge, counts } = await fixture(t);
  async function totals(players, rounds, seconds, duration) {
    const response = await fetch(origin + '/api/stats');
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^application\/json/);
    assert.match(response.headers.get('cache-control'), /no-store/);
    assert.deepEqual(await response.json(), { players, rounds, seconds });
    for (const [stat, title] of [
      ['players', 'Total players: ' + players],
      ['rounds', 'Rounds played: ' + rounds],
      ['seconds', 'Time played: ' + duration],
    ]) {
      const image = await badge(stat);
      assert.ok(image.includes('<title>' + title + '</title>'), image);
      assert.doesNotMatch(image, /PrivateHost|PrivateGuest|[a-f]{64}/);
    }
  }
  await totals(0, 0, 0, '0s');
  const { code } = await play('create', 'a', { name: 'PrivateHost', playerKey: 'c'.repeat(64) });
  let game = await play('join', 'b', { code, name: 'PrivateGuest', playerKey: 'd'.repeat(64) });
  for (const [i, cell] of [0, 1, 4, 3, 8].entries()) {
    if (i) t.mock.timers.tick(16_000);
    if (i === 4) await totals(0, 0, 0, '0s');
    game = await play('move', i % 2 ? 'b' : 'a', { code, cell, revision: game.revision });
  }
  await totals(2, 1, 64, '1m 4s');
  await play('leave', 'a', { code });
  t.mock.timers.tick(10_000);
  await totals(2, 1, 64, '1m 4s');
  await counts(0, 0);
});

test('badges reflect random searches, cancellation and pairing while keeping private rooms hidden', async t => {
  const { play, counts } = await fixture(t);
  await play('presence', 'a');
  const host = await play('create', 'b', { name: 'PrivateHost' });
  await counts(1, 0);
  await play('presence', 'c');
  const search = await play('random', 'd');
  const images = await counts(2, 1);
  assert.doesNotMatch(images, /PrivateHost|[a-d]{64}/);
  assert.ok(!images.includes(host.code) && !images.includes(search.code));
  await play('leave', 'd', { code: search.code });
  await counts(2, 0);
  const first = await play('random', 'e');
  await counts(2, 1);
  await play('presence', 'f');
  const second = await play('random', '1');
  assert.equal(second.code, first.code);
  await counts(3, 0);
});
