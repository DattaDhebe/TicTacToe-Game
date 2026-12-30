'use strict';

// The online host serves the same board with data-rooms="true" and a same-origin API.
function startOnlineGame({ drawBoard, confirmAction, effect, showReaction, closeReaction }) {

  const id = key => document.getElementById(key);
  const nickname = id('player-name');
  const codeField = id('room-input');
  const codePattern = /^[A-HJ-NP-Z2-9]{10}$/;
  const rematch = id('rematch');
  const lobbyError = id('room-error');
  const community = id('community');
  const sessionKey = code => 'dhebe:room:' + code;
  const read = key => { try { return sessionStorage.getItem(key); } catch { return null; } };
  function remember(key, value) {
    try {
      if (value) sessionStorage.setItem(key, value);
      else sessionStorage.removeItem(key);
    } catch { /* Network reconnect still works in this tab without storage. */ }
  }

  let room = null;
  let seat = null;
  let pollTimer, feedbackTimer, controller;
  let busy = false;
  let failures = 0;
  let notice = '';

  function setText(node, value) {
    if (node.textContent !== String(value)) node.textContent = value;
  }

  // A reload or a change of rooms should not count as another player.
  // Keep this short-lived presence separate from the keys that grant seats.
  const visitor = read('dhebe:presence') || newToken();
  remember('dhebe:presence', visitor);
  let countTimer, countRequest;

  // Entering a game or opening Top 10 creates a persistent browser profile.
  // Neither a room nickname nor a seat token identifies a returning player.
  let temporaryKey;
  function playerKey() {
    try {
      const saved = localStorage.getItem('dhebe:player');
      if (/^[a-f0-9]{64}$/.test(saved)) return saved;
      const value = newToken();
      localStorage.setItem('dhebe:player', value);
      return value;
    } catch {
      return temporaryKey ??= newToken();
    }
  }

  async function refreshTotals() {
    if (!community || community.hidden || document.hidden) return;
    try {
      const response = await fetch('/api/stats', { cache: 'no-store', signal: AbortSignal.timeout(8000) });
      const { players, rounds, seconds } = await response.json();
      if (!response.ok || ![players, rounds, seconds].every(n => Number.isSafeInteger(n) && n >= 0)) {
        throw new Error('Missing totals');
      }
      const minutes = Math.floor(seconds / 60);
      setText(id('total-players'), players.toLocaleString());
      setText(id('total-rounds'), rounds.toLocaleString());
      setText(id('total-time'), minutes >= 60 ? Math.floor(minutes / 60) + 'h ' + minutes % 60 + 'm'
        : minutes ? minutes + 'm ' + seconds % 60 + 's' : seconds + 's');
    } catch {
      for (const key of ['total-players', 'total-rounds', 'total-time']) setText(id(key), '–');
    }
  }
  setInterval(refreshTotals, 30_000);

  function displayCounts(state, online = '–', waiting = '–') {
    id('live-counts').dataset.state = state;
    setText(id('online-count'), online);
    setText(id('waiting-count'), waiting);
    setText(id('counts-status'), state === 'live' ? '' : 'Player counts unavailable');
  }

  // Poll independently so a slow count can never lock the board or delay a move.
  async function refreshCounts() {
    clearTimeout(countTimer);
    countRequest?.abort();
    const current = countRequest = new AbortController();
    const timeout = setTimeout(() => current.abort(), 6000);
    let delay = document.hidden ? 8000 : 2500;
    try {
      const response = await fetch('/api/room', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'presence', token: visitor }),
        cache: 'no-store', signal: current.signal,
      });
      const { online, waiting } = await response.json();
      if (!response.ok || ![online, waiting].every(n => Number.isSafeInteger(n) && n >= 0)) {
        throw new Error('Player counts unavailable');
      }
      if (current === countRequest) displayCounts('live', online, waiting);
    } catch {
      if (current === countRequest) displayCounts('unavailable');
      delay = 8000;
    } finally {
      clearTimeout(timeout);
      if (current === countRequest) countTimer = setTimeout(refreshCounts, delay);
    }
  }

  if (typeof startLeaderboard === 'function') startLeaderboard(playerKey);

  const searching = state => state?.random && state.players.O === null;

  function showView(state) {
    const playing = !!state && !searching(state);
    id('lobby').hidden = !!state;
    if (community) community.hidden = !!state;
    if (!state) refreshTotals();
    id('offline-link').hidden = !!state;
    id('searching').hidden = !searching(state);
    id('invite-tools').hidden = !!state?.random;
    for (const key of ['online-panel', 'room-actions', 'stage']) id(key).hidden = !playing;
    document.querySelector('.tally').hidden = !playing;
    id('round-number').hidden = !playing;
    document.body.classList.toggle('in-room', playing);
    refreshCounts();
  }

  function inviteView(code, error = '') {
    codeField.value = code;
    id('random-options').hidden = !!code;
    id('create-options').hidden = !!code;
    id('other-room').hidden = !code;
    setText(id('lobby-title'), code ? 'Join a friend' : 'Play online');
    setText(id('code-label'), code ? 'Room code' : 'Or join with a room code');
    setText(lobbyError, error);
    lobbyError.hidden = !error;
    showView(null);
  }

  function roomUrl() {
    return location.origin + '/#room=' + room.code;
  }

  function render() {
    if (!room) return;
    if (searching(room)) {
      setText(id('search-title'), failures ? 'Reconnecting…' : 'Finding a player…');
      id('cancel-search').disabled = busy;
      return;
    }
    const { you, players, scores, board, round, ready, opponentOnline, code } = room;
    const other = you === 'X' ? 'O' : 'X';
    const end = TicTacToe.result(board);
    const turn = board.filter(Boolean).length % 2 ? 'O' : 'X';
    const solo = players.O === null;
    const locked = busy || !!failures || solo || turn !== you;

    for (const mark of ['X', 'O']) {
      const side = mark.toLowerCase();
      const label = room.random && mark === you ? 'You' : players[mark] || 'Waiting…';
      setText(id(side + '-name'), label);
      id(side + '-name').title = label;
      setText(id(side + '-score'), scores[mark]);
    }
    setText(id('draws'), scores.draw);
    setText(id('round-number'), 'Round ' + round);
    setText(id('room-code'), code);
    id('copy-code').setAttribute('aria-label', 'Copy room code ' + code.split('').join(' '));
    id('stage').dataset.active = end ? end.winner || 'draw' : turn;
    let status = turn === you ? 'Your turn' : turn + '’s turn';
    if (end) status = !end.winner ? 'Draw!' : end.winner === you ? 'You win!' : you === 'X' ? 'O wins!' : 'X wins!';
    if (solo) status = 'Waiting…';
    if (failures) status = 'Offline';
    setText(id('status'), status);
    let info = 'You’re ' + you + ' · ';
    if (failures) info += 'Reconnecting…';
    else if (notice) info += notice;
    else if (solo) info += 'Send the link or code to a friend';
    else if (!opponentOnline) info += 'Opponent disconnected. Waiting for them to return.';
    else if (end && ready[you]) info += 'Waiting for a rematch';
    else if (end && ready[other]) info += 'Rematch requested';
    else info += room.random ? 'Random match with ' + players[other] : 'Both players connected';
    setText(id('connection'), info);
    rematch.hidden = !end;
    rematch.disabled = busy || !!failures || ready[you];
    setText(rematch, ready[you] ? 'Requested' : ready[other] ? 'Accept rematch' : 'Rematch');
    id('leave-room').disabled = busy;
    drawBoard(board, turn, end, locked);
  }

  function setBusy(value) {
    busy = value;
    for (const el of id('room-form').elements) el.disabled = value;
    render();
  }

  function returnToLobby(message) {
    clearTimeout(pollTimer);
    closeReaction();
    controller?.abort();
    if (seat) remember(sessionKey(seat.code), null);
    room = seat = null;
    notice = '';
    failures = 0;
    id('manual-copy').hidden = id('copy-result').hidden = true;
    history.replaceState(null, '', location.pathname);
    if (id('confirm').open) id('confirm').close('cancel');
    inviteView('', message);
    setBusy(false);
  }

  // One outstanding operation. A click can preempt a read, never a write.
  // Re-fetch the authoritative board after a lost reply instead of replaying a move.
  async function request(action, extra = {}) {
    if (busy || !seat) return;
    clearTimeout(pollTimer);
    controller?.abort();
    const current = controller = new AbortController();
    const timeout = setTimeout(() => current.abort(), 9000);
    if (action !== 'sync' || !room) setBusy(true);
    let delay;
    try {
      const response = await fetch('/api/room', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        signal: current.signal,
        body: JSON.stringify({ action, ...seat, revision: room?.revision, ...extra }),
      });
      const state = await response.json();
      if (current !== controller) return;
      if (response.status >= 500 || response.status === 429) throw new Error('Connection lost');
      if (!response.ok) {
        if (response.status === 404 || response.status === 403) {
          if (searching(room)) return returnToLobby(action === 'leave' ? '' : 'Search ended. Try again when you’re ready.');
          if (room?.random) return returnToLobby('Match ended. You can find another player.');
          return returnToLobby(state.error || 'That room is unavailable.');
        }
        if (!room) {
          setText(lobbyError, state.error || 'Check the room code and try again.');
          lobbyError.hidden = false;
          return;
        }
        notice = state.error;
        delay = 250;
        return;
      }
      if (state.closed) return returnToLobby('');
      if (!state.board || !codePattern.test(state.code)) throw new Error('Missing game data');
      if (!room) {
        seat.code = state.code;
        remember(sessionKey(state.code), seat.token);
        history.replaceState(null, '', '#room=' + state.code);
        showView(state);
      } else if (room.revision !== state.revision) {
        if (searching(room) && !searching(state)) {
          showView(state);
          setText(id('announcement'), 'Match found. You’re ' + state.you + '.');
        }
        if (room.round !== state.round) closeReaction();
        const index = state.board.findIndex((value, i) => value && !room.board[i]);
        if (index !== -1) {
          const end = TicTacToe.result(state.board);
          setText(id('announcement'), state.board[index] + ' played square ' + (index + 1) + '.');
          // Polls, restored boards and rematch votes have no new move to announce.
          if (end) showReaction(end.winner, state.you, state);
          else effect(state.board[index] === 'X' ? 545 : 375);
        }
      }
      failures = 0;
      notice = '';
      room = state;
    } catch {
      if (controller !== current) return;
      if (action === 'leave' && searching(room)) {
        // Stop the heartbeat even if the cancellation could not reach the server.
        return returnToLobby('Connection lost. Your search will expire within 25 seconds.');
      }
      if (room || action === 'sync') {
        failures++;
        delay = Math.min(12000, 800 * 2 ** Math.min(failures, 4));
        if (!room) {
          setText(lobbyError, 'Reconnecting to your room…');
          lobbyError.hidden = false;
        }
      } else {
        setText(lobbyError, 'Could not reach the room. Check your connection and try again.');
        lobbyError.hidden = false;
      }
    } finally {
      clearTimeout(timeout);
      if (controller === current) {
        setBusy(false);
        if (seat && (room || failures)) {
          pollTimer = setTimeout(() => request('sync'), delay ?? (document.hidden ? 7000 : 1000));
        }
      }
    }
  }

  function newToken() {
    return Array.from(crypto.getRandomValues(new Uint8Array(32)),
      n => n.toString(16).padStart(2, '0')).join('');
  }

  function enter(create) {
    if (busy || !nickname.reportValidity()) return;
    const name = nickname.value.trim();
    const code = create ? '' : codeField.value.trim().toUpperCase().replace(/[\s-]/g, '');
    if (!name || (!create && !codePattern.test(code))) {
      setText(lobbyError, !name ? 'Enter your nickname.' : 'Enter the 10-character code from your friend.');
      lobbyError.hidden = false;
      (!name ? nickname : codeField).focus();
      return;
    }
    lobbyError.hidden = true;
    remember('dhebe:nickname', name);
    // Reuse a pending seat if the join succeeded but its first response was lost.
    const prior = code && (read(sessionKey(code)) || (seat?.code === code && seat.token));
    seat = { code, token: prior || newToken() };
    failures = 0;
    request(create ? 'create' : 'join', { name, playerKey: playerKey() });
  }

  async function copy(value, label) {
    clearTimeout(feedbackTimer);
    const input = id('manual-copy');
    input.hidden = true;
    let message;
    try {
      await navigator.clipboard.writeText(value);
      message = label + ' copied';
    } catch {
      input.value = value;
      input.hidden = false;
      input.select();
      message = 'Select and copy the text below';
    }
    setText(id('copy-result'), message);
    id('copy-result').hidden = false;
    if (input.hidden) feedbackTimer = setTimeout(() => { id('copy-result').hidden = true; }, 2400);
  }

  id('random-play').onclick = () => {
    if (busy || room) return;
    lobbyError.hidden = true;
    // A retry can reclaim a match if the initial response was lost.
    if (!seat || seat.code !== undefined) seat = { token: newToken() };
    failures = 0;
    request('random', { playerKey: playerKey() });
  };
  id('cancel-search').onclick = () => request('leave');
  id('create-room').onclick = () => enter(true);
  nickname.onkeydown = event => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    enter(!id('create-options').hidden && !codeField.value.trim());
  };
  id('room-form').onsubmit = event => {
    event.preventDefault();
    enter(false);
  };
  id('other-room').onclick = () => returnToLobby('');
  id('copy-code').onclick = () => copy(room.code, 'Room code');
  id('copy-link').onclick = () => copy(roomUrl(), 'Invite link');
  id('share-room').hidden = !navigator.share;
  id('share-room').onclick = async () => {
    const url = roomUrl();
    try {
      await navigator.share({ title: 'Tic Tac Toe', text: 'Join my Tic Tac Toe game!', url });
    } catch (e) {
      if (e.name !== 'AbortError') copy(url, 'Invite link');
    }
  };
  id('leave-room').onclick = () => {
    confirmAction('Leave this room?', 'Leaving ends the game for both players and clears the room scores.',
      'Leave room', () => request('leave'));
  };
  rematch.onclick = () => request('rematch');
  const reconnect = () => {
    refreshCounts();
    refreshTotals();
    if (seat && (room || failures)) request('sync');
  };
  window.addEventListener('offline', () => {
    clearTimeout(countTimer);
    countRequest?.abort();
    countRequest = null;
    displayCounts('unavailable');
  });
  window.addEventListener('online', reconnect);
  window.addEventListener('pageshow', event => { if (event.persisted) reconnect(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) reconnect(); });

  nickname.value = read('dhebe:nickname') || '';
  const invite = new URLSearchParams(location.hash.slice(1)).get('room')?.toUpperCase() || '';
  const code = codePattern.test(invite) ? invite : '';
  inviteView(code, invite && !code ? 'The invite is invalid. Check the code with your friend.' : '');
  const saved = code && read(sessionKey(code));
  if (saved) {
    seat = { code, token: saved };
    setText(lobbyError, 'Reconnecting to your room…');
    lobbyError.hidden = false;
    request('sync');
  }

  return { play: cell => { if (room && !busy && !failures) request('move', { cell }); } };
}
