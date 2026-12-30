const TTL = 2 * 60 * 60_000;
const HEARTBEAT = 8_000;
const ONLINE = 25_000;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const emptyBoard = () => Array(9).fill('');
const opposite = side => side === 'X' ? 'O' : 'X';
const reply = (body, status = 200) => Response.json(body, {
  status, headers: { 'Cache-Control': 'no-store' },
});
const error = (status, message) => reply({ error: message }, status);

function result(board) {
  for (const [a, b, c] of ['012', '345', '678', '036', '147', '258', '048', '246']) {
    if (board[a] && board[a] === board[b] && board[a] === board[c]) return board[a];
  }
  return board.includes('') ? null : 'draw';
}

// Only project public fields. Neither seat identifiers nor timestamps go to the client.
function snapshot(code, revision, you, game, now) {
  const { seats, scores, board, ready, round } = game;
  const other = seats[opposite(you)];
  return reply({
    code, revision, you, scores, board, ready, round,
    players: { X: seats.X.name, O: seats.O?.name ?? null },
    opponentOnline: !!other && now - other.seen < ONLINE,
  });
}

async function create(db, player, now) {
  await db.prepare(`DELETE FROM rooms WHERE code IN
    (SELECT code FROM rooms WHERE expires <= ? ORDER BY expires LIMIT 32)`).bind(now).run();
  const game = {
    seats: { X: player, O: null }, round: 1, board: emptyBoard(),
    scores: { X: 0, O: 0, draw: 0 }, ready: { X: false, O: false },
  };
  for (let attempt = 0; attempt < 4; attempt++) {
    const code = Array.from(crypto.getRandomValues(new Uint8Array(10)), n => ALPHABET[n % 32]).join('');
    const write = await db.prepare('INSERT OR IGNORE INTO rooms (code, revision, expires, data) VALUES (?, 1, ?, ?)')
      .bind(code, now + TTL, JSON.stringify(game)).run();
    if (write.meta.changes) return snapshot(code, 1, 'X', game, now);
  }
  return error(409, 'Please try creating a room again.');
}

export async function handleRoom(request, db) {
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) return error(403, 'Use the game page.');
  if (request.method !== 'POST' || !/^application\/json\b/i.test(request.headers.get('Content-Type')) ||
      Number(request.headers.get('Content-Length')) > 2048) return error(400, 'Send a JSON POST request.');
  const body = await request.json().catch(() => null);
  const { action, token, cell, revision } = body ?? {};
  if (!['create', 'join', 'sync', 'move', 'rematch', 'leave'].includes(action)) return error(400, 'Invalid action.');
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/i.test(token)) return error(400, 'Invalid player key.');
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const validName = name && [...name].length <= 24 && !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(name);
  const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
  if (action !== 'create' && !/^[A-HJ-NP-Z2-9]{10}$/.test(code)) return error(400, 'Invalid room code.');
  if (action === 'move' && (!Number.isInteger(cell) || cell < 0 || cell > 8 ||
      !Number.isSafeInteger(revision) || revision < 1)) return error(400, 'Invalid move or revision.');

  // Only keep a digest of the random 256-bit seat token in storage.
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token.toLowerCase()));
  const id = btoa(String.fromCharCode(...new Uint8Array(digest)));
  const badName = () => error(400, 'Use a name between 1 and 24 characters.');
  if (action === 'create') {
    const now = Date.now();
    return validName ? create(db, { id, name, seen: now }, now) : badName();
  }

  for (let attempt = 0; attempt < 4; attempt++) {
    const now = Date.now();
    const row = await db.prepare('SELECT revision, data FROM rooms WHERE code = ? AND expires > ?')
      .bind(code, now).first();
    if (!row) return error(404, 'Room closed or expired.');
    const game = JSON.parse(row.data);
    const { seats, board, scores, ready } = game;
    let you = seats.X.id === id ? 'X' : seats.O?.id === id ? 'O' : null;
    let changed = false;
    if (!you && action === 'join') {
      if (seats.O) return error(409, 'This room is full.');
      if (!validName) return badName();
      you = 'O';
      seats.O = { id, name, seen: now };
      changed = true;
    }
    if (!you) return error(403, 'This player is not in the room.');

    if (action === 'leave') {
      const write = await db.prepare('DELETE FROM rooms WHERE code = ? AND revision = ? AND data = ?')
        .bind(code, row.revision, row.data).run();
      if (write.meta.changes) return reply({ closed: true });
      continue;
    }

    if (action === 'move') {
      if (revision !== row.revision) return error(409, 'Board changed. Refresh the room.');
      if (!seats.O) return error(409, 'Wait for another player.');
      if (result(board)) return error(409, 'The round is over.');
      if ((board.filter(Boolean).length % 2 ? 'O' : 'X') !== you) return error(409, 'Wait for your turn.');
      if (board[cell]) return error(409, 'That square is taken.');
      board[cell] = you;
      const outcome = result(board);
      if (outcome) scores[outcome]++;
      changed = true;
    }

    if (action === 'rematch') {
      if (!result(board)) return error(409, 'Finish the current round first.');
      // Simultaneous votes may both refer to the revision just before the first vote.
      const firstVote = row.revision - Number(ready.X || ready.O);
      if (revision !== undefined && revision !== row.revision && revision !== firstVote) {
        return error(409, 'Round changed. Refresh the room.');
      }
      changed = !ready[you];
      ready[you] = true;
      if (ready.X && ready.O) {
        [seats.X, seats.O] = [seats.O, seats.X];
        [scores.X, scores.O] = [scores.O, scores.X];
        you = opposite(you);
        game.board = emptyBoard();
        game.ready = { X: false, O: false };
        game.round++;
      }
    }

    const next = row.revision + Number(changed);
    if (changed || now - seats[you].seen >= HEARTBEAT) {
      seats[you].seen = now;
      // Compare data too: independent heartbeats share a revision. Retry on a race
      // so neither a presence update nor a competing move silently overwrites another.
      const write = await db.prepare(`UPDATE rooms SET revision = ?, expires = ?, data = ?
        WHERE code = ? AND revision = ? AND data = ?`)
        .bind(next, now + TTL, JSON.stringify(game), code, row.revision, row.data).run();
      if (!write.meta.changes) continue;
    }
    return snapshot(code, next, you, game, now);
  }
  return error(409, 'Room changed. Refresh and try again.');
}
