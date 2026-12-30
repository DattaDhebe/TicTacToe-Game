import { alias, playerId } from './players.mjs';
import { renderLeaderboard } from './leaderboard-svg.mjs';

const fields = 'name, wins, losses, draws, streak, best';
const order = 'wins DESC, streak DESC, best DESC, losses ASC, draws DESC, id ASC';
const eligible = 'wins + losses + draws > 0';
const top = `SELECT ${fields} FROM leaderboard WHERE ${eligible} ORDER BY ${order} LIMIT 10`;
// Rank only players with a completed game. Someone may choose a name before
// playing, or have a rank outside the ten rows returned to public viewers.
const personal = `WITH ranks AS (
  SELECT id, ROW_NUMBER() OVER (ORDER BY ${order}) AS rank FROM leaderboard WHERE ${eligible}
) SELECT rank, ${fields} FROM leaderboard LEFT JOIN ranks USING (id) WHERE player = ?`;
const noStore = { 'Cache-Control': 'no-store' };
const error = (message, status = 400) => Response.json({ error: message }, { status, headers: noStore });

export async function handleLeaderboard(request, db) {
  const url = new URL(request.url);
  const statements = [];
  let player;
  if (request.method === 'POST') {
    const origin = request.headers.get('Origin');
    if (origin && origin !== url.origin) return error('Use the game page.', 403);
    if (!/^application\/json\b/i.test(request.headers.get('Content-Type')) ||
        Number(request.headers.get('Content-Length')) > 1024) return error('Send a short JSON request.');
    const body = await request.json().catch(() => null);
    player = await playerId(body?.playerKey);
    if (!player) return error('Invalid browser key.');
    if (Object.keys(body).some(k => k !== 'name' && k !== 'playerKey')) return error('Unexpected field.');
    if (body.name !== undefined) {
      if (typeof body.name !== 'string') return error('Invalid public name.');
      const name = body.name.normalize('NFC').trim().replace(/ +/g, ' ');
      if (body.name !== '' && ([...name].length > 16 ||
          !/^[\p{L}\p{Nd}][\p{L}\p{M}\p{Nd} _-]*$/u.test(name))) {
        return error('Start with a letter or number. Use up to 16 letters, numbers, spaces, hyphens or underscores.');
      }
      statements.push(db.prepare(`INSERT INTO leaderboard (player, name) VALUES (?, ?)
        ON CONFLICT(player) DO UPDATE SET name = excluded.name`).bind(player, name || alias(player)));
    }
    statements.push(db.prepare(personal).bind(player));
  } else if (request.method !== 'GET' && request.method !== 'HEAD') {
    return error('Unsupported method.', 405);
  }

  // Name edits, a player's own position and the visible rows share one snapshot.
  statements.push(db.prepare(top).bind());
  const result = await db.batch(statements);
  const leaders = result.at(-1).results.map((row, i) => ({ rank: i + 1, ...row }));
  if (player) {
    const me = result.at(-2).results[0] ?? {
      rank: null, name: alias(player), wins: 0, losses: 0, draws: 0, streak: 0, best: 0,
    };
    return Response.json({ leaders, me }, { headers: noStore });
  }

  // GitHub Pages reads only the public list. The browser key is never sent cross-origin.
  const svg = url.searchParams.get('format') === 'svg';
  const content = svg ? renderLeaderboard(leaders) : JSON.stringify({ leaders });
  return new Response(request.method === 'HEAD' ? null : content, { headers: {
    'Content-Type': (svg ? 'image/svg+xml' : 'application/json') + '; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'no-cache, no-store, max-age=0, must-revalidate',
    'X-Content-Type-Options': 'nosniff',
  } });
}
