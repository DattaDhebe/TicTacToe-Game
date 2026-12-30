'use strict';

// Only the multiplayer host uses a browser key. Pages and the downloadable
// game load the same public standings without sending any profile data.
function startLeaderboard(playerKey) {
  const id = key => document.getElementById(key);
  const dialog = id('leaderboard-dialog');
  if (!dialog) return;
  const endpoint = playerKey ? '/api/leaderboard'
    : new URL('/api/leaderboard', id('online').href).href;
  const rows = id('leaderboard-rows');
  const status = id('ranking-status');
  const feedback = id('ranking-feedback');
  const input = id('leaderboard-name');
  const save = id('ranking-save');
  const reset = id('ranking-reset');
  const error = id('ranking-error');
  const keys = ['rank', 'name', 'wins', 'losses', 'draws', 'streak', 'best'];
  let active, timer, savedName, lastRows, saving = false;

  function rowFor(player, rank) {
    const row = document.createElement('tr');
    row.dataset.rank = player.rank;
    if (rank === player.rank) row.setAttribute('aria-current', 'true');
    for (const key of keys) {
      const cell = document.createElement(key === 'name' ? 'th' : 'td');
      if (key === 'name') {
        cell.scope = 'row';
        cell.dir = 'auto';
      }
      const value = document.createElement('span');
      value.textContent = player[key];
      cell.append(value);
      row.append(cell);
    }
    return row;
  }

  function report(message, failed = false) {
    feedback.hidden = !message;
    feedback.textContent = message;
    feedback.classList.toggle('failed', failed);
  }

  function controls() {
    reset.disabled = input.disabled = saving || savedName === undefined;
    save.disabled = input.disabled || !input.value.trim() || input.value.trim() === savedName;
  }

  function show({ leaders, me }, edited) {
    const snapshot = JSON.stringify([leaders, me?.rank]);
    if (snapshot !== lastRows) {
      rows.replaceChildren(...leaders.map(entry => rowFor(entry, me?.rank)));
      lastRows = snapshot;
    }
    id('ranking-empty').hidden = leaders.length > 0;
    error.hidden = true;
    if (status.textContent !== 'Live') status.textContent = 'Live';
    status.classList.add('live');
    if (!me) return;
    id('ranking-profile').hidden = false;
    id('ranking-position').textContent = me.rank ? 'Your rank · #' + me.rank : 'Unranked';
    // Don't replace a name the player is typing when the table refreshes.
    if (edited || savedName === undefined || input.value === savedName) input.value = me.name;
    savedName = me.name;
    if (edited) report('Public name saved.');
  }

  async function update(name) {
    const edit = name !== undefined;
    if (!dialog.open || saving || (!edit && document.hidden)) return;
    clearTimeout(timer);
    active?.abort();
    const request = active = new AbortController();
    const timeout = setTimeout(() => request.abort(), 8500);
    if (edit) {
      saving = true;
      controls();
      report('Saving…');
    }
    try {
      const response = await fetch(endpoint, {
        cache: 'no-store', signal: request.signal, credentials: 'omit',
        ...(playerKey ? {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ playerKey: playerKey(), name }),
        } : {}),
      });
      const data = await response.json();
      if (active !== request) return;
      if (edit && response.status === 400) return report(data.error, true);
      if (!response.ok || !Array.isArray(data.leaders) || (playerKey && !data.me)) throw new Error();
      show(data, edit);
    } catch {
      if (active !== request) return;
      status.textContent = 'Paused';
      status.classList.remove('live');
      id('ranking-empty').hidden = true;
      error.textContent = 'Can’t refresh the leaderboard. Retrying in a few seconds.';
      error.hidden = false;
      if (edit) report('Couldn’t confirm the change. Check your name and retry.', true);
    } finally {
      clearTimeout(timeout);
      if (active === request) {
        active = null;
        saving = false;
        controls();
        if (dialog.open) timer = setTimeout(update, 5000);
      }
    }
  }

  input.oninput = () => { report(''); controls(); };
  id('leaderboard-form').onsubmit = event => {
    event.preventDefault();
    if (!save.disabled) update(input.value.trim());
  };
  reset.onclick = () => update('');
  dialog.addEventListener('close', () => {
    clearTimeout(timer);
    if (!saving) { active?.abort(); active = null; }
    if (location.hash === '#leaderboard') history.replaceState(null, '', location.pathname + location.search);
  });
  const open = () => {
    if (dialog.open) return;
    status.classList.remove('live');
    status.textContent = 'Loading';
    id('ranking-empty').hidden = error.hidden = true;
    if (savedName !== undefined) input.value = savedName;
    if (!saving) report('');
    dialog.showModal();
    update();
  };
  id('leaderboard').onclick = open;
  document.addEventListener('visibilitychange', () => { if (!document.hidden) update(); });
  window.addEventListener('online', () => update());
  if (location.hash === '#leaderboard') open();
}
