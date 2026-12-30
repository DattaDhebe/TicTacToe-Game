// Local online play with Node 22.13+. Every server gets a fresh in-memory database.
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { handleRoom, getTotals } from './rooms.mjs';
import { handleBadge } from './badges.mjs';
import { handleLeaderboard } from './leaderboard.mjs';

const types = { js: 'text/javascript', css: 'text/css', woff: 'font/woff', svg: 'image/svg+xml', mp3: 'audio/mpeg' };
const readAsset = path => readFile(new URL('../docs' + path, import.meta.url));

// Adapt the D1 operations used by the room handler to Node's built-in SQLite.
export function roomDatabase(sqlite) {
  return {
    async batch(statements) {
      sqlite.exec('BEGIN');
      try {
        const changes = sqlite.prepare('SELECT changes() AS changes');
        const rows = statements.map(statement => ({ results: statement.all(), meta: changes.get() }));
        sqlite.exec('COMMIT');
        return rows;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
    prepare(sql) {
      const statement = sqlite.prepare(sql);
      return {
        bind: (...values) => ({
          all: () => statement.all(...values),
          first: async () => statement.get(...values) ?? null,
          run: async () => ({ meta: statement.run(...values) }),
        }),
      };
    },
  };
}

export async function startLocal({ port = 0, testHandler, onError = console.error } = {}) {
  const schema = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(schema);
  const db = roomDatabase(sqlite);

  const server = createServer(async (req, res) => {
    try {
      const host = req.headers.host;
      const port = server.address().port;
      if (host !== '127.0.0.1:' + port && host !== 'localhost:' + port) {
        return res.writeHead(400).end();
      }
      const url = new URL('http://' + host + req.url);
      const path = url.pathname;
      if (path === '/api/leaderboard' || (req.method === 'POST' && path === '/api/room')) {
        const request = new Request(url, {
          method: req.method, headers: req.headers,
          ...(req.method === 'POST' ? { body: req, duplex: 'half' } : {}),
        });
        const reply = await (path === '/api/room' ? handleRoom : handleLeaderboard)(request, db);
        res.writeHead(reply.status, Object.fromEntries(reply.headers)).end(await reply.text());
        return;
      }
      if (req.method === 'GET' || req.method === 'HEAD') {
        if (path === '/api/stats') {
          return res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
            .end(JSON.stringify(await getTotals(db)));
        }
        if (path === '/api/badge') {
          const reply = await handleBadge(new Request(url, { method: req.method }), db);
          res.writeHead(reply.status, Object.fromEntries(reply.headers)).end(await reply.text());
          return;
        }
        if (path === '/' || path === '/index.html') {
          const html = (await readAsset('/index.html')).toString();
          return res.writeHead(200, { 'Content-Type': 'text/html' })
            .end(html.replace('<html lang="en">', '<html lang="en" data-rooms="true">'));
        }
        if (/^\/(?:art\/|fonts\/|sounds\/)?[\w.-]+\.(js|css|woff|svg|mp3)$/.test(path)) {
          const data = await readAsset(path);
          return res.writeHead(200, { 'Content-Type': types[path.split('.').pop()] }).end(data);
        }
      }
      if (testHandler && await testHandler(req, res, path)) return;
      res.writeHead(404).end();
    } catch (error) {
      if (error.code === 'ENOENT') return res.writeHead(404).end();
      onError(error);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });

  server.once('close', () => sqlite.close());
  try {
    server.listen(port, '127.0.0.1');
    await once(server, 'listening');
  } catch (error) {
    sqlite.close();
    throw error;
  }
  return { server, origin: 'http://127.0.0.1:' + server.address().port };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { origin } = await startLocal({ port: Number(process.env.PORT || 8787) }).catch(error => {
    if (process.env.PORT || error.code !== 'EADDRINUSE') throw error;
    return startLocal();
  });
  console.log('Open ' + origin + '/ in two browser profiles to play. Rooms disappear when you stop the server.');
}
