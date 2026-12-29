'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { result, chooseMove } = require('../docs/engine.js');

// Use dots for empty squares in test positions. Frozen inputs catch mutations.
const position = pattern => Object.freeze([...pattern].map(c => c === '.' ? '' : c));
const levels = ['easy', 'medium', 'hard'];

test('all rows, columns and diagonals win for either mark', () => {
  const lines = ['012', '345', '678', '036', '147', '258', '048', '246'];
  for (const mark of ['X', 'O']) {
    for (const digits of lines) {
      const line = [...digits].map(Number);
      const board = Array(9).fill('');
      for (const i of line) board[i] = mark;
      assert.deepEqual(result(board), { winner: mark, line });
    }
  }
});

test('incomplete boards, draws and wins on the last move are distinct', () => {
  assert.equal(result(position('.........')), null);
  assert.equal(result(position('.OOOXXOXX')), null);
  assert.deepEqual(result(position('XOXXOOOXX')), { winner: null, line: [] });
  assert.deepEqual(result(position('XOOOXXOXX')), { winner: 'X', line: [0, 4, 8] });
});

test('every level plays only empty squares and stops on a win or draw', () => {
  for (const level of levels) {
    const board = position('X.O..X.O.');
    assert.equal(board[chooseMove(board, 'X', level)], '');
    assert.equal(chooseMove(position('XOXXOOOX.'), 'X', level), 8);
    assert.equal(chooseMove(position('XXX.O.O..'), 'O', level), null);
    assert.equal(chooseMove(position('XOXXOOOXX'), 'O', level), null);
  }
});

test('medium and hard take a win before blocking and block a lone threat', () => {
  for (const level of ['medium', 'hard']) {
    assert.equal(chooseMove(position('.OOXX.X..'), 'O', level), 0);
    assert.equal(chooseMove(position('.XX.O....'), 'O', level), 0);
  }
});

test('hard opens in the center and avoids the opposite-corners fork', () => {
  assert.equal(chooseMove(position('.........'), 'X', 'hard'), 4);
  const move = chooseMove(position('X...O...X'), 'O', 'hard');
  assert.ok([1, 3, 5, 7].includes(move));
});

for (const cpu of ['X', 'O']) {
  test(`hard as ${cpu} never loses against any legal sequence of replies`, t => {
    let wins = 0;
    let draws = 0;
    function explore(board, turn) {
      const end = result(board);
      if (end) {
        if (end.winner === null) draws++;
        else {
          assert.equal(end.winner, cpu, board.join('|'));
          wins++;
        }
        return;
      }

      const moves = turn === cpu
        ? [chooseMove(board, turn, 'hard')]
        : board.flatMap((cell, i) => cell === '' ? [i] : []);
      for (const move of moves) {
        assert.equal(board[move], '');
        const next = board.slice();
        next[move] = turn;
        explore(next, turn === 'X' ? 'O' : 'X');
      }
    }
    explore(position('.........'), 'X');
    assert.ok(wins > 0 && draws > 0);
    t.diagnostic(`${wins} wins, ${draws} draws, 0 losses`);
  });
}
