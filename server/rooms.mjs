import { alias, digest, playerId } from './players.mjs';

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
    code, revision, you, scores, board, ready, round, random: game.random === true,
    resultId: game.resultId, elapsedMs: game.elapsedMs,
    players: { X: seats.X.name, O: seats.O?.name ?? null },
    opponentOnline: !!other && now - other.seen < ONLINE,
  });
}

function newGame(player) {
  return {
    seats: { X: player, O: null }, round: 1, board: emptyBoard(),
    scores: { X: 0, O: 0, draw: 0 }, ready: { X: false, O: false },
  };
}

function newCode() {
  return Array.from(crypto.getRandomValues(new Uint8Array(10)), n => ALPHABET[n % 32]).join('');
}

async function create(db, player, now) {
  const game = newGame(player);
  for (let attempt = 0; attempt < 4; attempt++) {
    const code = newCode();
    const write = await db.prepare('INSERT OR IGNORE INTO rooms (code, revision, expires, data) VALUES (?, 1, ?, ?)')
      .bind(code, now + TTL, JSON.stringify(game)).run();
    if (write.meta.changes) return snapshot(code, 1, 'X', game, now);
  }
  return error(409, 'Please try creating a room again.');
}

// Only a single unpaired player needs to wait. The next opt-in claims that
// seat's opponent slot. Retrying after a lost response recovers the same game.
const randomRooms = `FROM rooms WHERE expires > ? AND json_extract(data, '$.random') = 1`;
const ownSeat = `(json_extract(data, '$.seats.X.id') = ? OR json_extract(data, '$.seats.O.id') = ?)`;
const waiting = `json_extract(data, '$.seats.O') IS NULL`;

// The badge endpoint can read this snapshot without registering a visitor.
export function playerCounts(db, now) {
  // Use the expiry index to inspect only the short lifetime of unmatched seats.
  return db.prepare(`SELECT
    (SELECT COUNT(*) FROM presence WHERE expires > ?) AS online,
    (SELECT COUNT(*) ${randomRooms} AND expires <= ? AND ${waiting}) AS waiting`)
    .bind(now, now, now + ONLINE);
}

// One anonymous heartbeat covers the lobby, queue and board. A room can
// survive for two hours, so counting occupied seats would include absent players.
async function presence(db, id, now) {
  const expires = now + ONLINE;
  const [, , counts] = await db.batch([
    db.prepare(`DELETE FROM presence WHERE id IN
      (SELECT id FROM presence WHERE expires <= ? ORDER BY expires LIMIT 32)`).bind(now),
    db.prepare(`INSERT INTO presence (id, expires) VALUES (?, ?)
      ON CONFLICT(id) DO UPDATE SET expires = excluded.expires
      WHERE presence.expires <= ?`).bind(id, expires, expires - HEARTBEAT),
    playerCounts(db, now),
  ]);
  return reply(counts.results[0]);
}

export function getTotals(db) {
  return db.prepare(`SELECT
    (SELECT COUNT(*) FROM players) AS players,
    COALESCE((SELECT rounds FROM totals WHERE id = 1), 0) AS rounds,
    COALESCE((SELECT CAST(elapsed_ms / 1000 AS INTEGER) FROM totals WHERE id = 1), 0) AS seconds`)
    .bind().first();
}

async function saveResult(db, update, code, game) {
  // The unique result ID guards every dependent write. If another move won
  // the race, none of these statements can count the losing request.
  const guard = `EXISTS (SELECT 1 FROM rooms WHERE code = ? AND json_extract(data, '$.resultId') = ?)`;
  const participant = seat => db.prepare(`INSERT OR IGNORE INTO players (id)
    SELECT ? WHERE ${guard}`).bind(seat.player, code, game.resultId);
  const outcome = result(game.board);
  const ranked = mark => {
    const player = game.seats[mark].player;
    const won = Number(outcome === mark);
    return db.prepare(`INSERT INTO leaderboard (player, name, wins, losses, draws, streak, best)
      SELECT ?, ?, ?, ?, ?, ?, ? WHERE ${guard}
      ON CONFLICT(player) DO UPDATE SET
        wins = wins + excluded.wins, losses = losses + excluded.losses, draws = draws + excluded.draws,
        streak = (streak + 1) * excluded.wins,
        best = MAX(best, (streak + 1) * excluded.wins)`)
      .bind(player, alias(player), won, Number(outcome === opposite(mark)), Number(outcome === 'draw'),
        won, won, code, game.resultId);
  };
  const [write] = await db.batch([
    update,
    participant(game.seats.X),
    participant(game.seats.O),
    // A two-tab game contributes to playtime, but cannot award a win against yourself.
    ...(game.seats.X.player === game.seats.O.player ? [] : [ranked('X'), ranked('O')]),
    db.prepare(`INSERT INTO totals (id, rounds, elapsed_ms)
      SELECT 1, 1, ? WHERE ${guard}
      ON CONFLICT(id) DO UPDATE SET rounds = rounds + 1, elapsed_ms = elapsed_ms + excluded.elapsed_ms`)
      .bind(game.elapsedMs, code, game.resultId),
  ]);
  return write;
}

async function match(db, id, player) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const now = Date.now();
    const prior = await db.prepare(`SELECT code, revision, data ${randomRooms} AND ${ownSeat} LIMIT 1`)
      .bind(now, id, id).first();
    if (prior) {
      const game = JSON.parse(prior.data);
      return snapshot(prior.code, prior.revision, game.seats.X.id === id ? 'X' : 'O', game, now);
    }

    const row = await db.prepare(`SELECT code, revision, data ${randomRooms} AND ${waiting} LIMIT 1`)
      .bind(now).first();
    if (row) {
      const game = JSON.parse(row.data);
      game.seats.O = { id, player, name: 'Owl', seen: now };
      const write = await db.prepare(`UPDATE rooms SET revision = revision + 1, expires = ?, data = ?
        WHERE code = ? AND data = ? AND expires > ?
        AND NOT EXISTS (SELECT 1 ${randomRooms} AND ${ownSeat})`)
        .bind(now + TTL, JSON.stringify(game), row.code, row.data, now, now, id, id).run();
      if (write.meta.changes) return snapshot(row.code, row.revision + 1, 'O', game, now);
    } else {
      const code = newCode();
      const game = { ...newGame({ id, player, name: 'Fox', seen: now }), random: true };
      // Check again inside the write. Two simultaneous arrivals cannot both
      // start waiting, even if both read an empty queue above.
      const write = await db.prepare(`INSERT OR IGNORE INTO rooms (code, revision, expires, data)
        SELECT ?, 1, ?, ? WHERE NOT EXISTS (SELECT 1 ${randomRooms} AND (${waiting} OR ${ownSeat}))`)
        .bind(code, now + ONLINE, JSON.stringify(game), now, id, id).run();
      if (write.meta.changes) return snapshot(code, 1, 'X', game, now);
    }
  }
  return error(409, 'Lots of players just joined. Please try again.');
}

export async function handleRoom(request, db) {
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) return error(403, 'Use the game page.');
  if (request.method !== 'POST' || !/^application\/json\b/i.test(request.headers.get('Content-Type')) ||
      Number(request.headers.get('Content-Length')) > 2048) return error(400, 'Send a JSON POST request.');
  const body = await request.json().catch(() => null);
  const { action, token, cell, revision } = body ?? {};
  if (!['presence', 'create', 'random', 'join', 'sync', 'move', 'rematch', 'leave'].includes(action)) return error(400, 'Invalid action.');
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/i.test(token)) return error(400, 'Invalid player key.');
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const validName = name && [...name].length <= 24 && !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(name);
  const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
  const newRoom = action === 'create' || action === 'random';
  if (!newRoom && action !== 'presence' && !/^[A-HJ-NP-Z2-9]{10}$/.test(code)) return error(400, 'Invalid room code.');
  if (action === 'move' && (!Number.isInteger(cell) || cell < 0 || cell > 8 ||
      !Number.isSafeInteger(revision) || revision < 1)) return error(400, 'Invalid move or revision.');

  // Store only a digest of each anonymous visitor or seat token.
  const id = await digest(token);
  if (action === 'presence') return presence(db, id, Date.now());
  // This optional, device-local value cannot grant a seat. Older clients and
  // the automated public smoke test play normally without entering the totals.
  let player;
  if ((newRoom || action === 'join') && body.playerKey !== undefined) {
    player = await playerId(body.playerKey);
    if (!player) return error(400, 'Invalid browser key.');
  }
  const badName = () => error(400, 'Use a name between 1 and 24 characters.');
  if (newRoom) {
    if (action === 'create' && !validName) return badName();
    const now = Date.now();
    await db.prepare(`DELETE FROM rooms WHERE code IN
      (SELECT code FROM rooms WHERE expires <= ? ORDER BY expires LIMIT 32)`).bind(now).run();
    return action === 'random' ? match(db, id, player) : create(db, { id, player, name, seen: now }, now);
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
    if (!you && action === 'join' && !game.random) {
      if (seats.O) return error(409, 'This room is full.');
      if (!validName) return badName();
      you = 'O';
      seats.O = { id, player, name, seen: now };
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
      game.started ??= now;
      board[cell] = you;
      const outcome = result(board);
      if (outcome) {
        scores[outcome]++;
        // Both tabs can recognize one result without saving an invite or seat key.
        game.resultId = crypto.randomUUID();
        game.elapsedMs = Math.max(0, now - game.started);
      }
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
        delete game.resultId;
        delete game.started;
        delete game.elapsedMs;
      }
    }

    const next = row.revision + Number(changed);
    if (changed || now - seats[you].seen >= HEARTBEAT) {
      seats[you].seen = now;
      // Compare data too: independent heartbeats share a revision. Retry on a race
      // so neither a presence update nor a competing move silently overwrites another.
      const lifetime = game.random && !seats.O ? ONLINE : TTL;
      const update = db.prepare(`UPDATE rooms SET revision = ?, expires = ?, data = ?
        WHERE code = ? AND revision = ? AND data = ?`)
        .bind(next, now + lifetime, JSON.stringify(game), code, row.revision, row.data);
      const counted = action === 'move' && game.resultId && seats.X.player && seats.O?.player;
      const write = counted ? await saveResult(db, update, code, game) : await update.run();
      if (!write.meta.changes) continue;
    }
    return snapshot(code, next, you, game, now);
  }
  return error(409, 'Room changed. Refresh and try again.');
}
