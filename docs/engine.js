// A classic script so the game also runs by opening index.html directly.
const TicTacToe = (() => {
  'use strict';

  const lines = [
    [0, 1, 2], [3, 4, 5], [6, 7, 8],
    [0, 3, 6], [1, 4, 7], [2, 5, 8],
    [0, 4, 8], [2, 4, 6],
  ];
  // Break equally good choices in favor of the center, then the corners.
  const order = [4, 0, 2, 6, 8, 1, 3, 5, 7];
  const opponent = mark => mark === 'X' ? 'O' : 'X';
  const available = board => order.filter(i => board[i] === '');

  function result(board) {
    for (const [a, b, c] of lines) {
      if (board[a] && board[a] === board[b] && board[a] === board[c]) {
        return { winner: board[a], line: [a, b, c] };
      }
    }
    return board.includes('') ? null : { winner: null, line: [] };
  }

  function after(board, move, mark) {
    const next = board.slice();
    next[move] = mark;
    return next;
  }

  // Minimax from the side to move. Each turn reverses the score's sign.
  function solve(board, mark, cache) {
    const key = mark + board.join('|');
    if (cache.has(key)) return cache.get(key);

    const end = result(board);
    if (end) {
      // Only the previous player could have won. A quicker win scores more.
      return { score: end.winner ? -(available(board).length + 1) : 0 };
    }

    let best = { score: -Infinity };
    for (const move of available(board)) {
      const reply = solve(after(board, move, mark), opponent(mark), cache);
      if (-reply.score > best.score) best = { move, score: -reply.score };
    }
    cache.set(key, best);
    return best;
  }

  function chooseMove(board, mark, level = 'medium') {
    if (result(board)) return null;
    if (level === 'hard') return solve(board, mark, new Map()).move;

    const moves = available(board);
    if (level === 'medium') {
      for (const side of [mark, opponent(mark)]) {
        const move = moves.find(i => result(after(board, i, side))?.winner === side);
        if (move !== undefined) return move;
      }
    }
    return moves[Math.floor(Math.random() * moves.length)];
  }

  return { result, chooseMove };
})();

if (typeof module !== 'undefined') module.exports = TicTacToe;
