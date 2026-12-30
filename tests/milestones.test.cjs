const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { catalog, record, restore, formatPlaytime } = require('../docs/milestones.js');

function earned(stats, online) {
  return catalog(online).filter(b => stats[b.stat] >= b.target).map(b => b.id);
}

test('both collections have ten goals with the same artwork as the README', () => {
  const readme = readFileSync(join(__dirname, '../README.md'), 'utf8');
  const ids = new Set();
  for (const online of [false, true]) {
    const badges = catalog(online);
    assert.equal(new Set(badges.map(b => b.id)).size, 10);
    for (const { id, goal, stat } of badges) {
      ids.add(id);
      assert.equal(restore()[stat], 0, goal);
      const path = 'docs/art/medal-' + id + '.svg';
      assert.ok(readme.includes(path));
      assert.match(readFileSync(join(__dirname, '..', path), 'utf8'), /<svg /);
    }
  }
  assert.equal(ids.size, 13);
});

test('a fast win, three consecutive wins, a loss and a draw', () => {
  const win = { mode: 'medium', result: 'win', moves: 5 };
  let stats = record(restore(), win);
  assert.deepEqual(earned(stats, false), ['debut', 'crown', 'speed', 'medium']);
  stats = record(record(stats, win), win);
  assert.equal(stats.streak, 3);
  stats = record(stats, { mode: 'easy', result: 'loss' });
  assert.equal(stats.streak, 0);
  stats = record(record(stats, win), { mode: 'hard', result: 'draw' });
  assert.equal(stats.streak, 0);
  assert.equal(stats.best, 3);
  assert.equal(stats.losses, 1);
  assert.equal(stats.draws, 1);
  assert.ok(earned(stats, false).includes('streak'));
  assert.ok(earned(stats, false).includes('hard'));
});

test('same-screen rounds award shared milestones without personal wins or streak changes', () => {
  let stats = record(restore(), { mode: 'easy', result: 'win', moves: 7 });
  for (let i = 0; i < 9; i++) {
    stats = record(stats, { mode: 'local', result: i < 3 ? 'draw' : 'shared', moves: 5, elapsedMs: 500 });
  }
  assert.equal(stats.streak, 1);
  assert.equal(stats.wins, 1);
  assert.equal(stats.losses, 0);
  assert.equal(stats.draws, 3);
  assert.equal(stats.playtimeMs, 4500);
  assert.deepEqual(earned(stats, false), ['debut', 'crown', 'cat', 'regular', 'local']);
});

test('both tabs credit the same online result only once and a rematch counts separately', () => {
  let stats = restore();
  for (let i = 1; i <= 25; i++) {
    const round = { mode: i === 1 ? 'random' : 'friend', round: i, resultId: 'game-' + i };
    stats = record(stats, { ...round, result: 'win', moves: 7, elapsedMs: 1200 });
    stats = record(restore(JSON.parse(JSON.stringify(stats))), { ...round, result: 'loss', elapsedMs: 1200 });
    assert.equal(stats.rounds, i);
    assert.equal(stats.playtimeMs, i * 1200);
    assert.equal(stats.losses, 0);
    assert.equal(stats.streak, i);
    assert.equal(earned(stats, true).includes('ace'), i === 25);
  }
  assert.deepEqual(earned(stats, true), ['debut', 'crown', 'streak', 'regular', 'ace', 'friend', 'random', 'encore']);
});

test('older saves preserve medals and timing starts with the first measured round', () => {
  let stats = restore({ rounds: 2, draws: 1, wins: 1 });
  assert.equal(stats.playtimeMs, 0);
  assert.equal(stats.losses, 0);
  assert.equal(stats.wins, 1);
  assert.equal(stats.draws, 1);
  assert.ok(earned(stats, true).includes('crown'));
  stats = record(stats, { mode: 'friend', result: 'loss', elapsedMs: 9800 });
  stats = record(stats, { mode: 'random', result: 'draw', elapsedMs: 900 });
  assert.equal(stats.losses, 1);
  assert.equal(stats.draws, 2);
  assert.equal(stats.playtimeMs, 10700);
  for (const elapsedMs of [undefined, -1, '42', NaN, Infinity]) {
    assert.equal(restore({ playtimeMs: elapsedMs }).playtimeMs, 0);
    assert.equal(record(stats, { mode: 'friend', result: 'draw', elapsedMs }).playtimeMs, 10700);
  }
});

test('total playtime shows whole seconds and keeps hours beyond one day', () => {
  assert.equal(formatPlaytime(0), '0:00:00');
  assert.equal(formatPlaytime(59999), '0:00:59');
  assert.equal(formatPlaytime(60000), '0:01:00');
  assert.equal(formatPlaytime(3600000), '1:00:00');
  assert.equal(formatPlaytime(90123000), '25:02:03');
});
