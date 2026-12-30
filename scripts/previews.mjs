// Render self-contained, script-free README images from the game's inline SVGs.
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const html = readFileSync(new URL('docs/index.html', root), 'utf8');
const css = readFileSync(new URL('docs/reaction.css', root), 'utf8');
const symbols = html.match(/<symbol id="(?:star|spark)"[^]*?<\/symbol>/g).join('\n');
const previews = {
  win: ['happy', 'Congratulations!', 'You win!', '#fff9d7', '#ffbd42', 'cheer'],
  loss: ['sad', 'You lost!', 'Better luck next round!', '#e6f5ff', '#9294e9', 'droop drip'],
  draw: ['thief', "It's a draw!", 'The cat stole the trophy!', '#ffffe5', '#77ebcf', 'pounce grab shimmy nod flick glint'],
};

function motion(result, names) {
  const frames = names.split(' ').map(name => {
    const start = css.indexOf('@keyframes ' + name + ' {');
    if (start < 0) throw Error('Missing animation ' + name);
    return css.slice(start, css.indexOf('\n@', start));
  });
  const rules = css.split('\n').filter(line => result === 'draw'
    ? /^\.(cat-|glint)/.test(line) : result === 'loss' && line.startsWith('.tear'));
  if (result !== 'draw') {
    const animation = result === 'win' ? 'cheer .79s' : 'droop 1.25s';
    rules.push(`.face { transform-origin: 120px 120px; animation: ${animation} ease-in-out infinite; }`);
  }
  return [...rules, ...frames].join('\n');
}

// Repeat the tile above and below the card so even pieces crossing a seam loop smoothly.
function shower(result) {
  const count = 28;
  return Array.from({ length: count }, (_, i) => {
    // Advance by the golden ratio’s fractional part across the card at each vertical step.
    const x = 15 + Math.floor((i * 0.618034 % 1) * 390);
    const y = Math.round((i + .5) * 400 / count);
    const color = ['#ff726b', '#69e4c6', '#9e8bff', '#fffdf6'][i % 4];
    let shape = `<rect x="-5" y="-9" width="10" height="18" rx="2" fill="${color}" stroke-width="2"/>`;
    if (result === 'loss') shape = '<path d="M0-9Q14 7 0 8Q-12 7 0-9" fill="#edfaff" stroke="none"/>';
    if (result === 'draw') shape = i % 2 ? '<circle r="8" stroke="#4a6bc6"/>' :
      '<path d="M-7-7 7 7M7-7-7 7" stroke="#ff726b"/>';
    const angle = result === 'loss' ? 24 : i * 53;
    return `<g transform="translate(${x} ${y}) rotate(${angle})">${shape}</g>`;
  }).join('\n');
}

for (const [result, [face, title, message, light, dark, names]] of Object.entries(previews)) {
  const art = html.split(`<span class="face ${face}">`)[1].split('</svg>')[0].split(/<svg[^>]*>/)[1].trim().replace(/^ {10}/gm, '');
  const [width, height] = result === 'draw' ? [320, 264] : [240, 240];
  const banner = result === 'win' ? 162 : 350;
  const image = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 400" width="420" height="400" color="#211e36">
<title>${title} ${message}</title>
<style>
${motion(result, names)}
.fall { animation: fall ${result === 'loss' ? '1.3s' : '3.2s'} linear infinite; }
@keyframes fall { to { transform: translateY(400px); } }
@media (prefers-reduced-motion: reduce) { * { animation: none !important; } }
</style>
<defs>
${symbols}
<radialGradient id="sky" cy="43%" r="69%">
  <stop offset=".18" stop-color="${light}"/><stop offset="1" stop-color="${dark}"/>
</radialGradient>
<rect id="card" x="3" y="3" width="414" height="394" rx="32"/>
<clipPath id="window"><use href="#card"/></clipPath>
<g id="drops">
${shower(result)}
</g>
</defs>
<g clip-path="url(#window)" fill="none" stroke="currentColor" stroke-width="4" stroke-linejoin="round" stroke-linecap="round">
  <use href="#card" fill="url(#sky)" stroke="none"/>
  <g class="fall" opacity=".8"><use href="#drops" y="-800"/><use href="#drops" y="-400"/><use href="#drops"/><use href="#drops" y="400"/></g>
  <svg x="${(420 - width) / 2}" y="${result === 'draw' ? 10 : 22}" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" overflow="visible">
    <g class="face">
${art}
    </g>
  </svg>
  <g text-anchor="middle" font-family="Arial, sans-serif" font-weight="bold" fill="#fffdf6">
    <text x="210" y="311" font-size="${result === 'win' ? 42 : 54}" letter-spacing="-1.5" stroke-width="9" paint-order="stroke" transform="rotate(-2 210 300)">${title}</text>
    <g transform="rotate(2 210 355)" stroke="none">
      <rect x="${(420 - banner) / 2}" y="332" width="${banner}" height="46" rx="14" fill="currentColor"/>
      <text x="210" y="364" font-size="26">${message}</text>
    </g>
  </g>
</g>
<use href="#card" fill="none" stroke="currentColor" stroke-width="6"/>
</svg>
`;
  writeFileSync(new URL('assets/' + result + '.svg', root), image);
}
