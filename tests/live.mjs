// Opt-in release check. Create one fresh room, play only in it, then close it.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

const origin = 'https://dhebe-tic-tac-toe.magicfoam4.chatgpt.site';
const host = randomBytes(32).toString('hex');
const guest = randomBytes(32).toString('hex');
let code;

async function request(path, options = {}) {
  const res = await fetch(origin + path, { ...options, redirect: 'error', signal: AbortSignal.timeout(15000) });
  assert.ok(res.ok, path + ' returned HTTP ' + res.status);
  return res;
}

async function play(token, action, values = {}) {
  const res = await request('/api/room', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, action, code, ...values }),
  });
  assert.match(res.headers.get('content-type'), /application\/json/);
  return res.json();
}

const html = await (await request('/')).text();
assert.ok(html.includes('data-rooms="true"') && html.includes('id="create-room"'), 'Online lobby is missing');
// Verify the random controls without putting a test player in the public queue.
assert.ok(html.includes('id="random-play"') && html.includes('id="cancel-search"'), 'Random play is missing');
assert.ok(html.includes('id="online-count"') && html.includes('id="waiting-count"'), 'Live counters are missing');
assert.ok(html.includes('id="draw-cat"'), 'Draw animation is missing');
assert.ok(html.includes('id="badge-case"'), 'Milestone collection is missing');
assert.ok(html.includes('id="leaderboard"') && html.includes('id="leaderboard-dialog"'), 'Leaderboard is missing');
for (const field of ['total-players', 'total-rounds', 'total-time', 'badge-playtime']) {
  assert.ok(html.includes('id="' + field + '"'), 'Missing record: ' + field);
}
const revision = html.match(/src="game\.js\?v=(\d+)"/)?.[1];
assert.ok(revision, 'Game script is missing a release number');
for (const script of ['engine', 'game', 'online', 'milestones', 'leaderboard']) {
  const asset = script + '.js?v=' + revision;
  assert.ok(html.includes('src="' + asset + '"'), 'Mixed game release: ' + script);
  const response = await request('/' + asset);
  assert.match(response.headers.get('content-type'), /javascript/);
  await response.text();
}
console.log('The lobby and scripts are available to visitors without a login.');

const stats = await request('/api/stats');
assert.match(stats.headers.get('content-type'), /^application\/json/);
assert.match(stats.headers.get('cache-control'), /no-store/);
const totals = await stats.json();
assert.deepEqual(Object.keys(totals).sort(), ['players', 'rounds', 'seconds']);
for (const value of Object.values(totals)) assert.ok(Number.isSafeInteger(value) && value >= 0);

// Public counts can change between requests while real players are playing.
for (const [stat, label] of Object.entries({
  online: 'Players online', waiting: 'Waiting for random match',
  players: 'Total players', rounds: 'Rounds played', seconds: 'Time played',
})) {
  const badge = await request('/api/badge?stat=' + stat);
  assert.match(badge.headers.get('content-type'), /^image\/svg\+xml/i);
  assert.match(badge.headers.get('cache-control'), /no-cache/);
  const value = stat === 'seconds' ? '[0-9]+(?:s|m [0-9]+s|h [0-9]+m)' : '[0-9]+';
  assert.match(await badge.text(), new RegExp('<title>' + label + ': ' + value + '</title>'));
}
console.log('The public stats endpoint and all five README badges are available.');

// Read the public ranking without creating a player or changing any names.
const rankings = await request('/api/leaderboard');
assert.match(rankings.headers.get('content-type'), /^application\/json/i);
const table = await rankings.json();
assert.deepEqual(Object.keys(table), ['leaders']);
assert.ok(Array.isArray(table.leaders) && table.leaders.length <= 10);
for (const [index, row] of table.leaders.entries()) {
  assert.deepEqual(Object.keys(row).sort(), ['best', 'draws', 'losses', 'name', 'rank', 'streak', 'wins']);
  assert.equal(row.rank, index + 1);
  assert.ok(typeof row.name === 'string' && row.name.trim());
  for (const field of ['wins', 'losses', 'draws', 'streak', 'best']) {
    assert.ok(Number.isSafeInteger(row[field]) && row[field] >= 0, 'Invalid public ' + field);
  }
  assert.ok(row.streak <= row.best && row.best <= row.wins);
}
const leaderboardImage = await request('/api/leaderboard?format=svg');
assert.match(leaderboardImage.headers.get('content-type'), /^image\/svg\+xml/i);
assert.match(leaderboardImage.headers.get('cache-control'), /no-cache/);
assert.match(await leaderboardImage.text(), /<title\b[^>]*>Tic Tac Toe leaderboard<\/title>/i);
console.log('The Top 10 leaderboard and its README image are available.');

// The client can fall back to a beep, so check that each real clip is deployed.
for (const result of ['win', 'loss', 'draw']) {
  const clip = await request('/sounds/' + result + '.mp3');
  assert.match(clip.headers.get('content-type'), /^audio\/(mpeg|mp3)/i);
  assert.ok((await clip.arrayBuffer()).byteLength > 0, 'Empty ' + result + ' sound');
}
console.log('The draw animation and all three sound effects are available.');

try {
  // Omit playerKey on both seats so this check cannot inflate public totals.
  const room = await play(host, 'create', { name: 'Test X' });
  code = room.code;
  assert.equal(room.random, false, 'Invite rooms must stay out of matchmaking');
  assert.equal(room.you, 'X');
  let state = await play(guest, 'join', { name: 'Test O' });
  assert.equal(state.you, 'O');
  for (const [index, cell] of [0, 1, 4, 3, 8].entries()) {
    state = await play(index % 2 ? guest : host, 'move', { cell, revision: state.revision });
  }
  const seen = await play(guest, 'sync');
  assert.deepEqual(seen.board, ['X', 'O', '', 'O', 'X', '', '', '', 'X']);
  assert.equal(seen.scores.X, 1);
  await play(host, 'rematch', { revision: seen.revision });
  const next = await play(guest, 'rematch', { revision: seen.revision });
  assert.equal(next.round, 2);
  assert.equal(next.you, 'X');
  assert.equal(next.scores.O, 1);
  console.log('Two anonymous players joined, finished a round and exchanged marks.');
} finally {
  if (code) {
    const result = await play(host, 'leave');
    assert.ok(result.closed);
    console.log('Test room removed.');
  }
}
