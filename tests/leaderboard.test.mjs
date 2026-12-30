import test from 'node:test';
import assert from 'node:assert/strict';
import { startLocal } from '../server/local.mjs';

const key = n => n.toString(16).padStart(64, '0');
const winX = [0, 3, 1, 4, 2];
const winO = [3, 0, 4, 1, 7, 2];
const draw = [0, 1, 2, 4, 3, 5, 7, 6, 8];

async function fixture(t) {
  const { server, origin } = await startLocal();
  t.after(() => server.close());
  const url = origin + '/api/leaderboard';
  const post = (path, body) => fetch(path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const privateData = /PrivateHost|PrivateGuest|[0-9a-f]{64}|"playerKey"|"id"|"token"/i;
  async function board(body, status = 200) {
    const response = await (body ? post(url, body) : fetch(url));
    const text = await response.text();
    assert.equal(response.status, status, text);
    assert.match(response.headers.get('content-type'), /^application\/json/);
    assert.doesNotMatch(text, privateData);
    return JSON.parse(text);
  }
  async function svg() {
    const response = await fetch(url + '?format=svg');
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^image\/svg\+xml/);
    const image = await response.text();
    assert.match(image, /<svg\b[^>]*xmlns="http:\/\/www.w3.org\/2000\/svg"[^>]*>[\s\S]*<\/svg>/);
    assert.doesNotMatch(image, privateData);
    assert.doesNotMatch(image, /<script|<foreignObject|href="https?:/i);
    return image;
  }

  let seat = 100;
  async function match(first, second, random = false) {
    const tokens = [key(++seat), key(++seat)];
    let state;
    const request = (side, action, extra) => post(origin + '/api/room', {
      action, token: tokens[side], code: state?.code, revision: state?.revision, ...extra,
    });
    async function send(...args) {
      const response = await request(...args);
      state = await response.json();
      assert.equal(response.status, 200, JSON.stringify(state));
    }
    await send(0, random ? 'random' : 'create', { name: 'PrivateHost', playerKey: first });
    await send(1, random ? 'random' : 'join', { name: 'PrivateGuest', playerKey: second });
    return {
      async play(cells, race = false) {
        for (const [i, cell] of cells.entries()) {
          const move = () => request(i % 2, 'move', { cell });
          if (race && i === cells.length - 1) {
            const pair = await Promise.all([move(), move()]);
            assert.deepEqual(pair.map(r => r.status).sort(), [200, 409]);
            assert.equal((await move()).status, 409);
            state = await pair.find(r => r.ok).json();
          } else {
            await send(i % 2, 'move', { cell });
          }
        }
        assert.ok(state.resultId);
      },
      async rematch() {
        await send(0, 'rematch');
        await send(1, 'rematch');
        tokens.reverse();
      },
    };
  }
  return { board, svg, match };
}

test('public handles are separate from private names, validated and resettable', async t => {
  const { board, match, svg } = await fixture(t);
  const playerKey = key(1);
  const { me } = await board({ playerKey });
  assert.ok(me.name);
  assert.deepEqual(me, { rank: null, name: me.name, wins: 0, losses: 0, draws: 0, streak: 0, best: 0 });
  await board({ playerKey: 'invalid' }, 400);
  const name = 'SixteenLettersAB';
  await board({ playerKey, name });
  for (const invalid of [name + 'C', '<script>']) await board({ playerKey, name: invalid }, 400);
  assert.equal((await board({ playerKey })).me.name, name);
  const game = await match(playerKey, key(2));
  assert.deepEqual(await board(), { leaders: [] });
  await game.play(winX);
  assert.equal((await board()).leaders[0].name, name);
  assert.ok((await svg()).includes(name));
  await board({ playerKey, name: '' });
  const reset = await board({ playerKey });
  assert.equal(reset.me.name, me.name);
  assert.deepEqual(reset.me, reset.leaders[0]);
});

test('concurrent final moves count once and streaks follow players when marks swap', async t => {
  const { match, board } = await fixture(t);
  await board({ playerKey: key(1), name: 'Mint' });
  await board({ playerKey: key(2), name: 'Coral' });
  const game = await match(key(1), key(2));
  await game.play(winX, true);
  await game.rematch();
  await game.play(winO);
  assert.deepEqual((await board()).leaders, [
    { rank: 1, name: 'Mint', wins: 2, losses: 0, draws: 0, streak: 2, best: 2 },
    { rank: 2, name: 'Coral', wins: 0, losses: 2, draws: 0, streak: 0, best: 0 },
  ]);
  await game.rematch();
  await game.play(winO);
  assert.equal((await board()).leaders[0].streak, 0);
  await game.rematch();
  await game.play(draw);
  assert.deepEqual((await board()).leaders, [
    { rank: 1, name: 'Mint', wins: 2, losses: 1, draws: 1, streak: 0, best: 2 },
    { rank: 2, name: 'Coral', wins: 1, losses: 2, draws: 1, streak: 0, best: 1 },
  ]);
});

test('self-play and legacy games stay unranked while random matches qualify', async t => {
  const { match, board } = await fixture(t);
  for (const keys of [[key(1), key(1)], [key(1)], [undefined, key(2)], []]) {
    await (await match(...keys)).play(winX);
  }
  assert.deepEqual(await board(), { leaders: [] });
  await (await match(key(1), key(2), true)).play(winX);
  const { leaders, me } = await board({ playerKey: key(1) });
  assert.equal(leaders.length, 2);
  assert.deepEqual(leaders[0], me);
  assert.equal(me.wins, 1);
  assert.equal(leaders[1].losses, 1);
});

test('ties use current streak, best streak, fewer losses, more draws and stable insertion order', async t => {
  const { match, board } = await fixture(t);
  const records = ['WLWD', 'WWLL', 'WLW', 'DLWW', 'WW', 'DWW', 'WW'];
  for (const [i, record] of records.entries()) {
    const playerKey = key(i + 1);
    await board({ playerKey, name: 'P' + (i + 1) });
    for (const result of record) {
      const game = await match(playerKey, key(20));
      await game.play({ W: winX, L: winO, D: draw }[result]);
    }
  }
  // The common opponent won five rounds. All seven challengers won two.
  const { leaders } = await board();
  assert.equal(leaders[0].wins, 5);
  assert.deepEqual(leaders.slice(1).map(p => p.name), ['P6', 'P5', 'P7', 'P4', 'P3', 'P2', 'P1']);
});

test('top ten stays bounded and players below it can still read their own rank', async t => {
  const { board, match } = await fixture(t);
  for (let i = 1; i <= 10; i++) await (await match(key(i), key(20))).play(winX);
  const { leaders } = await board();
  assert.deepEqual(leaders.map(p => p.rank), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  const result = await board({ playerKey: key(20) });
  assert.deepEqual(result.leaders, leaders);
  assert.equal(result.me.rank, 11);
  assert.equal(result.me.losses, 10);
});
