// Standalone SVG for the GitHub README. The supplied ranking is authoritative.
const ink = '#211e36';
const paper = '#fffdf6';
const medals = ['#ffda57', '#c9d9eb', '#ffa675'];
const columns = ['wins', 'losses', 'draws', 'streak', 'best'];
const center = index => 345 + 96 * index;
const rowHeight = 44;

function escapeName(value) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
  return value.replace(/[&<>"']/g, ch => entities[ch]);
}

function rankIcon(rank) {
  if (rank > 3) return `<text x="42" y="6">${rank}</text>`;
  return `<g stroke="${ink}" stroke-width="2" stroke-linejoin="round">
    <path fill="#ff7581" d="M33 6 30 18l6-2 4 3 2-10 2 10 4-3 6 2-3-12Z"/>
    <circle cx="42" cy="-2" r="13" fill="${medals[rank - 1]}"/>
    <path d="M33-4q1-5 6-7" fill="none" stroke="white" stroke-linecap="round"/>
    <text x="42" y="4" stroke="none" font-size="16">${rank}</text>
  </g>`;
}

function playerRow(player, index) {
  const rank = Number.isInteger(player.rank) && player.rank >= 1 && player.rank <= 10 ? player.rank : index + 1;
  const name = [...String(player.name).replace(/[\p{Cc}\p{Cs}\p{Bidi_Control}\uFFFE\uFFFF]/gu, '')]
    .slice(0, 16).join('');
  // Leave narrow names at full size. The clip also bounds unusually wide fallback glyphs.
  const units = [...name].reduce((sum, ch) => sum + (/^[A-VX-Za-z0-9 ]$/.test(ch) ? .76 : 1.08), 0);
  const size = Math.min(18, Math.floor(213 / Math.max(1, units)));
  const numbers = columns.map(key => Number.isSafeInteger(player[key]) && player[key] >= 0
    ? String(player[key]) : '–');
  const label = columns.map((key, i) => `${key} ${numbers[i]}`).join(', ');
  const y = 94 + rowHeight * index;
  return `<g transform="translate(0 ${y + rowHeight / 2})" role="group" aria-label="Rank ${rank}, ${escapeName(name)}, ${label}">
    <rect x="3" y="-22" width="794" height="44" fill="${rank === 1 ? '#fff2bd' : index % 2 ? '#f5f2ff' : paper}"/>
    ${rankIcon(rank)}
    <text x="78" y="6" text-anchor="start" font-size="${size}" direction="ltr" style="unicode-bidi:isolate" clip-path="url(#player)">${escapeName(name)}</text>
    <rect x="305" y="-14" width="80" height="28" rx="14" fill="${rank === 1 ? '#52e2c0' : '#bcf6e7'}"/>
    ${numbers.map((value, i) => {
      const fit = value.length > 6 ? ' textLength="66" lengthAdjust="spacingAndGlyphs"' : '';
      return `<text x="${center(i)}" y="6"${fit}>${value}</text>`;
    }).join('\n    ')}
  </g>`;
}

export function renderLeaderboard(leaders) {
  const rows = leaders.slice(0, 10);
  const footer = 94 + (rows.length ? rows.length * rowHeight : 88);
  const height = footer + 38;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="${height}" viewBox="0 0 800 ${height}" role="img" aria-labelledby="title description">
  <title id="title">Tic Tac Toe leaderboard</title>
  <desc id="description">${rows.length ? 'Streak shows consecutive wins now. Best shows the longest winning streak.' : 'No scores yet. Play a round to get started.'}</desc>
  <defs>
    <clipPath id="player"><rect x="76" y="-21" width="218" height="42"/></clipPath>
  </defs>
  <rect width="800" height="${height}" rx="20" fill="${ink}"/>
  <g font-family="Arial, sans-serif" font-size="18" font-weight="bold" fill="${ink}" text-anchor="middle" style="font-variant-numeric:tabular-nums">
    <g stroke="#ffda57" stroke-linejoin="round" stroke-width="3.6">
      <path d="M33 18H23q0 13 13 13m15-13h10q0 13-13 13" fill="none"/>
      <path d="M31 14h22q0 17-10 19v8h6v2H35v-2h6v-8Q31 31 31 14Z" fill="#ffda57"/>
      <path d="M35 18h7" stroke="#fff7c8" stroke-width="3" stroke-linecap="round"/>
    </g>
    <text x="78" y="38" font-size="25" fill="${paper}" text-anchor="start">Leaderboard</text>
    <g transform="translate(742 29) rotate(-10)" fill="none" stroke-width="7" stroke-linecap="round">
      <path d="m-22-9 17 18m0-18-17 18" stroke="#ff7581"/>
      <circle cx="17" cy="0" r="11" stroke="#52e2c0"/>
    </g>
    <rect x="3" y="58" width="794" height="36" fill="#dcd4ff"/>
    <g font-size="16">
      <text x="42" y="82">#</text>
      <text x="78" y="82" text-anchor="start">Player</text>
      ${columns.map((key, i) => `<text x="${center(i)}" y="82">${key[0].toUpperCase() + key.slice(1)}</text>`).join('\n      ')}
    </g>
    ${rows.length ? rows.map(playerRow).join('\n    ') : `<rect x="3" y="94" width="794" height="88" fill="${paper}"/>
    <text x="400" y="132" font-size="21">No scores yet</text>
    <text x="400" y="159" font-size="17" font-weight="normal">Play a round to get started.</text>`}
    <text x="400" y="${footer + 24}" fill="${paper}" font-size="15" font-weight="normal"><tspan fill="#52e2c0" font-weight="bold">Streak</tspan> · Current winning streak  <tspan fill="#ffda57" font-weight="bold">Best</tspan> · Longest winning streak</text>
  </g>
</svg>`;
}
