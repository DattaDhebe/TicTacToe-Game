import { playerCounts, getTotals } from './rooms.mjs';

const styles = {
  online: ['Players online', '#52e2c0', 135, '<circle cx="16" cy="15" r="5" fill="#52e2c0"/>'],
  waiting: ['Waiting for random match', '#ffda57', 216, '<path d="M9 10h3c4 0 5 10 9 10h3m-3-3 3 3-3 3M9 20h3q2 0 3-2m3-6q1-2 3-2h3m-3-3 3 3-3 3"/>'],
  players: ['Total players', '#b9aaff', 127, '<circle cx="16" cy="11" r="3"/><path d="M9 22a7 6 0 0 1 14 0"/>'],
  rounds: ['Rounds played', '#ff8793', 139, '<path d="M12 7v16m8-16v16M8 11h16M8 19h16"/>'],
  seconds: ['Time played', '#8edbff', 123, '<circle cx="16" cy="15" r="8"/><path d="M16 10v5l4 2"/>'],
};

function duration(seconds) {
  const minutes = Math.floor(seconds / 60);
  if (minutes >= 60) return Math.floor(minutes / 60) + 'h ' + minutes % 60 + 'm';
  return minutes ? minutes + 'm ' + seconds % 60 + 's' : seconds + 's';
}

// Only fixed labels and aggregate integers are rendered into these public images.
export async function handleBadge(request, db) {
  const stat = new URL(request.url).searchParams.get('stat');
  if (!Object.hasOwn(styles, stat)) return new Response(null, { status: 404 });
  const [label, color, left, icon] = styles[stat];
  let value = '–';
  try {
    const counts = stat === 'online' || stat === 'waiting'
      ? await playerCounts(db, Date.now()).first() : await getTotals(db);
    if (Number.isSafeInteger(counts[stat]) && counts[stat] >= 0) {
      value = stat === 'seconds' ? duration(counts[stat]) : String(counts[stat]);
    }
  } catch {
    // A failed lookup should never suggest that the queue is empty.
    console.error('Player count lookup failed');
  }
  const right = Math.max(38, 18 + 10 * value.length);
  const width = left + right;
  const title = label + ': ' + (value === '–' ? 'unavailable' : value);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="30" viewBox="0 0 ${width} 30" role="img" aria-label="${title}">
  <title>${title}</title>
  <rect width="${width}" height="30" rx="8" fill="#211e36"/>
  <path fill="${color}" d="M${left} 2h${right - 9}q7 0 7 7v12q0 7-7 7h-${right - 9}Z"/>
  <g stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none">${icon}</g>
  <g font-family="Verdana,Arial,sans-serif" font-weight="bold">
    <text x="30" y="20" fill="#fffdf6" font-size="13" textLength="${left - 42}" lengthAdjust="spacingAndGlyphs">${label}</text>
    <text x="${left + right / 2}" y="20" text-anchor="middle" fill="#211e36" font-size="15">${value}</text>
  </g>
</svg>`;
  return new Response(request.method === 'HEAD' ? null : svg, { headers: {
    'Content-Type': 'image/svg+xml; charset=utf-8',
    'Cache-Control': 'no-cache, no-store, max-age=0, must-revalidate',
    'X-Content-Type-Options': 'nosniff',
  } });
}
