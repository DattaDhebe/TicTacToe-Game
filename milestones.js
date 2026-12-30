// The two hosts have separate browser storage. Every goal in a collection
// must be achievable using the modes on that host.
const Milestones = (() => {
  'use strict';
  const common = [
    ['debut', 'Game On', 'Finish a round', 'rounds', 1],
    ['crown', 'First Crown', 'Win a round', 'wins', 1],
    ['speed', 'High Five', 'Win on the fifth move', 'fast', 1],
    ['streak', 'On Fire', 'Win three in a row', 'best', 3],
    ['cat', 'Cat Collector', 'Draw three rounds', 'draws', 3],
    ['regular', 'Arcade Regular', 'Finish 10 rounds', 'rounds', 10],
    ['ace', 'Arcade Ace', 'Win 25 rounds', 'wins', 25],
  ];
  const online = [
    ['friend', 'Friendly Rival', 'Finish a private game', 'friend', 1],
    ['random', 'Wild Card', 'Finish a random match', 'random', 1],
    ['encore', 'Encore', 'Finish a rematch', 'rematches', 1],
  ];
  const offline = [
    ['local', 'Couch Club', 'Finish a shared-screen game', 'local', 1],
    ['medium', 'Bot Buster', 'Beat the Medium CPU', 'mediumWins', 1],
    ['hard', 'Diamond Defense', 'Draw against Hard', 'hardDraws', 1],
  ];

  function catalog(isOnline) {
    return common.concat(isOnline ? online : offline).map(([id, name, goal, stat, target]) =>
      ({ id, name, goal, stat, target }));
  }

  function restore(saved) {
    const stats = {};
    stats.recent = Array.isArray(saved?.recent) ? saved.recent.filter(id => typeof id === 'string').slice(-32) : [];
    for (const key of ['rounds', 'wins', 'losses', 'draws', 'playtimeMs', 'streak', 'best', 'fast', 'friend',
      'random', 'rematches', 'local', 'mediumWins', 'hardDraws']) {
      const n = saved?.[key];
      stats[key] = Number.isSafeInteger(n) && n >= 0 ? n : 0;
    }
    return stats;
  }

  function record(stats, { mode, result, moves, round, resultId, elapsedMs }) {
    if (resultId && stats.recent.includes(resultId)) return stats;
    const next = { ...stats, rounds: stats.rounds + 1 };
    if (resultId) next.recent = stats.recent.concat(resultId).slice(-32);
    if (Number.isSafeInteger(elapsedMs) && elapsedMs > 0) {
      next.playtimeMs = Math.min(Number.MAX_SAFE_INTEGER, stats.playtimeMs + elapsedMs);
    }
    if (result === 'draw') next.draws++;
    if (mode === 'local') {
      // Neither side belongs to the device owner in pass-and-play.
      next.local++;
      return next;
    }
    if (mode === 'friend' || mode === 'random') {
      next[mode]++;
      if (round > 1) next.rematches++;
    }
    if (result === 'win') {
      next.wins++;
      next.streak++;
      next.best = Math.max(next.best, next.streak);
      if (moves === 5) next.fast++;
      if (mode === 'medium') next.mediumWins++;
    } else {
      next.streak = 0;
      if (result === 'loss') next.losses++;
      if (mode === 'hard' && result === 'draw') next.hardDraws++;
    }
    return next;
  }

  function formatPlaytime(ms) {
    const seconds = Math.floor(ms / 1000);
    const pad = n => String(n).padStart(2, '0');
    return Math.floor(seconds / 3600) + ':' + pad(Math.floor(seconds / 60) % 60) + ':' + pad(seconds % 60);
  }
  return { catalog, restore, record, formatPlaytime };
})();

if (typeof module !== 'undefined') module.exports = Milestones;

function startBadges(isOnline) {
  const byId = id => document.getElementById(id);
  const button = byId('badges');
  const dialog = byId('badge-case');
  const catalog = Milestones.catalog(isOnline);
  const key = 'dhebe:badges:v1:' + (isOnline ? 'online' : 'offline');
  let stats = Milestones.restore();
  let pending = [];
  let toastTimer;
  let persistent = true;

  function load() {
    if (!persistent) return;
    try { stats = Milestones.restore(JSON.parse(localStorage.getItem(key))); }
    catch { /* Keep this session's progress when storage is restricted. */ }
  }

  const earned = (badge, values) => values[badge.stat] >= badge.target;
  function render() {
    const total = catalog.filter(b => earned(b, stats)).length;
    byId('badge-tally').textContent = total + '/' + catalog.length;
    button.title = total + ' of ' + catalog.length + ' badges earned';
    byId('badge-summary').textContent = total === catalog.length ? 'Collection complete!' : button.title;
    byId('badge-rounds').textContent = stats.rounds;
    byId('badge-wins').textContent = stats.wins;
    // A returning visitor can still have the original collection markup cached.
    if (byId('badge-playtime')) {
      byId('badge-losses').textContent = stats.losses;
      byId('badge-draws').textContent = stats.draws;
      byId('badge-playtime').textContent = Milestones.formatPlaytime(stats.playtimeMs);
    }
    byId('badge-best').textContent = stats.best;
    byId('badge-streak').textContent = stats.streak;
    byId('badge-list').replaceChildren(...catalog.map(b => {
      const item = document.createElement('li');
      item.dataset.medal = b.id;
      const done = earned(b, stats);
      item.classList.toggle('earned', done);
      const value = Math.min(stats[b.stat], b.target);
      // All text comes from the fixed catalog and validated integer counters.
      item.innerHTML = `<img alt="" width="52" height="58" src="art/medal-${b.id}.svg">
        <div><h3>${b.name}</h3><span>${b.goal}</span>
        <div class="badge-progress"><progress aria-label="${b.name}" max="${b.target}" value="${value}"></progress>
        <b>${done ? '✓ Earned' : value + ' / ' + b.target}</b></div></div>`;
      return item;
    }));
  }

  function award(round) {
    load();
    const next = Milestones.record(stats, round);
    if (next === stats) return;
    pending = catalog.filter(b => earned(b, next) && !earned(b, stats));
    stats = next;
    try { localStorage.setItem(key, JSON.stringify(stats)); }
    catch {
      persistent = false;
      byId('badge-storage').textContent = 'Progress is available in this tab until you reload.';
    }
    if (pending.length) button.classList.add('new-badges');
    render();
  }

  function finish(round) {
    // Two tabs in the same profile can receive the same result simultaneously.
    if (isOnline && navigator.locks) {
      navigator.locks.request(key, () => award(round)).catch(() => award(round));
    } else award(round);
  }

  function celebrate() {
    if (!pending.length) return;
    const toast = byId('badge-toast');
    const [badge, ...others] = pending;
    const image = new Image(42, 46);
    image.alt = '';
    image.src = 'art/medal-' + badge.id + '.svg';
    toast.replaceChildren(image, 'Unlocked ' + badge.name + (others.length ? ' + ' + others.length + ' more' : '!'));
    pending = [];
    clearTimeout(toastTimer);
    toast.hidden = false;
    toastTimer = setTimeout(() => { toast.hidden = true; }, 3400);
  }

  button.onclick = () => {
    button.classList.remove('new-badges');
    byId('badge-toast').hidden = true;
    dialog.showModal();
  };
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) { load(); render(); }
  });
  load();
  render();
  return { finish, celebrate };
}
