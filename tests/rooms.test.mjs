import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { getTotals, handleRoom } from '../server/rooms.mjs';
import { roomDatabase } from '../server/local.mjs';

const schema = readFileSync(new URL('../server/schema.sql', import.meta.url), 'utf8');
const [alice, bob, eve] = ['a', 'b', 'c'].map(c => c.repeat(64));
const [aliceKey, bobKey, eveKey] = ['d', 'e', 'f'].map(c => c.repeat(64));
const blank = Array(9).fill('');

function fixture(t) {
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  sql.exec(schema);
  let waitForPeer;
  const db = roomDatabase(sql);
  const prepare = db.prepare;
  db.prepare = query => ({
    bind(...args) {
      const stmt = prepare(query).bind(...args);
      const first = stmt.first;
      stmt.first = async () => {
        const row = await first();
        if (waitForPeer) await waitForPeer();
        return row;
      };
      return stmt;
    },
  });

  // Force both requests to read the same snapshot before either can write.
  function race(left, right) {
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    waitForPeer = () => {
      waitForPeer = () => { waitForPeer = null; release(); };
      return gate;
    };
    return Promise.all([left(), right()]);
  }

  let code;
  async function send(action, token, data = {}, status = 200) {
    const response = await handleRoom(new Request('https://game.test/api/room', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://game.test' },
      body: JSON.stringify({ action, token, code: ['random', 'presence'].includes(action) ? undefined : code, ...data }),
    }), db);
    const text = await response.text();
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.doesNotMatch(text, /[a-f]{64}|"id"|"seen"|"token"|"playerKey"/);
    const obj = JSON.parse(text);
    if (response.status !== 200) assert.deepEqual(Object.keys(obj), ['error']);
    if (status === null) return { status: response.status, ...obj };
    assert.equal(response.status, status, text);
    if (action === 'create' && status === 200) code = obj.code;
    return obj;
  }

  async function start(hostKey, guestKey) {
    await send('create', alice, { name: 'Alice', playerKey: hostKey });
    return send('join', bob, { name: 'Bob', playerKey: guestKey });
  }
  async function play(state, cells) {
    for (const cell of cells) {
      const side = state.board.filter(Boolean).length % 2 ? 'O' : 'X';
      state = await send('move', state.players[side] === 'Alice' ? alice : bob, { cell, revision: state.revision });
    }
    return state;
  }
  return { db, sql, send, start, race, play };
}

async function checkTotals(db, players, rounds, seconds) {
  assert.deepEqual({ ...await getTotals(db) }, { players, rounds, seconds });
}

test('totals exclude visitors, searches, abandoned rounds and games missing either browser key', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 100_000 });
  const { db, send, start, play } = fixture(t);
  await checkTotals(db, 0, 0, 0);
  await send('presence', alice);
  const search = await send('random', eve, { playerKey: eveKey });
  await checkTotals(db, 0, 0, 0);
  await send('leave', eve, { code: search.code });
  await play(await start(aliceKey, bobKey), [0, 3]);
  t.mock.timers.tick(5_000);
  await send('leave', alice);
  await checkTotals(db, 0, 0, 0);

  for (const keys of [[], [aliceKey], [undefined, bobKey]]) {
    const state = await play(await start(...keys), [0, 3, 1, 4]);
    t.mock.timers.tick(2_000);
    const finished = await play(state, [2]);
    assert.equal(finished.scores.X, 1);
    await checkTotals(db, 0, 0, 0);
    await send('leave', bob);
  }
});

test('totals record a raced winning move once, then time a rematch draw separately', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 100_000 });
  const { db, send, start, play, race } = fixture(t);
  const first = await start(aliceKey, bobKey);
  await send('move', bob, { cell: 0, revision: first.revision }, 409);
  t.mock.timers.tick(7_000);
  const state = await play(first, [0, 3, 1, 4]);
  t.mock.timers.tick(5_999);
  await checkTotals(db, 0, 0, 0);
  const win = () => send('move', alice, { cell: 2, revision: state.revision }, null);
  const outcomes = await race(win, win);
  assert.deepEqual(outcomes.map(r => r.status).sort(), [200, 409]);
  assert.equal((await win()).status, 409);
  await checkTotals(db, 2, 1, 5);

  t.mock.timers.tick(8_000);
  await send('rematch', alice);
  const second = await send('rematch', bob);
  assert.equal(second.you, 'X');
  t.mock.timers.tick(4_000);
  const last = await play(second, [0, 1, 2, 4, 3, 5, 7, 6]);
  t.mock.timers.tick(3_000);
  assert.equal((await play(last, [8])).scores.draw, 1);
  await checkTotals(db, 2, 2, 8);
  await send('leave', alice);
  await checkTotals(db, 2, 2, 8);
});

test('unique browsers persist across new room codes, seat tokens and game modes', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 100_000 });
  const { db, send, start, play } = fixture(t);
  const opening = await play(await start(aliceKey, bobKey), [0]);
  t.mock.timers.tick(2_000);
  await play(opening, [3, 1, 4, 2]);
  await send('leave', bob);
  await checkTotals(db, 2, 1, 2);

  // Alice returns with a new seat token. Eve is the only new browser.
  const returning = '1'.repeat(64);
  const { code } = await send('random', returning, { playerKey: aliceKey });
  t.mock.timers.tick(6_000);
  let game = await send('random', eve, { playerKey: eveKey });
  for (const [i, cell] of [0, 3, 1, 4, 2].entries()) {
    if (i) t.mock.timers.tick(1_000);
    game = await send('move', i % 2 ? eve : returning, { code, cell, revision: game.revision });
  }
  await send('leave', eve, { code });
  await checkTotals(db, 3, 2, 6);
});

test('reject invalid actions, malformed tokens, invalid names and foreign origins', async t => {
  const { send } = fixture(t);
  await send('invalid', alice, {}, 400);
  await send('presence', 'bad', {}, 400);
  await send('create', 'bad', { name: 'Alice' }, 400);
  for (const name of [' ', 'x'.repeat(25), 'a\nb', 42]) await send('create', alice, { name }, 400);
  await send('sync', alice, { code: '123' }, 400);
  const response = await handleRoom(new Request('https://game.test/api/room', {
    method: 'POST', headers: { Origin: 'https://elsewhere.test' },
  }));
  assert.equal(response.status, 403);
});

test('presence counts distinct active sessions and throttles heartbeat renewals', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 100_000 });
  const { send } = fixture(t);
  assert.deepEqual(await send('presence', alice), { online: 1, waiting: 0 });
  assert.deepEqual(await send('presence', bob), { online: 2, waiting: 0 });
  t.mock.timers.tick(7_999);
  assert.deepEqual(await send('presence', bob), { online: 2, waiting: 0 });
  t.mock.timers.tick(1);
  assert.deepEqual(await send('presence', alice), { online: 2, waiting: 0 });

  // Only Alice reached the eight-second renewal threshold. Bob expires first.
  t.mock.timers.tick(16_999);
  assert.deepEqual(await send('presence', eve), { online: 3, waiting: 0 });
  t.mock.timers.tick(1);
  assert.deepEqual(await send('presence', eve), { online: 2, waiting: 0 });
  t.mock.timers.tick(8_000);
  assert.deepEqual(await send('presence', eve), { online: 1, waiting: 0 });
  assert.deepEqual(await send('presence', bob), { online: 2, waiting: 0 });
});

test('presence reports only unmatched random searches and never exposes room details', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 100_000 });
  const { send } = fixture(t);
  // Each browser uses separate keys for its anonymous presence and its room seat.
  const [host, first, second] = ['d', 'e', 'f'].map(c => c.repeat(64));
  await send('presence', alice);
  await send('presence', bob);
  await send('create', host, { name: 'Private host' });
  assert.deepEqual(await send('presence', eve), { online: 3, waiting: 0 });
  const { code } = await send('random', first);
  assert.deepEqual(await send('presence', alice), { online: 3, waiting: 1 });
  await send('leave', first, { code });
  assert.deepEqual(await send('presence', alice), { online: 3, waiting: 0 });
  await send('random', first);
  await send('random', second);
  assert.deepEqual(await send('presence', alice), { online: 3, waiting: 0 });
});

test('presence excludes stale searches exactly when matchmaking stops accepting them', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 100_000 });
  const { send } = fixture(t);
  await send('presence', alice);
  await send('random', bob);
  t.mock.timers.tick(24_999);
  assert.deepEqual(await send('presence', eve), { online: 2, waiting: 1 });
  t.mock.timers.tick(1);
  assert.deepEqual(await send('presence', eve), { online: 1, waiting: 0 });
});

test('private seats, waiting for O, reconnects and leaving', async t => {
  const { send, sql } = fixture(t);
  const first = await send('create', alice, { name: ' Alice ' });
  assert.match(first.code, /^[A-HJ-NP-Z2-9]{10}$/);
  assert.deepEqual(first.players, { X: 'Alice', O: null });
  assert.equal(first.opponentOnline, false);
  assert.deepEqual(await send('join', alice), first);
  await send('move', alice, { cell: 0, revision: first.revision }, 409);
  const joined = await send('join', bob, { code: first.code.toLowerCase(), name: 'Bob' });
  assert.equal(joined.you, 'O');
  assert.equal(joined.opponentOnline, true);
  assert.deepEqual(await send('join', bob, { name: 'Renamed' }), joined);
  assert.doesNotMatch(sql.prepare('SELECT data FROM rooms').get().data, /[abc]{64}/);
  await send('join', eve, { name: 'Eve' }, 409);
  for (const action of ['sync', 'rematch', 'move', 'leave']) {
    await send(action, eve, { revision: joined.revision, cell: 0 }, 403);
  }
  assert.deepEqual(await send('leave', bob), { closed: true });
  await send('sync', alice, {}, 404);
});

test('random matches require opt-in and never use private rooms or real nicknames', async t => {
  const { send } = fixture(t);
  const privateRoom = await send('create', alice, { name: 'Alice' });
  const waiting = await send('random', bob, { name: 'Bob' });
  assert.equal(waiting.random, true);
  assert.notEqual(waiting.code, privateRoom.code);
  assert.equal(waiting.you, 'X');
  assert.ok(waiting.players.X);
  assert.notEqual(waiting.players.X, 'Bob');
  assert.equal(waiting.players.O, null);
  await send('join', eve, { code: waiting.code, name: 'Eve' }, 403);
  const opponent = await send('random', eve, { name: 'Eve' });
  assert.equal(opponent.code, waiting.code);
  assert.equal(opponent.you, 'O');
  assert.ok(opponent.players.O);
  assert.notEqual(opponent.players.O, 'Eve');
  assert.equal(opponent.players.X, waiting.players.X);
  assert.deepEqual(await send('sync', alice), privateRoom);
});

test('retrying random recovers the same seat through matching, play and a rematch', async t => {
  const { send } = fixture(t);
  const waiting = await send('random', alice);
  const { code } = waiting;
  assert.deepEqual(await send('random', alice), waiting);
  let state = await send('random', bob);
  assert.equal(state.code, code);
  assert.equal(state.random, true);
  assert.deepEqual(await send('random', bob), state);
  assert.deepEqual(await send('random', alice), { ...state, you: 'X' });
  for (const [i, cell] of [0, 3, 1, 4, 2].entries()) {
    state = await send('move', i % 2 ? bob : alice, { code, cell, revision: state.revision });
  }
  assert.deepEqual(state.scores, { X: 1, O: 0, draw: 0 });
  assert.ok(state.resultId);
  assert.equal((await send('sync', bob, { code })).resultId, state.resultId);
  await send('rematch', alice, { code, revision: state.revision });
  const next = await send('rematch', bob, { code, revision: state.revision });
  assert.equal(next.resultId, undefined);
  assert.equal(next.random, true);
  assert.equal(next.round, 2);
  assert.equal(next.you, 'X');
  assert.deepEqual(next.board, blank);
  assert.deepEqual(next.scores, { X: 0, O: 1, draw: 0 });
  assert.deepEqual(await send('random', alice), { ...next, you: 'O' });
});

test('leave cancels a search and only active waiters remain available after 25 seconds', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 100_000 });
  const { send } = fixture(t);
  const canceled = await send('random', alice);
  assert.deepEqual(await send('leave', alice, { code: canceled.code }), { closed: true });
  await send('sync', alice, { code: canceled.code }, 404);
  const stale = await send('random', bob);
  assert.equal(stale.players.O, null);
  t.mock.timers.tick(25_000);
  const active = await send('random', eve);
  assert.notEqual(active.code, stale.code);
  assert.equal(active.players.O, null);
  await send('sync', bob, { code: stale.code }, 404);
  t.mock.timers.tick(18_000);
  await send('sync', eve, { code: active.code });
  t.mock.timers.tick(18_000);
  const match = await send('random', alice);
  assert.equal(match.code, active.code);
  assert.equal(match.you, 'O');
  assert.equal(match.opponentOnline, true);
});

test('simultaneous arrivals pair once and a double click cannot match itself', async t => {
  const { send, race } = fixture(t);
  const [first, second] = await race(() => send('random', alice), () => send('random', bob));
  assert.equal(first.code, second.code);
  assert.notEqual(first.you, second.you);
  const [one, two] = await race(() => send('random', eve), () => send('random', eve));
  assert.deepEqual(one, two);
  assert.notEqual(one.code, first.code);
  assert.equal(one.players.O, null);
});

test('concurrent random opponents cannot claim the same seat', async t => {
  const { send, race } = fixture(t);
  const { code } = await send('random', alice);
  const tokens = [bob, eve];
  const entrants = await race(...tokens.map(token => () => send('random', token)));
  const joined = entrants.findIndex(state => state.code === code);
  assert.ok(joined >= 0);
  assert.equal(entrants[joined].you, 'O');
  assert.notEqual(entrants[1 - joined].code, code);
  assert.equal(entrants[1 - joined].players.O, null);
  assert.deepEqual(await send('sync', tokens[joined], { code }), entrants[joined]);
  await send('sync', tokens[1 - joined], { code }, 403);
});

test('only one simultaneous join and one simultaneous move succeed', async t => {
  const { send, race } = fixture(t);
  await send('create', alice, { name: 'Alice' });
  const joins = await race(...[bob, eve].map(token => () => send('join', token, { name: 'Guest' }, null)));
  assert.deepEqual(joins.map(j => j.status).sort(), [200, 409]);
  const { revision } = await send('sync', alice);
  const moves = await race(...[0, 1].map(cell => () => send('move', alice, { revision, cell }, null)));
  assert.deepEqual(moves.map(m => m.status).sort(), [200, 409]);
  const state = await send('sync', alice);
  assert.equal(state.revision, revision + 1);
  assert.deepEqual(state.board.filter(Boolean), ['X']);
});

test('validate cells, turn, revision, occupancy and completed rounds', async t => {
  const { send, start, play } = fixture(t);
  const startState = await start();
  const { revision } = startState;
  for (const cell of [-1, 9, 1.5, '4', null]) await send('move', alice, { cell, revision }, 400);
  await send('move', alice, { cell: 1 }, 400);
  await send('move', bob, { cell: 1, revision }, 409);
  await send('rematch', alice, {}, 409);
  const state = await play(startState, [4]);
  await send('move', bob, { cell: 0, revision }, 409);
  await send('move', bob, { cell: 4, revision: state.revision }, 409);
  const won = await play(state, [1, 0, 2, 8]);
  await send('move', bob, { cell: 3, revision: won.revision }, 409);
  assert.deepEqual((await send('sync', alice)).scores, { X: 1, O: 0, draw: 0 });
});

test('both votes are required, seats alternate, player wins and draws persist', async t => {
  const { send, start, play, race } = fixture(t);
  const win = await play(await start(), [0, 3, 1, 4, 2]);
  const vote = await send('rematch', alice, { revision: win.revision });
  assert.deepEqual(vote.ready, { X: true, O: false });
  assert.deepEqual(await send('rematch', alice, { revision: win.revision }), vote);
  const second = await send('rematch', bob, { revision: vote.revision });
  assert.equal(second.you, 'X');
  assert.equal(second.round, 2);
  assert.deepEqual(second.players, { X: 'Bob', O: 'Alice' });
  assert.deepEqual(second.ready, { X: false, O: false });
  assert.deepEqual(second.scores, { X: 0, O: 1, draw: 0 });
  assert.deepEqual(second.board, blank);
  const draw = await play(second, [0, 1, 2, 4, 3, 5, 7, 6, 8]);
  await send('rematch', bob, { revision: win.revision }, 409);
  await race(...[alice, bob].map(token => () => send('rematch', token, { revision: draw.revision })));
  const third = await send('sync', alice);
  assert.equal(third.round, 3);
  assert.equal(third.you, 'X');
  assert.deepEqual(third.scores, { X: 1, O: 0, draw: 1 });
});

test('heartbeats are throttled, survive races and let the same players reconnect', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 100_000 });
  const { send, sql, start, race } = fixture(t);
  const { revision } = await start();
  const expires = () => sql.prepare('SELECT expires FROM rooms').get().expires;
  const initial = expires();
  t.mock.timers.tick(7900);
  await send('sync', alice);
  assert.equal(expires(), initial);
  t.mock.timers.tick(18_000);
  assert.equal((await send('sync', alice)).opponentOnline, false);
  await send('join', eve, { name: 'Eve' }, 409);
  await send('sync', bob);
  assert.equal((await send('sync', alice)).opponentOnline, true);
  t.mock.timers.tick(26_000);
  await race(() => send('sync', alice), () => send('sync', bob));
  for (const token of [alice, bob]) {
    const state = await send('sync', token);
    assert.equal(state.opponentOnline, true);
    assert.equal(state.revision, revision);
  }
  assert.equal(expires(), initial + 51_900);
});

test('inactive rooms expire after two hours, with bounded cleanup on creation', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 100_000 });
  const { send, sql, start } = fixture(t);
  await start();
  t.mock.timers.tick(7_200_000);
  await send('sync', alice, {}, 404);
  const insert = sql.prepare("INSERT INTO rooms VALUES (?, 1, 0, '{}')");
  for (let i = 0; i < 40; i++) insert.run(String(i));
  await send('create', bob, { name: 'Bob' });
  assert.equal(sql.prepare('SELECT count(*) AS n FROM rooms').get().n, 10);
});
